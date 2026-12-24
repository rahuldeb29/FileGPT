import type { Path, Word } from "./page";

/** A run of words on one baseline with ordinary spaces between them. */
export type Frag = {
  kind: "text";
  words: Word[];
  x0: number;
  x1: number;
  top: number;
  bottom: number;
  y: number;
  size: number;
  /** A row of dots leads up to this text, as in a table of contents. */
  leader?: boolean;
};
export const endOf = (w: Word) => w.x + w.width;
export const middle = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

export function fragOf(words: Word[], leader?: boolean): Frag {
  const sorted = [...words].sort((a, b) => a.x - b.x);
  const main = sorted.filter((w) => !w.shift);
  const base = main.length ? main : sorted;
  let weight = 0,
    size = base[0].size;
  const totals = new Map<number, number>();
  for (const w of base) {
    const n = (totals.get(w.size) ?? 0) + w.text.length;
    totals.set(w.size, n);
    if (n > weight) {
      weight = n;
      size = w.size;
    }
  }
  const y = base.find((w) => w.size === size)!.y;
  return {
    kind: "text",
    words: sorted,
    x0: sorted[0].x,
    x1: Math.max(...sorted.map(endOf)),
    top: Math.min(...sorted.map((w) => w.y - w.size * 0.75)),
    bottom: Math.max(...sorted.map((w) => w.y + w.size * 0.22)),
    y,
    size,
    leader,
  };
}
const dots = /^[.\u2026\u00b7]+$/;
/** Splits off the dots of a table of contents. They return as a tab leader. */
function leaders(words: Word[]): Frag[] {
  const out: Frag[] = [];
  let part: Word[] = [],
    lead = false;
  for (let i = 0; i < words.length;) {
    let j = i,
      count = 0;
    while (j < words.length && dots.test(words[j].text))
      count += words[j++].text.length;
    if (count >= 5 && j > i) {
      if (part.length) out.push(fragOf(part, lead));
      part = [];
      lead = true;
      i = j;
    } else {
      // "Contents......4" can also arrive as one word.
      const joined = words[i].text.match(/^(.*?[^.])(\.{5,})(\S*)$/);
      if (joined && !joined[3]) {
        const share = joined[1].length / words[i].text.length;
        part.push({
          ...words[i],
          text: joined[1],
          width: words[i].width * share,
          advances: words[i].advances.slice(0, joined[1].length),
        });
        out.push(fragOf(part, lead));
        part = [];
        lead = true;
      } else part.push(words[i]);
      i++;
    }
  }
  if (part.length) out.push(fragOf(part, lead));
  return out;
}
/** Groups level words into fragments, then attaches superscripts and subscripts. */
export function fragments(input: Word[]): Frag[] {
  const rows: Word[][] = [];
  for (const w of [...input].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.findLast(
      (r) =>
        Math.abs(r[0].y - w.y) <
        Math.max(0.5, Math.min(r[0].size, w.size) * 0.1),
    );
    if (row) row.push(w);
    else rows.push([w]);
  }
  let frags: Frag[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let part: Word[] = [];
    for (const w of row) {
      const prev = part.at(-1);
      const gap = prev ? w.x - endOf(prev) : 0;
      const em = prev ? Math.max(prev.size, w.size) : 0;
      if (prev && (gap > em * 0.9 || gap < -em * 0.6)) {
        frags.push(...leaders(part));
        part = [];
      }
      part.push(w);
    }
    if (part.length) frags.push(...leaders(part));
  }
  // Small raised or lowered text belongs to the line it touches.
  const small = [...frags].sort((a, b) => a.size - b.size);
  const gone = new Set<Frag>();
  for (const s of small) {
    let best: Frag | undefined,
      distance = Infinity;
    for (const h of frags) {
      if (h === s || gone.has(h) || s.size > h.size * 0.87) continue;
      const rise = h.y - s.y;
      if (Math.abs(rise) < h.size * 0.06 || rise > h.size * 0.62) continue;
      if (rise < -h.size * 0.4) continue;
      if (s.x0 < h.x0 - h.size * 0.3 || s.x0 > h.x1 + h.size * 0.3) continue;
      const clash = h.words.some(
        (w) => Math.min(endOf(w), s.x1) - Math.max(w.x, s.x0) > h.size * 0.12,
      );
      if (!clash && Math.abs(rise) < distance) {
        best = h;
        distance = Math.abs(rise);
      }
    }
    if (!best) continue;
    const host = best;
    const merged = fragOf(
      [
        ...host.words,
        ...s.words.map((w) => ({
          ...w,
          shift: host.y - w.y + (w.shift ?? 0) * 0,
        })),
      ],
      host.leader,
    );
    gone.add(s);
    gone.add(host);
    frags = [...frags.filter((f) => f !== s && f !== host), merged];
  }
  // A long superscript can hold two halves of one line apart.
  frags.sort((a, b) => a.y - b.y || a.x0 - b.x0);
  for (let i = 0; i < frags.length; i++)
    for (let j = i + 1; j < frags.length; j++) {
      const a = frags[i],
        b = frags[j];
      if (b.y - a.y > 1) break;
      const [l, r] = a.x0 < b.x0 ? [a, b] : [b, a];
      const gap = r.x0 - l.x1;
      if (
        !r.leader &&
        Math.abs(a.y - b.y) < 0.5 &&
        gap > -1 &&
        gap < Math.max(a.size, b.size) * 0.9 &&
        l.words.some((w) => w.shift)
      ) {
        frags[i] = fragOf([...l.words, ...r.words], l.leader);
        frags.splice(j, 1);
        j = i;
      }
    }
  return frags;
}

export type Rule = {
  y: number;
  x0: number;
  x1: number;
  weight: number;
  color: string;
  path: Path;
};
/** Thin level lines, whether they were stroked or filled. */
export function levelRules(paths: Path[]): Rule[] {
  return paths
    .filter((p) => p.height <= 2.6 && p.width > 2 && p.width > p.height * 2)
    .filter((p) => (p.fill && p.rect) || (p.stroke && p.height < 0.6))
    .map((p) => ({
      y: p.y + p.height / 2,
      x0: p.x,
      x1: p.x + p.width,
      weight: Math.max(p.height, p.stroke ? p.weight : 0),
      color: p.fill ?? p.stroke ?? "#000000",
      path: p,
    }));
}
/** Lines drawn under or through words become text formatting. */
export function decorate(words: Word[], paths: Path[]): Path[] {
  const used = new Set<Path>();
  const level = words.filter((w) => !w.angle);
  for (const rule of levelRules(paths)) {
    if (rule.weight > 2) continue;
    const near = level.filter(
      (w) =>
        rule.y - w.y > -w.size * 0.42 &&
        rule.y - w.y < w.size * 0.3 &&
        Math.min(endOf(w), rule.x1) - Math.max(w.x, rule.x0) > w.width * 0.7,
    );
    if (!near.length) continue;
    const x0 = Math.min(...near.map((w) => w.x)),
      x1 = Math.max(...near.map(endOf));
    if (rule.x0 < x0 - 2.5 || rule.x1 > x1 + 2.5) continue;
    const drop = (rule.y - near[0].y) / near[0].size;
    // Between the two lies ink of the letters themselves, such as a fraction bar.
    if (drop > -0.02) near.forEach((w) => (w.underline = true));
    else if (drop < -0.14) near.forEach((w) => (w.strike = true));
    else continue;
    used.add(rule.path);
  }
  return paths.filter((p) => !used.has(p));
}
