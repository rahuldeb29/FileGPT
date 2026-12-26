import { endOf } from "./lines";
import type { PageContent, Path, Word } from "./page";
import { rowsOf } from "./tables";
import { fragments } from "./lines";

/** Finds text repeated at the top or bottom of the pages, including changing page numbers. */

export type Running = {
  header?: { words: Word[]; paths: Path[] };
  footer?: { words: Word[]; paths: Path[] };
  /** The first page leaves it out, as reports with a title page do. */
  skipsFirst: boolean;
  /** Printed number of the first page. */
  start: number;
};
type Row = { y: number; words: Word[]; key: string };
const digits = /\d+/g;

function rows(page: PageContent, top: boolean): Row[] {
  const words = page.words.filter(
    (w) =>
      !w.angle && (top ? w.y < page.height * 0.14 : w.y > page.height * 0.87),
  );
  return rowsOf(fragments(words)).map((r) => {
    const own = r.flatMap((f) => f.words);
    return {
      y: r[0].y,
      words: own,
      key: own.map((w) => w.text.replace(digits, "#")).join(" "),
    };
  });
}
/** Explains every number in a repeated line as constant, page number or page count. */
function numbers(
  found: (Row | undefined)[],
  total: number,
): { words: Word[]; offset?: number } | undefined {
  const present = found.flatMap((r, i) => (r ? [{ r, i }] : []));
  const sample = present.at(-1)!;
  let offset: number | undefined;
  const words: Word[] = [];
  for (const [k, w] of sample.r.words.entries()) {
    const groups = w.text.match(digits);
    if (!groups) {
      words.push(w);
      continue;
    }
    const fields: Word["fields"] = [];
    let rest = w.text;
    for (const [g, text] of groups.entries()) {
      const values = present.map(({ r, i }) => ({
        i,
        n: Number(r.words[k]?.text.match(digits)?.[g]),
      }));
      const before = rest.slice(0, rest.indexOf(text));
      rest = rest.slice(before.length + text.length);
      if (before) fields.push({ text: before });
      const shift = values[0].n - values[0].i;
      if (
        present.length > 1 &&
        values.every((v) => v.n - v.i === shift) &&
        (offset === undefined || offset === shift)
      ) {
        offset = shift;
        // Word works the number out itself. Readers that don't start from the first page's.
        fields.push({ text: String(values[0].n), field: "PAGE" });
      } else if (values.every((v) => v.n === values[0].n))
        fields.push(
          values[0].n === total && offset !== undefined
            ? { text, field: "NUMPAGES" }
            : { text },
        );
      else return;
    }
    if (rest) fields.push({ text: rest });
    words.push(fields.some((f) => f.field) ? { ...w, fields } : w);
  }
  return { words, offset };
}
export function findRunning(pages: PageContent[]): Running | undefined {
  if (pages.length < 2) return;
  const { width, height } = pages[0];
  if (
    pages.some(
      (p) =>
        Math.abs(p.width - width) > 0.5 || Math.abs(p.height - height) > 0.5,
    )
  )
    return;
  const result: Running = { skipsFirst: false, start: 1 };
  const sides: ("header" | "footer")[] = ["header", "footer"];
  const plans: {
    side: "header" | "footer";
    words: Word[];
    offset?: number;
    first: boolean;
    remove: Set<Word>[];
  }[] = [];
  for (const side of sides) {
    const table = pages.map((p) => rows(p, side === "header"));
    const kept: Word[] = [];
    const remove = pages.map(() => new Set<Word>());
    let first: boolean | undefined, offset: number | undefined;
    for (const row of table[1]) {
      const found = table.map((list) =>
        list.find((r) => {
          if (r.key !== row.key || Math.abs(r.y - row.y) > 1.2) return false;
          const a = r.words,
            b = row.words;
          const l = a[0].x - b[0].x,
            e = endOf(a.at(-1)!) - endOf(b.at(-1)!);
          return (
            Math.min(Math.abs(l), Math.abs(e), Math.abs(l + e) / 2) < 1.5 &&
            Math.abs(a[0].size - b[0].size) < 0.2
          );
        }),
      );
      if (found.slice(1).some((r) => !r)) continue;
      if (first !== undefined && first !== !!found[0]) continue;
      // Two pages can share a line by chance. Without the first page, ask for more proof.
      if (!found[0] && pages.length < 3) continue;
      const plan = numbers(found, pages.length);
      if (!plan) continue;
      first = !!found[0];
      offset ??= plan.offset;
      kept.push(...plan.words);
      found.forEach((r, i) => r?.words.forEach((w) => remove[i].add(w)));
    }
    if (!kept.length) continue;
    // Body text beyond the repeated lines means they are not running text.
    const outer =
      side === "header"
        ? Math.max(...kept.map((w) => w.y))
        : Math.min(...kept.map((w) => w.y - w.size));
    const blocked = pages.some((p, i) =>
      p.words.some(
        (w) =>
          !w.angle &&
          !remove[i].has(w) &&
          remove[i].size > 0 &&
          (side === "header" ? w.y - w.size * 0.8 < outer : w.y > outer),
      ),
    );
    const left = pages.some((p, i) => p.words.length === remove[i].size);
    if (blocked || left) continue;
    plans.push({ side, words: kept, offset, first: first!, remove });
  }
  // One setting on the section decides for both, so they have to agree.
  const agreed = plans.filter((p) => p.first === plans[0].first);
  for (const plan of agreed) {
    const last = pages.length - 1;
    const body = pages[last].words.filter(
      (w) => !plan.remove[last].has(w) && !w.angle,
    );
    const limit =
      plan.side === "header"
        ? Math.min(...body.map((w) => w.y - w.size))
        : Math.max(...body.map((w) => w.y));
    const same = (a: Path, b: Path) =>
      Math.abs(a.x - b.x) < 0.6 &&
      Math.abs(a.y - b.y) < 0.6 &&
      Math.abs(a.width - b.width) < 0.6 &&
      Math.abs(a.height - b.height) < 0.6 &&
      a.fill === b.fill;
    const paths = pages[last].paths.filter(
      (p) =>
        p.height < 60 &&
        (plan.side === "header" ? p.y + p.height < limit : p.y > limit) &&
        pages.slice(1).every((o) => o.paths.some((q) => same(p, q))),
    );
    pages.forEach((p, i) => {
      if (!plan.remove[i].size) return;
      p.words = p.words.filter((w) => !plan.remove[i].has(w));
      p.paths = p.paths.filter((q) => !paths.some((o) => same(o, q)));
    });
    result[plan.side] = { words: plan.words, paths };
    result.skipsFirst = !plan.first;
    if (plan.offset !== undefined) result.start = plan.offset;
  }
  return result.header || result.footer ? result : undefined;
}
