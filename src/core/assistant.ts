import { imageStep, imageInstruction } from "./composition";
import { action, clauses } from "./instructions";
import { z } from "zod";
import { insertItems, removeItems } from "./organizer/commands";
import type { OrgState } from "./organizer/types";

const position = z.number().int().positive().or(z.literal("last"));
const step = z.discriminatedUnion("op", [
  imageStep,
  z.strictObject({
    op: z.literal("scope"),
    name: z.string().min(1).max(255),
    exclude: z.boolean(),
    kind: z.enum(["jpeg", "webp", "png"]).optional(),
  }),
  z.strictObject({
    op: z.literal("slideImage"),
    slide: z.number().int().positive().max(5000),
  }),
  z.strictObject({
    op: z.literal("extract"),
    pages: z.string().regex(/^\d+(?:-\d+)?$/),
  }),
  z.strictObject({
    op: z.literal("trim"),
    edge: z.enum(["first", "last"]),
    count: z.number().int().positive().max(10000),
  }),
  z.strictObject({ op: z.literal("keep"), at: position }),
  z.strictObject({
    op: z.enum(["swap", "alternate"]),
    a: position,
    b: position,
  }),
  z.strictObject({ op: z.literal("copy"), from: position, to: position }),
  z.strictObject({
    op: z.enum([
      "undo",
      "redo",
      "reverse",
      "merge",
      "metadata",
      "zip",
      "background",
      "word",
      "scanWord",
      "strongPdf",
      "balancedPdf",
      "imagesPdf",
      "pdf",
    ]),
  }),
  z.strictObject({
    op: z.literal("move"),
    sequential: z.boolean().optional(),
    from: position.or(z.literal("selected")),
    source: position.or(z.string().startsWith("@")).optional(),
    to: position,
  }),
  z.strictObject({
    op: z.literal("remove"),
    sequential: z.boolean().optional(),
    source: position.or(z.string().startsWith("@")).optional(),
    start: position.or(z.literal("selected")),
    end: position.optional(),
  }),
  z.strictObject({
    op: z.literal("blank"),
    count: z.number().int().min(1).max(50).default(1),
    after: position,
  }),
  z.strictObject({
    op: z.literal("compress"),
    targetKB: z.number().positive().max(512000),
  }),
  z.strictObject({
    op: z.literal("resize"),
    width: z.number().int().positive(),
  }),
  z.strictObject({
    op: z.literal("convert"),
    format: z.enum(["webp", "jpeg", "png"]),
  }),
]);
export const planSchema = z.array(step).min(1).max(8);
export type Plan = z.infer<typeof planSchema>;
const words =
  "one two three four five six seven eight nine ten eleven twelve".split(" ");
const ordinals =
  "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth".split(
    " ",
  );
