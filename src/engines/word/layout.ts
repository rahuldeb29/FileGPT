import {
  decorate,
  endOf,
  fragments,
  fragOf,
  levelRules,
  middle,
  type Frag,
  type Rule,
} from "./lines";
import type { Image, PageContent, Path, Word } from "./page";
import {
  alignedTable,
  drawnTables,
  explode,
  rowsOf,
  ruledTables,
  type Cell,
  type Grid,
} from "./tables";

/** Turns painted text into the structure a person would type: columns, paragraphs, lists, tables. */

export type Align = "left" | "right" | "center" | "both";
export type Stop = {
  at: number;
  align: "left" | "right" | "center";
  dots?: boolean;
};
export type Line = {
  y: number;
  x0: number;
  x1: number;
  top: number;
  bottom: number;
  size: number;
  frags: Frag[];
};
export type Marker = {
  text: string;
  /** Font of the printed marker, or none when it was drawn as a shape. */
  word?: Word;
  x: number;
  ordered?: { value: number; pattern: string; format: string };
  color: string;
  size: number;
};
export type Para = {
  kind: "para";
  lines: Line[];
  /** Edges of the column or cell this text sits in. */
  from: number;
  to: number;
  align: Align;
  left: number;
  first: number;
  right: number;
  pitch: number;
  size: number;
  stops: Stop[];
  marker?: Marker;
  rule?: Rule;
  heading?: number;
};
export type TableNode = {
  kind: "table";
  grid: Grid;
  cells: { cell: Cell; nodes: Node[] }[];
  x0: number;
  x1: number;
  top: number;
  bottom: number;
};
export type PictureNode = {
  kind: "picture";
  image: Image;
  x0: number;
  x1: number;
  top: number;
  bottom: number;
};
export type ColumnsNode = {
  kind: "columns";
  cols: { x0: number; x1: number; nodes: Node[] }[];
  x0: number;
  x1: number;
  top: number;
  bottom: number;
};
export type Node = Para | TableNode | PictureNode | ColumnsNode;
export type Turned = {
  words: Word[];
  angle: number;
};
export type Page = {
  index: number;
  width: number;
  height: number;
  nodes: Node[];
  shapes: Path[];
  images: Image[];
  turned: Turned[];
  x0: number;
  x1: number;
  top: number;
  bottom: number;
};

type Item = Frag | TableNode | PictureNode;
type Context = {
  size: number;
  /** Most long paragraphs in the document end flush right. */
  justified: boolean;
  rules: Rule[];
  dots: Path[];
  obstacles: Image[];
  used: Set<Path>;
  fontOf: (w: Word) => { bold: boolean; italic: boolean; family: string };
};

const bulletText =
  /^[\u2022\u25cf\u25cb\u25e6\u25aa\u25ab\u25a0\u25a1\u2023\u2043\u2219\u00b7\u2013\u2014\u25b8\u25ba\u25b9\u27a2\u2713\u2714\u25c6\u25c7*\uf0b7\uf0a7\uf0d8\uf0fc\uf076\uf0a8-]$/;
const numbered = /^(\(?)(\d{1,3}|[a-zA-Z]|[ivx]{2,5}|[IVX]{2,5})([.)])$/;

