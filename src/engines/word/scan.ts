import type { Run } from "../pdfAnalysis";
import type { Face } from "../pdfFaces";
import type { Scan } from "../wordScan";
import { standardWidth } from "./fonts";
import {
  rectangle,
  type FontFacts,
  type Image,
  type PageContent,
  type Path,
  type Word,
} from "./page";

/** Turns recognised words into the same page description that native text produces. */

type Family = "Times" | "Helvetica" | "Courier";
type Style = { bold: boolean; italic: boolean };
const nameOf = (family: Family, { bold, italic }: Style) => {
  const lean = family === "Times" ? "Italic" : "Oblique";
  const style = (bold ? "Bold" : "") + (italic ? lean : "");
  return (
    style ? family + "-" + style : family === "Times" ? "Times-Roman" : family
  ) as Face["fallback"];
};
/** Letters are a little narrower than the room they take up. */
const bearing = 0.07;
const median = (list: number[]) =>
  [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

export const isScanFont = (id: string) => id.startsWith("scan-");

function lengths(family: Family, style: Style) {
  const width = standardWidth(nameOf(family, style) as never);
  return (text: string) => width(text) ?? 0.5;
}
const ems = (text: string, family: Family, style: Style) => {
  const width = lengths(family, style);
  return [...text].reduce((n, c) => n + width(c), 0);
};

/**
 * Words that share a style, such as bold or italics. `test` judges one word, or nothing when
 * the word is too short to tell. One noisy word inside a line does not change its style. A
 * word that is almost there (`near`) joins the styled word beside it.
 */
function styled(
  lines: Run[][],
  test: (r: Run) => { is: boolean; sure: boolean; near?: boolean } | undefined,
) {
  const out = new Set<Run>();
  for (const line of lines) {
    const votes = line.map(test);
    const size = (i: number) => line[i].text.length;
    let all = 0,
      yes = 0;
    votes.forEach((v, i) => {
      if (v) all += size(i);
      if (v?.is) yes += size(i);
    });
    if (!all || !yes) continue;
    if (yes > all * 0.7) {
      line.forEach((r) => out.add(r));
      continue;
    }
    for (let i = 0; i < line.length;) {
      if (!votes[i]?.is) {
        i++;
        continue;
      }
      let j = i + 1,
        last = i;
      while (j < line.length && (!votes[j] || votes[j]!.is)) {
        if (votes[j]?.is) last = j;
        j++;
      }
      const phrase = line.slice(i, last + 1);
      const sure = votes.slice(i, last + 1).filter((v) => v?.sure).length;
      if (sure > 0 && (phrase.length > 1 ? sure * 2 >= phrase.length : i === 0))
        phrase.forEach((r) => out.add(r));
      i = j;
    }
    for (const step of [1, -1])
      for (
        let i = step > 0 ? 1 : line.length - 2;
        i >= 0 && i < line.length;
        i += step
      )
        if (votes[i]?.near && out.has(line[i - step])) out.add(line[i]);
  }
  return out;
}
/** Bold words have thicker strokes than the rest of the page. */
function boldWords(lines: Run[][]) {
  const thickness = (r: Run) => (r.stem ?? 0) / Math.max(1, sizeOf(r));
  const usual = median(
    lines
      .flat()
      .filter((r) => r.text.length > 2 && r.stem)
      .map(thickness),
  );
  return styled(lines, (r) => {
    if (!usual || !r.stem || r.text.length < 3) return;
    const ratio = thickness(r) / usual;
    return { is: ratio > 1.27, sure: ratio > 1.38, near: ratio > 1.17 };
  });
}
const italicWords = (lines: Run[][]) =>
  styled(lines, (r) =>
    r.slant === undefined || !/[A-Za-z]{3}/.test(r.text)
      ? undefined
      : { is: r.slant > 0.13, sure: r.slant > 0.17 },
  );
/** A first idea of the type size, from the height of the letters that are in the word. */
function sizeOf(r: Run) {
  const top = /[A-Zbdfhklt0-9]/.test(r.text) ? 0.68 : 0.46;
  const bottom = /[gjpqy,;()]/.test(r.text) ? 0.21 : 0;
  return (r.inkHeight ?? 1) / (top + bottom);
}
/** Separates words that were read as one although there is a clear space between them. */
function separate(line: Run[], family: Family, styleOf: (r: Run) => Style) {
  return line.flatMap((r) => {
    const size = sizeOf(r);
    // Letters without serifs stand further apart.
    const least = size * (family === "Times" ? 0.115 : 0.17);
    const wide = (r.gaps ?? []).filter(([a, b]) => b - a > least);
    if (family === "Courier" || wide.length !== 1 || r.text.length < 4)
      return [r];
    const [from, to] = wide[0];
    const width = lengths(family, styleOf(r));
    const letters = [...r.text];
    const scale =
      (r.width - (to - from)) / letters.reduce((n, c) => n + width(c), 0);
    let at = r.x,
      cut = 0,
      nearest = Infinity;
    for (let i = 1; i < letters.length; i++) {
      at += width(letters[i - 1]) * scale;
      const distance = Math.abs(at - from);
      if (
        distance < nearest &&
        /[a-z,.;:)]/.test(letters[i - 1]) &&
        /[A-Za-z(]/.test(letters[i])
      ) {
        nearest = distance;
        cut = i;
      }
    }
    if (!cut || nearest > size * 0.25) return [r];
    return [
      { ...r, text: letters.slice(0, cut).join(""), width: from - r.x },
      {
        ...r,
        text: letters.slice(cut).join(""),
        x: to,
        width: r.x + r.width - to,
      },
    ];
  });
}
/** Picks the typeface whose letter widths explain the word widths best. */
function familyOf(lines: Run[][], styleOf: (r: Run) => Style): Family {
  let best: Family = "Times",
    least = Infinity;
  for (const family of ["Times", "Helvetica", "Courier"] as Family[]) {
    let error = 0,
      total = 0;
    for (const line of lines) {
      if (line.length < 3) continue;
      const parts = line.map((r) => ({
        width: r.width,
        em: ems(r.text, family, styleOf(r)) - bearing,
      }));
      const size =
        parts.reduce((n, p) => n + p.width, 0) /
        parts.reduce((n, p) => n + p.em, 0);
      for (const p of parts) {
        error += Math.abs(p.width - p.em * size) / size;
        total += p.em;
      }
    }
    const score = total ? error / total : Infinity;
    // A fixed pitch is rare on paper, so it has to win clearly.
    if (score * (family === "Courier" ? 1.4 : 1) < least) {
      least = score * (family === "Courier" ? 1.4 : 1);
      best = family;
    }
  }
  return best;
}
/** Measured sizes scatter by a few percent. Lines of one style get one size. */
function settle(sizes: { size: number; letters: number }[]) {
  const groups: { size: number; letters: number; members: number[] }[] = [];
  const order = sizes
    .map((s, i) => ({ ...s, i }))
    .filter((s) => s.letters >= 8)
    .sort((a, b) => b.letters - a.letters);
  for (const s of order) {
    const group = groups.find((g) => Math.abs(s.size / g.size - 1) < 0.055);
    if (group) {
      group.size =
        (group.size * group.letters + s.size * s.letters) /
        (group.letters + s.letters);
      group.letters += s.letters;
      group.members.push(s.i);
    } else groups.push({ size: s.size, letters: s.letters, members: [s.i] });
  }
  return sizes.map((s, i) => {
    const own = groups.find((g) => g.members.includes(i));
    const near = [...groups].sort(
      (a, b) => Math.abs(a.size - s.size) - Math.abs(b.size - s.size),
    )[0];
    const size =
      own?.size ??
      (near && Math.abs(near.size / s.size - 1) < 0.14 ? near.size : s.size);
    return Math.max(4, Math.round(size * 2) / 2);
  });
}

export function scanContent(
  index: number,
  width: number,
  height: number,
  scan: Scan,
): PageContent {
  const byLine = new Map<number, Run[]>();
  for (const r of scan.runs) {
    // Table borders read as letters.
    if (/^[|¦_]+$/.test(r.text)) continue;
    const key = r.lineId ?? -1;
    byLine.set(key, [...(byLine.get(key) ?? []), r]);
  }
  const read = [...byLine.values()].map((l) => l.sort((a, b) => a.x - b.x));
  const bold = boldWords(read),
    italic = italicWords(read);
  const styles = new Map<Run, Style>(
    read
      .flat()
      .map((r) => [r, { bold: bold.has(r), italic: italic.has(r) }] as const),
  );
  const plain = { bold: false, italic: false };
  const styleOf = (r: Run) => styles.get(r) ?? plain;
  const family = familyOf(read, styleOf);
  const lines = read.map((line) =>
    line.flatMap((r) => {
      const parts = separate([r], family, styleOf);
      for (const p of parts) styles.set(p, styleOf(r));
      return parts;
    }),
  );
  const sizes = settle(
    lines.map((line) => {
      const letters = line.reduce((n, r) => n + r.text.length, 0);
      const em = line.reduce(
        (n, r) => n + ems(r.text, family, styleOf(r)) - bearing,
        0,
      );
      return { size: line.reduce((n, r) => n + r.width, 0) / em, letters };
    }),
  );
  const fonts = new Map<string, FontFacts>();
  const fontOf = (style: Style) => {
    const id = "scan-" + nameOf(family, style);
    if (!fonts.has(id))
      fonts.set(id, {
        face: {
          name: "Scanned text",
          family: "Scanned text",
          embedded: false,
          subset: true,
          weight: style.bold ? 700 : 400,
          italic: style.italic,
          fallback: nameOf(family, style),
          resource: "",
          fontId: id,
          codes: new Map(),
          codeSize: 1,
        },
        kerned: false,
        ligatures: false,
        widths: new Map(),
      });
    return id;
  };
  const words: Word[] = lines.flatMap((line, i) => {
    const size = sizes[i],
      y = median(line.map((r) => r.y));
    return line.map((r): Word => {
      const style = styleOf(r);
      const width = lengths(family, style);
      return {
        text: r.text,
        x: r.x - (bearing / 2) * size,
        y,
        width: r.width + bearing * size,
        size,
        stretch: 1,
        font: fontOf(style),
        color: r.color ?? "#000000",
        angle: 0,
        z: r.z ?? 0,
        tracking: 0,
        advances: [...r.text].map((text) => ({ text, width: width(text) })),
        underline: r.underline || undefined,
      };
    });
  });
  const paths: Path[] = [];
  const box = (
    x: number,
    y: number,
    w: number,
    h: number,
    look: Partial<Path>,
  ) =>
    paths.push({
      x,
      y,
      width: w,
      height: h,
      data: rectangle(x, y, x + w, y + h),
      weight: 0,
      alpha: 1,
      z: -1,
      rect: true,
      ...look,
    });
  for (const g of scan.grids)
    for (const c of g.cells) {
      const fill = scan.fills?.find(
        (f) => Math.abs(f.x - c.x) < 1 && Math.abs(f.y - c.y) < 1,
      )?.color;
      box(c.x, c.y, c.width, c.height, {
        fill,
        stroke: scan.lineColor ?? "#000000",
        weight: 0.75,
      });
    }
  for (const r of scan.rules) {
    const inGrid = scan.grids.some(
      (g) =>
        r.at > g.y[0] - 4 &&
        r.at < g.y.at(-1)! + 4 &&
        r.start > g.x[0] - 6 &&
        r.end < g.x.at(-1)! + 6,
    );
    const underlines = words.some(
      (w) =>
        w.underline &&
        r.at > w.y - 2 &&
        r.at < w.y + 4 &&
        w.x < r.end &&
        w.x + w.width > r.start,
    );
    if (!inGrid && !underlines)
      box(r.start, r.at - 0.4, r.end - r.start, 0.8, {
        fill: scan.lineColor ?? "#000000",
      });
  }
  const images = scan.pictures.map((p, i): Image => ({
    x: p.x,
    y: p.y,
    width: p.width,
    height: p.height,
    z: -2 - i,
    rotation: 0,
    upright: true,
    data: { bytes: p.bytes, ext: p.format ?? "jpg" },
  }));
  return {
    index,
    width,
    height,
    words,
    paths,
    images,
    fonts,
    unreadable: 0,
    gradients: 0,
    unsupported: false,
  };
}
/** Adds text read from scanned areas to a page that also has native text. */
export function mergeScan(
  page: PageContent,
  scan: PageContent,
  scanned: Set<number>,
  /** The scan holds words and nothing else, so even one word is text and not a photo. */
  textOnly = false,
): boolean {
  const extra = scan.words.filter(
    (w) =>
      !page.words.some(
        (r) =>
          Math.abs(r.y - w.y) < r.size &&
          w.x + w.width / 2 >= r.x - 2 &&
          w.x + w.width / 2 <= r.x + r.width + 2,
      ),
  );
  // A photo with a word or two on it stays a photo.
  if (extra.length < (textOnly ? 1 : 5)) return false;
  page.words.push(...extra);
  page.paths.push(...scan.paths);
  page.images = page.images.filter((i) => !scanned.has(i.z));
  page.images.push(...scan.images);
  for (const [id, facts] of scan.fonts) page.fonts.set(id, facts);
  return true;
}