function number(s: string) {
  if (s === "last" || s === "end") return "last";
  if (s === "beginning" || s === "start") return 1;
  const n =
    +s.replace(/(st|nd|rd|th)$/, "") ||
    Math.max(words.indexOf(s), ordinals.indexOf(s)) + 1;
  if (!Number.isInteger(n) || n < 1)
    throw Error("Specify a page or slide number.");
  return n;
}
const reference = (s: string) => (s === "selected" ? "selected" : number(s));
export function parseCommand(text: string): Plan {
  if (text.length > 500) throw Error("Split this request into shorter steps.");
  // Keep names byte-for-byte. Exclusions are limited to a single explicit image batch.
  const excluded = text.match(
    /^(convert (?:all )?(png|jpe?g|webp|image|photo)s? to (?:webp|png|jpeg|jpg)) except (?:the )?@?(?:"([^"]+)"|([^\s,;]+?))(?= (?:and|nd|then)\b|[,;]|\.?$)(.*)$/i,
  );
  if (excluded) {
    const kind = excluded[2].toLowerCase();
    const plan = parseCommand(excluded[1] + excluded[5]);
    if (plan.some((p) => p.op === "scope"))
      throw Error("Specify one exclusion.");
    return planSchema.parse([
      {
        op: "scope",
        name: excluded[3] ?? excluded[4],
        exclude: true,
        kind:
          kind === "image" || kind === "photo"
            ? undefined
            : kind === "jpg"
              ? "jpeg"
              : kind,
      },
      ...plan,
    ]);
  }
  const scoped = text.match(
    /^(convert|resize|compress|compres|remove backgrounds? from) @(?:"([^"]+)"|([^\s,;]+))(?=\s|$)(.*)$/i,
  );
  if (scoped) {
    const tail = scoped[4];
    if (tail.includes("@")) throw Error("Select one file for this command.");
    const plan = parseCommand(
      scoped[1] +
        (/to (?:editable )?word/i.test(tail)
          ? " this pdf"
          : /to pdf/i.test(tail)
            ? " this file"
            : " this image") +
        tail,
    );
    if (
      plan.some(
        (p) =>
          ![
            "convert",
            "resize",
            "compress",
            "background",
            "metadata",
            "zip",
            "pdf",
            "word",
          ].includes(p.op),
      )
    )
      throw Error("Check the requested file operation.");
    return planSchema.parse([
      { op: "scope", name: scoped[2] ?? scoped[3], exclude: false },
      ...plan,
    ]);
  }
  let continued = false;
  const parts = clauses(
    text
      .replace(/^now /i, "")
      .replace(/(smaller|larger) (?:and|nd) put it /i, "$1 ")
      .replace(/ and preserve (?:its )?formatting\.?$/i, "")
      .replace(/ without losing selectable text\.?$/i, ""),
  );
  return planSchema.parse(
    parts.map(({ raw: s, sequential }) => {
      const slide = s.match(
        /^(?:add|insert|place|put) (?:a |an )?(?:image|picture|logo|photo) (?:on|onto|in|to) (?:slide (\d+)(?:st|nd|rd|th)?|(\d+)(?:st|nd|rd|th)? slide)$/,
      );
      if (slide)
        return { op: "slideImage", slide: Number(slide[1] || slide[2]) };
      const extraction = s.match(
        /^extract (?:pdf )?pages? (\d+)(?: *(?:-|through|to) *(\d+))?$/,
      );
      if (extraction)
        return {
          op: "extract",
          pages: extraction[1] + (extraction[2] ? "-" + extraction[2] : ""),
        };
      if (
        /^convert (?:them|it|selected pages|these pages) to (?:editable )?word$/.test(
          s,
        )
      )
        return { op: "word" };
      if (/^compress (?:this |my |the |a )?pdf$/.test(s))
        return { op: "balancedPdf" };
      if (
        /^(?:convert )?(?:these |my |all |the )?(?:images?|photos?) to (?:a |one )?pdf$/.test(
          s,
        )
      )
        return { op: "imagesPdf" };
      const pic = imageInstruction(s, continued);
      continued = !!pic;
      if (pic) return pic;
      if (
        /^convert (?:this |these |all |my )?(?:docx|pptx|xlsx|presentation|word document|workbook|spreadsheet|file|document)s? to pdf$/.test(
          s,
        )
      )
        return { op: "pdf" };
      if (
        /^convert (?:this |my )?(?:scanned )?(?:pdf|document) to (?:an )?(?:editable )?word(?: document)?(?: using ocr)?$/.test(
          s,
        )
      )
        return { op: /using ocr/.test(s) ? "scanWord" : "word" };
      if (
        /^compress (?:this )?pdf as much as possible(?: while preserving readability)?$/.test(
          s,
        )
      )
        return { op: "strongPdf" };
      const trim = s.match(
        /^remove (last|first|1) ([1-9]\d*) (?:pages|slides)$/,
      );
      if (trim)
        return {
          op: "trim",
          edge: trim[1] === "last" ? "last" : "first",
          count: Number(trim[2]),
        };
      const normalized = action(s);
      if (normalized)
        return sequential && ["move", "remove"].includes(normalized.op)
          ? { ...normalized, sequential: true }
          : normalized;
      let m;
      if (/^(undo|redo)( last change)?$/.test(s))
        return { op: s.split(" ")[0] };
      if (
        /^merge (?:these |both |all |2 |my )*(?:pdfs?|presentations?|slides?|files?|documents?|word documents?|spreadsheets?|workbooks?|decks?|pptx|docx|xlsx)$/.test(
          s,
        )
      )
        return { op: "merge" };
      if (/^reverse (?:page |slide )?order$/.test(s)) return { op: "reverse" };
      if (
        (m = s.match(
          /^move (?:(\w+) (?:page|slide)|(?:page|slide) (\w+))(?: (?:of|from) (?:([\w]+) (?:presentation|pdf|file|document)|(@.+)|current merged document))? to (?:position )?(\w+)$/,
        ))
      )
        return {
          op: "move",
          from: reference(m[1] || m[2]),
          ...(sequential ? { sequential: true } : {}),
          source: m[3] ? number(m[3]) : m[4],
          to: number(m[5]),
        };
      if (
        (m = s.match(
          /^(?:remove|delete) (?:(selected|last) (?:slide|page)|(?:slides?|pages?) (\w+)(?: *(?:through|to|-) *(\w+))?)$/,
        ))
      )
        return {
          op: "remove",
          ...(sequential ? { sequential: true } : {}),
          start: reference(m[1] || m[2]),
          end: m[3] ? number(m[3]) : undefined,
        };
      if (
        (m = s.match(
          /^(?:insert|add) (?:a )?blank (?:slide|page) after (?:slide |page )?(\w+)$/,
        ))
      )
        return { op: "blank", after: number(m[1]) };
      const removal = s.match(
        /^remove (?:slides?|pages?) (\w+)(?: *(?:through|to|-) *(\w+))? (?:of|from) (?:(\w+) (?:presentation|pdf|file|document)|(@.+))$/,
      );
      if (removal)
        return {
          op: "remove",
          start: number(removal[1]),
          end: removal[2] ? number(removal[2]) : undefined,
          source: removal[3] ? number(removal[3]) : removal[4],
          ...(sequential ? { sequential: true } : {}),
        };
      if (/^(?:remove|strip) (?:(?:their|its|all) )?metadata$/.test(s))
        return { op: "metadata" };
      if (/^(?:create (?:a )?zip|zip(?: files)?)$/.test(s))
        return { op: "zip" };
      if (
        /^remove (?:(?:their|its|these|all|both|image) )*backgrounds?(?: from .+)?$/.test(
          s,
        )
      )
        return { op: "background" };
      if (
        (m = s.match(
          /^(?:compress|shrink|reduce) .*?(?:below|under|to|<) *(\d+(?:\.\d+)?) *(kb|mb)$/,
        ))
      )
        return { op: "compress", targetKB: +m[1] * (m[2] === "mb" ? 1024 : 1) };
      if ((m = s.match(/^resize .*?to (\d+) *(?:pixels?|px)?(?: wide)?$/)))
        return { op: "resize", width: +m[1] };
      if ((m = s.match(/^convert .*?to (webp|jpg|jpeg|png)$/)))
        return { op: "convert", format: m[1] === "jpg" ? "jpeg" : m[1] };
      throw Error(
        "Please clarify “" + s + "”. Specify an action, item and destination.",
      );
    }),
  );
}
function index(n: number | "last", size: number) {
  if (!size || (n !== "last" && n > size))
    throw Error("That position is outside the document.");
  return n === "last" ? size - 1 : n - 1;
}
function originals(
  state: OrgState,
  ref: number | string,
  first: number | "last",
  last = first,
) {
  const sources =
    typeof ref === "string" && ref !== "last"
      ? state.sources.filter((f) => f.name === ref.slice(1))
      : [state.sources[index(ref, state.sources.length)]];
  if (sources.length !== 1) throw Error("Specify a unique source file.");
  const [source] = sources;
  const start = index(first, source.itemCount),
    end = index(last, source.itemCount);
  const items = new Map<number, string>();
  for (const key of state.order) {
    const item = state.items[key];
    if (item.sourceId !== source.id || item.index < start || item.index > end)
      continue;
    if (items.has(item.index))
      throw Error("That original has multiple copies. Use current positions.");
    items.set(item.index, key);
  }
  if (!items.size || items.size !== end - start + 1)
    throw Error("Check the range. Some original items are missing.");
  return [...items.values()];
}
export function organize(
  state: OrgState,
  plan: Plan,
  selected: readonly string[],
  blank: (s: OrgState, at: number) => { width: number; height: number },
  id: () => string,
) {
  let s = state;
  let skip = 0;
  for (const [i, step] of plan.entries()) {
    if (i < skip) continue;
    const order = s.order,
      at = (n: number | "last") => index(n, order.length);
    switch (step.op) {
      case "keep":
        break;
      case "merge":
        if (s.sources.length < 2) throw Error("Add another document to merge.");
        break;
      case "reverse":
        s = { ...s, order: [...order].reverse() };
        break;
      case "swap": {
        const a = at(step.a),
          b = at(step.b),
          next = [...order];
        [next[a], next[b]] = [next[b], next[a]];
        s = { ...s, order: next };
        break;
      }
      case "alternate": {
        const sources = [step.a, step.b].map(
          (n) => s.sources[index(n, s.sources.length)].id,
        );
        if (
          sources[0] === sources[1] ||
          order.some((k) => !sources.includes(s.items[k].sourceId ?? ""))
        )
          throw Error("Choose exactly two sources without blank items.");
        const [a, b] = sources.map((source) =>
          order.filter((k) => s.items[k].sourceId === source),
        );
        const next: string[] = [];
        for (let j = 0; j < Math.max(a.length, b.length); j++) {
          if (a[j]) next.push(a[j]);
          if (b[j]) next.push(b[j]);
        }
        s = { ...s, order: next };
        break;
      }
      case "copy": {
        const item = s.items[order[at(step.from)]];
        s = insertItems(
          s,
          [{ ...item, id: id() }],
          index(step.to, order.length + 1),
        );
        break;
      }
      case "move": {
        const slots = new Map<number, string>(),
          moved = new Set<string>();
        for (let j = i; j < plan.length; j++) {
          const p = plan[j];
          if (p.op !== "move" || (j > i && p.sequential)) break;
          skip = j + 1;
          let ids: readonly string[];
          if (p.from === "selected") ids = selected;
          else if (p.source) ids = originals(s, p.source, p.from);
          else ids = [order[at(p.from)]];
          if (ids.length !== 1 || !order.includes(ids[0]))
            throw Error("Select one unique page or slide to move.");
          const to = at(p.to);
          if (slots.has(to) || moved.has(ids[0]))
            throw Error(
              "Use distinct items and destinations or say ‘then’ for sequential moves.",
            );
          slots.set(to, ids[0]);
          moved.add(ids[0]);
        }
        const rest = order.filter((k) => !moved.has(k));
        let cursor = 0;
        s = {
          ...s,
          order: order.map((_, j) => slots.get(j) ?? rest[cursor++]),
        };
        break;
      }
      case "trim": {
        if (step.count >= order.length) throw Error("Leave at least one item.");
        s = removeItems(
          s,
          step.edge === "first"
            ? order.slice(0, step.count)
            : order.slice(-step.count),
        );
        break;
      }
      case "remove": {
        const ids = new Set<string>();
        for (let j = i; j < plan.length; j++) {
          const p = plan[j];
          if (p.op !== "remove" || (j > i && p.sequential)) break;
          skip = j + 1;
          const list =
            p.start === "selected"
              ? selected
              : p.source
                ? originals(s, p.source, p.start, p.end)
                : order.slice(at(p.start), at(p.end ?? p.start) + 1);
          if (!list.length) throw Error("Which items should be removed?");
          list.forEach((k) => ids.add(k));
        }
        if (ids.size >= order.length) throw Error("Leave at least one item.");
        s = removeItems(s, [...ids]);
        break;
      }
      case "blank": {
        const pos = at(step.after) + 1,
          b = blank(s, pos);
        s = insertItems(
          s,
          Array.from({ length: step.count }, () => ({
            id: id(),
            index: 0,
            sourceId: null,
            rotation: 0 as const,
            blank: b,
            ...b,
          })),
          pos,
        );
        break;
      }
      default:
        throw Error(
          "Export the current order before running that file operation.",
        );
    }
  }
  for (const p of plan)
    if (p.op === "keep") {
      const pos = index(p.at, state.order.length);
      if (state.order[pos] !== s.order[pos])
        throw Error(
          "The requested changes would move or delete a preserved item. Choose a different destination.",
        );
    }
  return s;
}