function markerOf(words: Word[]): Marker | undefined {
  const [first, second] = words;
  if (!first || !second || first.shift) return;
  const gap = second.x - endOf(first);
  if (gap < first.size * 0.16) return;
  if (bulletText.test(first.text)) {
    // A dash between words is punctuation. A dash that hangs is a bullet.
    if (/[\u2013\u2014*-]/.test(first.text) && gap < first.size * 0.22) return;
    return {
      text: first.text,
      word: first,
      x: first.x,
      color: first.color,
      size: first.size,
    };
  }
  const m = first.text.match(numbered);
  if (!m || gap < first.size * 0.2) return;
  const digit = /\d/.test(m[2]);
  const roman = !digit && /^[ivx]{2,}$|^[IVX]{2,}$/.test(m[2]);
  const value = digit
    ? Number(m[2])
    : roman
      ? [..."ivxlc"].length && romanValue(m[2].toLowerCase())
      : m[2].toLowerCase().charCodeAt(0) - 96;
  return {
    text: first.text,
    word: first,
    x: first.x,
    color: first.color,
    size: first.size,
    ordered: {
      value,
      pattern: m[1] + "%1" + m[3],
      format: digit
        ? "decimal"
        : roman
          ? m[2] === m[2].toLowerCase()
            ? "lowerRoman"
            : "upperRoman"
          : m[2] === m[2].toLowerCase()
            ? "lowerLetter"
            : "upperLetter",
    },
  };
}
function romanValue(s: string) {
  const v: Record<string, number> = { i: 1, v: 5, x: 10 };
  return [...s].reduce(
    (sum, c, i) => sum + (v[c] < (v[s[i + 1]] ?? 0) ? -v[c] : v[c]),
    0,
  );
}
const lineOf = (frags: Frag[]): Line => {
  const main = frags.reduce((a, b) =>
    b.x1 - b.x0 > a.x1 - a.x0 && b.size >= a.size ? b : a,
  );
  return {
    y: main.y,
    size: Math.max(...frags.map((f) => f.size)),
    x0: Math.min(...frags.map((f) => f.x0)),
    x1: Math.max(...frags.map((f) => f.x1)),
    top: Math.min(...frags.map((f) => f.top)),
    bottom: Math.max(...frags.map((f) => f.bottom)),
    frags,
  };
};
const wordsIn = (l: Line) => l.frags.flatMap((f) => f.words);

/** Finds the tallest stretch where text stands in separate columns side by side. */
function columnSplit(items: Item[], x0: number, x1: number, size: number) {
  type Split = {
    at: number;
    gap: number;
    left: Item[];
    right: Item[];
    score: number;
  };
  let best: Split | undefined;
  const text = items.filter((i): i is Frag => "words" in i);
  if (text.length < 6) return;
  const edges = [...new Set(items.map((i) => Math.round(i.x1)))]
    .filter((e) => e > x0 + size * 2 && e < x1 - size * 2)
    .sort((a, b) => a - b);
  const tried = new Set<string>();
  for (const edge of edges) {
    const at = edge + size * 0.35;
    const blockers = items
      .filter((i) => i.x0 < at - 0.5 && i.x1 > at + 0.5)
      .sort((a, b) => a.top - b.top);
    const free = items.filter((i) => !blockers.includes(i));
    const cuts = [
      -Infinity,
      ...blockers.map((b) => (b.top + b.bottom) / 2),
      Infinity,
    ];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const band = free.filter((f) => {
        const mid = (f.top + f.bottom) / 2;
        return mid > cuts[i] && mid < cuts[i + 1];
      });
      const left = band.filter((f) => f.x1 <= at + 0.5),
        right = band.filter((f) => f.x0 >= at - 0.5);
      if (left.length < 2 || right.length < 2) continue;
      const key = i + ":" + left.length + ":" + right.length + ":" + cuts[i];
      if (tried.has(key)) continue;
      tried.add(key);
      const inner = Math.max(...left.map((f) => f.x1)),
        outer = Math.min(...right.map((f) => f.x0));
      if (outer - inner < size * 0.75) continue;
      if (!independent(left, right, size)) continue;
      const height =
        Math.max(...band.map((f) => f.bottom)) -
        Math.min(...band.map((f) => f.top));
      const score =
        Math.min(left.length, right.length) *
        height *
        (1 + (outer - inner) / 200);
      if (!best || score > best.score)
        best = {
          at: (inner + outer) / 2,
          gap: outer - inner,
          left,
          right,
          score,
        };
    }
  }
  return best;
}
/** Columns are read on their own. Tab-aligned text shares its baselines row by row. */
function independent(left: Item[], right: Item[], size: number) {
  const baselines = (list: Item[]) => {
    const out: number[] = [];
    for (const i of list)
      if ("words" in i && !out.some((y) => Math.abs(y - i.y) < size * 0.1))
        out.push(i.y);
    return out;
  };
  const l = baselines(left),
    r = baselines(right);
  if (l.length < 3 || r.length < 3) return false;
  const [few, many] = l.length < r.length ? [l, r] : [r, l];
  const alone = few.filter(
    (y) => !many.some((o) => Math.abs(o - y) < size * 0.12),
  ).length;
  if (alone >= 2 && alone > few.length * 0.3) return true;
  const fill = (list: Item[], count: number) => {
    const from = Math.min(...list.map((i) => i.x0)),
      to = Math.max(...list.map((i) => i.x1));
    const wide = list.filter((i) => i.x1 - i.x0 > (to - from) * 0.8).length;
    return to - from > size * 11 ? wide / count : 0;
  };
  return (
    l.length >= 4 &&
    r.length >= 4 &&
    fill(left, l.length) > 0.5 &&
    fill(right, r.length) > 0.5
  );
}
function split(
  items: Item[],
  x0: number,
  x1: number,
  ctx: Context,
  depth = 0,
): Node[] {
  if (!items.length) return [];
  const found = depth < 5 ? columnSplit(items, x0, x1, ctx.size) : undefined;
  if (!found) return flow(items, x0, x1, ctx);
  const inside = new Set([...found.left, ...found.right]);
  const top = Math.min(...[...inside].map((i) => i.top)),
    bottom = Math.max(...[...inside].map((i) => i.bottom));
  const rest = items.filter((i) => !inside.has(i));
  const above = rest.filter((i) => (i.top + i.bottom) / 2 < (top + bottom) / 2),
    below = rest.filter((i) => !above.includes(i));
  const cols: ColumnsNode["cols"] = [];
  for (const [side, from, to] of [
    [found.left, x0, Math.max(...found.left.map((i) => i.x1))],
    [found.right, Math.min(...found.right.map((i) => i.x0)), x1],
  ] as const) {
    const nodes = split(side as Item[], from, to, ctx, depth + 1);
    if (nodes.length === 1 && nodes[0].kind === "columns")
      cols.push(...nodes[0].cols);
    else cols.push({ x0: from, x1: to, nodes });
  }
  return [
    ...split(above, x0, x1, ctx, depth + 1),
    { kind: "columns", cols, x0, x1, top, bottom },
    ...split(below, x0, x1, ctx, depth + 1),
  ];
}

/** One column of content, from top to bottom. */
function flow(items: Item[], x0: number, x1: number, ctx: Context): Node[] {
  const frags = items.filter((i): i is Frag => "words" in i);
  const objects = items.filter(
    (i): i is TableNode | PictureNode => !("words" in i),
  );
  const lines = rowsOf(frags).map((r) => heal(lineOf(r), x1));
  const nodes: Node[] = [...objects];
  // Aligned text in three or more columns reads as a table.
  let plain: Line[] = [];
  const flush = () => {
    if (plain.length) nodes.push(...paragraphs(plain, x0, x1, ctx));
    plain = [];
  };
  for (let i = 0; i < lines.length;) {
    let j = i;
    while (
      j < lines.length &&
      lines[j].frags.length >= 2 &&
      !lines[j].frags.some((f) => f.leader) &&
      (j === i || lines[j].y - lines[j - 1].y < lines[j].size * 3)
    )
      j++;
    let made = false;
    for (let end = j; end - i >= 3 && !made; end--) {
      const group = lines.slice(i, end);
      if (group.filter((l) => l.frags.length >= 3).length < group.length * 0.6)
        continue;
      const grid = alignedTable(
        group.map((l) => l.frags),
        Math.min(...group.map((l) => l.x0)),
        Math.max(...group.map((l) => l.x1)),
      );
      if (!grid) continue;
      flush();
      nodes.push(tableNode(grid, ctx));
      i = end;
      made = true;
    }
    if (!made) plain.push(lines[i++]);
  }
  flush();
  const top = (n: Node) => (n.kind === "para" ? n.lines[0].top : n.top);
  return nodes.sort((a, b) => top(a) - top(b));
}
/** Wide, even gaps are justified text, not separate pieces. */
function heal(line: Line, right: number): Line {
  if (line.frags.length < 2 || line.frags.some((f) => f.leader)) return line;
  const words = wordsIn(line);
  const gaps = words.slice(1).map((w, i) => w.x - endOf(words[i]));
  const usual = middle(gaps.filter((g) => g > line.size * 0.1));
  const wide = Math.max(...gaps);
  if (
    words.length >= 4 &&
    line.x1 > right - line.size &&
    usual > line.size * 0.3 &&
    wide < usual * 1.7
  )
    return lineOf([fragOf(words)]);
  return line;
}
function tableNode(grid: Grid, ctx: Context): TableNode {
  const { xs, ys } = grid;
  const cells = grid.cells.map((cell) => {
    const from = xs[cell.col],
      to = xs[cell.col + cell.cols];
    const frags = fragments(cell.words);
    const lines = rowsOf(frags).map(lineOf);
    return {
      cell,
      nodes: lines.length ? paragraphs(lines, from, to, ctx, true) : [],
    };
  });
  // The rows of a column share one alignment, which one cell alone cannot show.
  for (let c = 0; c + 1 < xs.length; c++) {
    const own = cells.filter((x) => x.cell.col === c && x.cell.cols === 1);
    const singles = own.flatMap((x) =>
      x.nodes.filter((n): n is Para => n.kind === "para" && !n.marker),
    );
    if (singles.length < 2) continue;
    const spread = (pick: (p: Para) => number) => {
      const v = singles.map(pick);
      return Math.max(...v) - Math.min(...v);
    };
    const l = spread((p) => p.lines[0].x0),
      r = spread((p) => p.lines[0].x1),
      m = spread((p) => p.lines[0].x0 + p.lines[0].x1) / 2;
    const align: Align | undefined =
      l < 1.2 ? "left" : r < 1.2 ? "right" : m < 1.2 ? "center" : undefined;
    if (align)
      for (const p of singles) if (p.lines.length === 1) realign(p, align);
  }
  return {
    kind: "table",
    grid,
    cells,
    x0: xs[0],
    x1: xs.at(-1)!,
    top: ys[0],
    bottom: ys.at(-1)!,
  };
}
function realign(p: Para, align: Align) {
  p.align = align;
  p.left = align === "left" ? p.lines[0].x0 : p.from;
  p.first = 0;
  p.right = align === "right" ? p.lines[0].x1 : p.to;
}

function paragraphs(
  lines: Line[],
  from: number,
  to: number,
  ctx: Context,
  cell = false,
): Para[] {
  const edge = (l: Line) => {
    // Text beside a picture ends at the picture.
    let right = to;
    for (const o of ctx.obstacles)
      if (
        o.x > l.x0 + l.size * 2 &&
        o.x < to &&
        o.y < l.bottom &&
        o.y + o.height > l.top
      )
        right = Math.min(right, o.x);
    return right;
  };
  const extent = Math.max(...lines.map((l) => l.x1));
  const marked = lines.map((l) => {
    const words = wordsIn(l);
    const printed = markerOf(words);
    if (printed) return printed;
    const dot = ctx.dots.find(
      (d) =>
        !ctx.used.has(d) &&
        d.x + d.width < l.x0 + 0.5 &&
        l.x0 - d.x < l.size * 3.2 &&
        d.y + d.height / 2 > l.y - l.size * 0.62 &&
        d.y + d.height / 2 < l.y + l.size * 0.05,
    );
    if (!dot) return;
    ctx.used.add(dot);
    const square = dot.rect;
    return {
      text: dot.fill ? (square ? "\u25aa" : "\u2022") : "\u25e6",
      x: dot.x,
      color: dot.fill ?? dot.stroke ?? "#000000",
      size: l.size,
    } satisfies Marker;
  });
  // A lone "1." or "A." is a heading or an initial. A sequence at one edge is a list.
  marked.forEach((m, i) => {
    if (!m?.ordered) return;
    const beside = marked.some(
      (o, j) =>
        j !== i &&
        o?.ordered &&
        o.ordered.pattern === m.ordered!.pattern &&
        o.ordered.format === m.ordered!.format &&
        Math.abs(o.ordered.value - m.ordered!.value) === 1 &&
        o.ordered.value - m.ordered!.value === Math.sign(j - i) &&
        Math.abs(o.x + (o.word?.width ?? 0) - m.x - (m.word?.width ?? 0)) < 3 &&
        Math.abs(j - i) < 30,
    );
    const heading = ctx.fontOf(m.word!).bold && wordsIn(lines[i]).length < 14;
    if (!beside || heading) marked[i] = undefined;
  });
  const start = (i: number) => {
    const m = marked[i];
    if (!m) return lines[i].x0;
    return m.word ? wordsIn(lines[i])[1].x : lines[i].x0;
  };
  const tone = (l: Line) => {
    const words = wordsIn(l);
    const letters = words.reduce((n, w) => n + w.text.length, 0);
    const bold = words.reduce(
      (n, w) => n + (ctx.fontOf(w).bold ? w.text.length : 0),
      0,
    );
    return bold > letters * 0.95
      ? "bold"
      : bold < letters * 0.05
        ? "plain"
        : "mixed";
  };
  const pieces = (l: Line, i: number) =>
    l.frags.length - (marked[i]?.word && l.frags[0].words.length === 1 ? 1 : 0);

  const groups: number[][] = [];
  lines.forEach((line, i) => {
    const group = groups.at(-1);
    const k = group?.at(-1);
    if (group === undefined || k === undefined || !joins(group, k, line, i))
      groups.push([i]);
    else group.push(i);
  });
  function joins(group: number[], k: number, line: Line, i: number) {
    const prev = lines[k];
    const step = line.y - prev.y;
    const size = Math.max(prev.size, line.size);
    if (marked[i] || pieces(line, i) > 1 || pieces(prev, k) > 1) return false;
    if (step < size * 0.7 || step > size * 1.95) return false;
    if (Math.abs(prev.size - line.size) > size * 0.06) return false;
    if (tone(prev) !== tone(line)) {
      if (tone(prev) === "bold" && tone(line) === "plain") return false;
      if (tone(prev) === "plain" && tone(line) === "bold") return false;
    }
    const a = wordsIn(prev)[0],
      b = wordsIn(line)[0];
    if (
      group.length === 1 &&
      a.color !== b.color &&
      wordsIn(prev).at(-1)!.color !== b.color
    )
      return false;
    if (group.length > 1) {
      const pitch = (prev.y - lines[group[0]].y) / (group.length - 1);
      if (Math.abs(step - pitch) > Math.max(0.9, size * 0.09)) return false;
    }
    if (
      ctx.rules.some(
        (r) =>
          r.y > prev.y + 1 &&
          r.y < line.y - line.size * 0.5 &&
          r.x0 < line.x1 &&
          r.x1 > line.x0,
      )
    )
      return false;
    const near = (p: number, q: number) =>
      Math.abs(p - q) < Math.max(1.2, size * 0.12);
    const limit = Math.min(edge(prev), extent);
    const next = wordsIn(line)[0];
    // The writer would have put this word on the line above if it had fitted.
    const full = prev.x1 + size * 0.2 + next.width > limit - size * 0.35;
    const first = start(group[0]);
    const body = group.length > 1 ? lines[group[1]].x0 : undefined;
    if (body !== undefined && near(line.x0, body)) return full;
    if (body === undefined) {
      if (near(line.x0, first)) return full;
      if (marked[group[0]]) return false;
      const indent = first - line.x0;
      if (indent > size * 0.6 && indent < size * 5) return full;
      if (indent < -size * 0.6 && indent > -size * 4.5) {
        // A hanging indent repeats. One deeper line alone starts something new.
        const after = lines[i + 1];
        return (
          full &&
          !!after &&
          near(after.x0, line.x0) &&
          after.y - line.y < size * 1.95
        );
      }
    }
    const centered = (l: Line) =>
      near((l.x0 + l.x1) / 2, (prev.x0 + prev.x1) / 2);
    return (
      centered(line) && !near(prev.x0, line.x0) && step < size * 1.7 && full
    );
  }

  const paras = groups.map((group): Para => {
    const own = group.map((i) => lines[i]);
    const marker = marked[group[0]];
    const first = start(group[0]);
    const head = own[0];
    const size = middle(own.map((l) => l.size));
    const pitch =
      own.length > 1 ? (own.at(-1)!.y - head.y) / (own.length - 1) : 0;
    if (marker?.word) {
      // The list format prints the marker, so it leaves the text.
      const frags = head.frags
        .map((f) => f.words.filter((w) => w !== marker.word))
        .filter((w) => w.length)
        .map((w, i) => fragOf(w, head.frags[i]?.leader && i > 0));
      own[0] = { ...lineOf(frags), y: head.y, size: head.size };
    }
    const base: Para = {
      kind: "para",
      lines: own,
      from,
      to,
      align: "left",
      left: own.length > 1 ? own[1].x0 : first,
      first: 0,
      right: to,
      pitch,
      size,
      stops: [],
      marker,
    };
    base.first = first - base.left;
    const close = (a: number, b: number) =>
      Math.abs(a - b) < Math.max(1.2, size * 0.1);
    if (own.some((l) => l.frags.length > 1)) return base;
    const middleOf = (l: Line) => (l.x0 + l.x1) / 2;
    if (own.length === 1) {
      const l = own[0],
        room = to - from;
      if (marker || room < size) return base;
      const inset = l.x0 - from,
        tail = to - l.x1;
      if (Math.abs(inset - tail) < 3 && inset > size * 0.6 && !cell)
        realign(base, "center");
      else if (cell && Math.abs(inset - tail) < 1.5 && inset > size * 1.2)
        realign(base, "center");
      else if (tail < 2 && inset > room * 0.3 && !cell) realign(base, "right");
      else if (cell && tail < inset * 0.5 && inset > size * 1.5)
        realign(base, "right");
      return base;
    }
    const rest = own.slice(1);
    const flushLeft = rest.every((l) => close(l.x0, base.left));
    if (flushLeft) {
      const inner = own.slice(0, -1);
      const right = Math.max(...own.map((l) => l.x1));
      const even = inner.every((l) => Math.abs(l.x1 - right) < 1.3);
      const reaches = right > Math.min(edge(head), extent) - size * 0.5;
      const spread = inner.map((l) => {
        const w = wordsIn(l);
        const gaps = w.slice(1).map((v, i) => (v.x - endOf(w[i])) / l.size);
        return middle(gaps.filter((g) => g > 0.1));
      });
      const varied = Math.max(...spread) - Math.min(...spread) > 0.025;
      if (
        even &&
        (inner.length >= 3 ? varied || ctx.justified : ctx.justified && reaches)
      ) {
        base.align = "both";
        base.right = right;
      } else base.right = Math.max(right, Math.min(edge(head), to));
      return base;
    }
    if (own.every((l) => close(middleOf(l), middleOf(head)))) {
      base.align = "center";
      base.left = from;
      base.first = 0;
    } else if (own.every((l) => close(l.x1, head.x1))) {
      base.align = "right";
      base.left = from;
      base.first = 0;
      base.right = head.x1;
    }
    return base;
  });
  tabStops(paras, to);
  attachRules(paras, from, to, ctx);
  return paras;
}
/** Pieces of a line held apart become tab stops, aligned as their neighbours are. */
function tabStops(paras: Para[], to: number) {
  const tabbed = paras.flatMap((p) =>
    p.lines.filter((l) => l.frags.length > 1),
  );
  for (const p of paras)
    for (const l of p.lines)
      l.frags.slice(1).forEach((f, k) => {
        const others = tabbed
          .filter((o) => o !== l && Math.abs(o.y - l.y) < 400)
          .flatMap((o) => o.frags.slice(1));
        const right = others.filter((o) => Math.abs(o.x1 - f.x1) < 0.8).length,
          left = others.filter((o) => Math.abs(o.x0 - f.x0) < 0.8).length,
          mid = others.filter(
            (o) => Math.abs(o.x0 + o.x1 - f.x0 - f.x1) < 1.2,
          ).length;
        const last = k === l.frags.length - 2;
        const align =
          (last && f.x1 > to - 2.5 && left <= right) ||
          right > Math.max(left, mid)
            ? "right"
            : mid > Math.max(left, right)
              ? "center"
              : "left";
        p.stops.push({
          at:
            align === "right"
              ? f.x1
              : align === "left"
                ? f.x0
                : (f.x0 + f.x1) / 2,
          align,
          dots: f.leader,
        });
      });
}
/** A line under a heading becomes the paragraph's own border, so it moves with the text. */
function attachRules(paras: Para[], from: number, to: number, ctx: Context) {
  for (const rule of ctx.rules) {
    if (ctx.used.has(rule.path) || rule.weight > 6) continue;
    const p = paras.findLast((p) => p.lines.at(-1)!.y < rule.y);
    if (!p || p.rule || p.lines.length > 1) continue;
    const l = p.lines[0];
    const drop = rule.y - rule.weight / 2 - l.y;
    if (drop < l.size * 0.2 || drop > l.size * 0.9 + 6) continue;
    const below = paras.some(
      (o) => o !== p && o.lines[0].y > l.y && o.lines[0].top < rule.y - 1,
    );
    if (below) continue;
    const left = p.align === "left" ? Math.min(p.left, l.x0) : from;
    if (Math.abs(rule.x0 - left) > 3 || rule.x1 < l.x1 - 2 || rule.x1 > to + 6)
      continue;
    if (p.align !== "left" && Math.abs(rule.x1 - to) > 3) continue;
    p.rule = rule;
    ctx.used.add(rule.path);
  }
}

const small = (p: Path, size: number) =>
  p.width > 1.2 &&
  p.height > 1.2 &&
  p.width < size * 0.75 &&
  p.height < size * 0.75 &&
  Math.abs(p.width - p.height) < 1.2 &&
  p.data.length < 80;

export function layoutPage(
  content: PageContent,
  fontOf: Context["fontOf"],
  justified: boolean,
  /** Text area to align against, for a header or footer on its own. */
  area?: { x0: number; x1: number },
): Page {
  const { width, height } = content;
  const level = content.words.filter((w) => !w.angle);
  const letters = new Map<number, number>();
  for (const w of level) {
    const s = Math.round(w.size * 4) / 4;
    letters.set(s, (letters.get(s) ?? 0) + w.text.length);
  }
  const size = [...letters].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11;
  let paths = decorate(level, explode(content.paths));
  const taken = new Set<Word>();
  const grids = drawnTables(paths, level);
  for (const g of grids) {
    const own = new Set(g.paths);
    paths = paths.filter((p) => !own.has(p));
    g.cells.forEach((c) => c.words.forEach((w) => taken.add(w)));
  }
  const ruled = ruledTables(
    paths,
    level.filter((w) => !taken.has(w)),
  );
  for (const g of ruled) {
    const own = new Set(g.paths);
    paths = paths.filter((p) => !own.has(p));
    g.cells.forEach((c) => c.words.forEach((w) => taken.add(w)));
  }
  const used = new Set<Path>();
  const free = level.filter((w) => !taken.has(w));
  const behind = (i: Image) =>
    level.some(
      (w) =>
        w.x + w.width / 2 > i.x &&
        w.x + w.width / 2 < i.x + i.width &&
        w.y - w.size * 0.3 > i.y &&
        w.y - w.size * 0.3 < i.y + i.height,
    );
  const ctx: Context = {
    size,
    justified,
    rules: levelRules(paths).filter((r) => r.x1 - r.x0 > size * 3),
    dots: paths.filter((p) => small(p, size)),
    obstacles: content.images.filter((i) => !behind(i)),
    used,
    fontOf,
  };
  const frags = fragments(free);
  const items: Item[] = [
    ...frags,
    ...[...grids, ...ruled].map((g) => tableNode(g, ctx)),
  ];
  // A picture with nothing beside it stands in the text. Others keep their place on the page.
  const inline = new Set<Image>();
  for (const i of content.images) {
    if (i.rotation && Math.abs(i.rotation) > 0.5) continue;
    const crowded =
      behind(i) ||
      items.some((o) => o.top < i.y + i.height - 1 && o.bottom > i.y + 1) ||
      content.images.some(
        (o) => o !== i && o.y < i.y + i.height - 1 && o.y + o.height > i.y + 1,
      ) ||
      paths.some(
        (p) =>
          p.x < i.x + i.width &&
          p.x + p.width > i.x &&
          p.y < i.y + i.height &&
          p.y + p.height > i.y,
      );
    if (!crowded && items.length) inline.add(i);
  }
  for (const image of inline)
    items.push({
      kind: "picture",
      image,
      x0: image.x,
      x1: image.x + image.width,
      top: image.y,
      bottom: image.y + image.height,
    });
  const x0 =
      area?.x0 ?? Math.max(0, Math.min(width, ...items.map((i) => i.x0))),
    x1 = area?.x1 ?? Math.min(width, Math.max(0, ...items.map((i) => i.x1)));
  const nodes = split(items, x0, x1, ctx);
  const turned = new Map<number, Word[]>();
  for (const w of content.words)
    if (w.angle) {
      const a = Math.round(w.angle * 2) / 2;
      turned.set(a, [...(turned.get(a) ?? []), w]);
    }
  return {
    index: content.index,
    width,
    height,
    nodes,
    shapes: paths.filter((p) => !used.has(p)),
    images: content.images.filter((i) => !inline.has(i)),
    turned: [...turned].map(([angle, words]) => ({ angle, words })),
    x0,
    x1,
    top: Math.min(height, ...items.map((i) => i.top)),
    bottom: Math.max(0, ...items.map((i) => i.bottom)),
  };
}
/** Every paragraph of a page in reading order, including those in tables. */
export function parasOf(nodes: Node[]): Para[] {
  return nodes.flatMap((n) =>
    n.kind === "para"
      ? [n]
      : n.kind === "table"
        ? n.cells.flatMap((c) => parasOf(c.nodes))
        : n.kind === "columns"
          ? n.cols.flatMap((c) => parasOf(c.nodes))
          : [],
  );
}
/** Ranks larger or bolder standalone lines as headings, outside tables. */
export function headings(
  pages: Page[],
  body: number,
  bold: (w: Word) => boolean,
) {
  const outside = (nodes: Node[]): Para[] =>
    nodes.flatMap((n) =>
      n.kind === "para"
        ? [n]
        : n.kind === "columns"
          ? n.cols.flatMap((c) => outside(c.nodes))
          : [],
    );
  const found: { p: Para; rank: number }[] = [];
  for (const page of pages)
    for (const p of outside(page.nodes)) {
      const words = p.lines.flatMap(wordsIn);
      const text = words.map((w) => w.text).join(" ");
      if (p.marker || p.lines.length > 3 || words.length > 16) continue;
      if (p.lines.some((l) => l.frags.length > 1) || !/\p{L}{2}/u.test(text))
        continue;
      const large = p.size > body * 1.12,
        strong = words.every(bold);
      if (!large && !(strong && (p.rule || p.size >= body * 0.98))) continue;
      if (/[.;,]$/.test(text) && !large) continue;
      found.push({ p, rank: Math.round(p.size * 2) / 2 });
    }
  const ranks = [...new Set(found.map((f) => f.rank))].sort((a, b) => b - a);
  for (const { p, rank } of found)
    p.heading = Math.min(3, ranks.indexOf(rank) + 1);
}
