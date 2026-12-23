import { endOf, fragments, levelRules, type Frag, type Rule } from "./lines";
import type { Path, Word } from "./page";

/** Finds tables from their drawn lines and shading, or from columns of aligned text. */

export type Edge = { weight: number; color: string };
export type Cell = {
  row: number;
  col: number;
  rows: number;
  cols: number;
  words: Word[];
  fill?: string;
  top?: Edge;
  right?: Edge;
  bottom?: Edge;
  left?: Edge;
};
export type Grid = { xs: number[]; ys: number[]; cells: Cell[]; paths: Path[] };

type Segment = {
  /** Position across the line. */
  at: number;
  from: number;
  to: number;
  weight: number;
  color: string;
  paths: Path[];
};
/** Splits a fill made of many separate rectangles, as browsers and Excel write them. */
export function explode(paths: Path[]): Path[] {
  return paths.flatMap((p) => {
    if (p.rect || p.stroke || !p.fill || p.data.includes("C")) return [p];
    const starts = p.data.flatMap((v, i) => (v === "M" ? [i] : []));
    if (starts.length < 2 || starts.length > 2000) return [p];
    const parts: Path[] = [];
    for (const [k, start] of starts.entries()) {
      const data = p.data.slice(start, starts[k + 1]);
      const xs: number[] = [],
        ys: number[] = [];
      for (let i = 0; i < data.length; i++)
        if (typeof data[i] !== "string") {
          xs.push(data[i] as number);
          ys.push(data[++i] as number);
        }
      const x = Math.min(...xs),
        y = Math.min(...ys),
        width = Math.max(...xs) - x,
        height = Math.max(...ys) - y;
      const corners = xs.every(
        (v, i) =>
          (Math.abs(v - x) < 0.05 || Math.abs(v - x - width) < 0.05) &&
          (Math.abs(ys[i] - y) < 0.05 || Math.abs(ys[i] - y - height) < 0.05),
      );
      if (!corners || xs.length < 4 || xs.length > 5) return [p];
      parts.push({ ...p, data, x, y, width, height, rect: true });
    }
    return parts;
  });
}
function segments(paths: Path[]) {
  const level: Segment[] = [],
    upright: Segment[] = [];
  for (const p of paths) {
    if (p.fill && p.rect && Math.min(p.width, p.height) <= 2.6) {
      if (p.width > 3 && p.width >= p.height)
        level.push({
          at: p.y + p.height / 2,
          from: p.x,
          to: p.x + p.width,
          weight: p.height,
          color: p.fill,
          paths: [p],
        });
      else if (p.height > 3)
        upright.push({
          at: p.x + p.width / 2,
          from: p.y,
          to: p.y + p.height,
          weight: p.width,
          color: p.fill,
          paths: [p],
        });
      continue;
    }
    if (!p.stroke || p.data.includes("C")) continue;
    let sx = 0,
      sy = 0,
      cx = 0,
      cy = 0;
    const line = (x: number, y: number) => {
      const color = p.stroke!,
        weight = p.weight;
      if (Math.abs(y - cy) < 0.3 && Math.abs(x - cx) > 3)
        level.push({
          at: y,
          from: Math.min(x, cx),
          to: Math.max(x, cx),
          weight,
          color,
          paths: [p],
        });
      else if (Math.abs(x - cx) < 0.3 && Math.abs(y - cy) > 3)
        upright.push({
          at: x,
          from: Math.min(y, cy),
          to: Math.max(y, cy),
          weight,
          color,
          paths: [p],
        });
      cx = x;
      cy = y;
    };
    for (let i = 0; i < p.data.length;) {
      const op = p.data[i];
      if (op === "Z") {
        line(sx, sy);
        i++;
      } else {
        const x = p.data[i + 1] as number,
          y = p.data[i + 2] as number;
        if (op === "M") {
          sx = cx = x;
          sy = cy = y;
        } else line(x, y);
        i += 3;
      }
    }
  }
  return { level: merge(level), upright: merge(upright) };
}
/** Joins pieces of one line. Borders are often painted cell by cell. */
function merge(list: Segment[]) {
  const out: Segment[] = [];
  for (const s of list.sort((a, b) => a.at - b.at || a.from - b.from)) {
    const same = out.findLast(
      (o) =>
        Math.abs(o.at - s.at) < 0.9 &&
        s.from <= o.to + 1.6 &&
        s.to >= o.from - 1.6 &&
        o.color === s.color,
    );
    if (same) {
      same.from = Math.min(same.from, s.from);
      same.to = Math.max(same.to, s.to);
      same.weight = Math.max(same.weight, s.weight);
      same.paths.push(...s.paths);
    } else out.push({ ...s, paths: [...s.paths] });
  }
  return out;
}
function cluster(values: number[], tolerance = 2) {
  const out: number[][] = [];
  for (const v of values.sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last && v - last[0] < tolerance) last.push(v);
    else out.push([v]);
  }
  return out.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}
const covers = (list: Segment[], at: number, from: number, to: number) => {
  let sum = 0,
    found: Segment | undefined;
  for (const s of list) {
    if (Math.abs(s.at - at) > 2) continue;
    const part = Math.min(s.to, to - 0.5) - Math.max(s.from, from + 0.5);
    if (part > 0) {
      sum += part;
      if (!found || s.weight > found.weight) found = s;
    }
  }
  return sum > (to - from - 1) * 0.6 ? found : undefined;
};
const inBox = (w: Word, x0: number, y0: number, x1: number, y1: number) => {
  const x = w.x + w.width / 2,
    y = w.y - w.size * 0.3;
  return x > x0 && x < x1 && y > y0 && y < y1;
};

/** Tables with lines in both directions. */
export function drawnTables(paths: Path[], words: Word[]): Grid[] {
  const { level, upright } = segments(paths);
  const parent = [...level, ...upright].map((_, i) => i);
  const find = (i: number): number =>
    parent[i] === i ? i : (parent[i] = find(parent[i]));
  level.forEach((h, i) =>
    upright.forEach((v, j) => {
      if (
        v.at > h.from - 2.5 &&
        v.at < h.to + 2.5 &&
        h.at > v.from - 2.5 &&
        h.at < v.to + 2.5
      )
        parent[find(i)] = find(level.length + j);
    }),
  );
  const groups = new Map<number, { level: Segment[]; upright: Segment[] }>();
  [...level, ...upright].forEach((s, i) => {
    const id = find(i);
    const g = groups.get(id) ?? { level: [], upright: [] };
    (i < level.length ? g.level : g.upright).push(s);
    groups.set(id, g);
  });
  const out: Grid[] = [];
  for (const g of groups.values()) {
    if (!g.upright.length || g.level.length < 2) continue;
    // Rules may run past the outer uprights, leaving the edge columns open.
    const open = (side: number[]) =>
      cluster(side, 3).filter(
        (v) =>
          side.filter((s) => Math.abs(s - v) < 3).length >=
          Math.max(2, g.level.length * 0.6),
      );
    const xs = cluster([
      ...g.upright.map((v) => v.at),
      ...open(g.level.map((h) => h.from)),
      ...open(g.level.map((h) => h.to)),
    ]);
    const ys = cluster(g.level.map((h) => h.at));
    if (xs.length < 2 || ys.length < 2 || xs.length > 60 || ys.length > 250)
      continue;
    const grid = gridOf(xs, ys, g.level, g.upright, words);
    if (!grid) continue;
    const written = grid.cells.filter((c) => c.words.length).length;
    if (grid.cells.length < 2 || written < 2) continue;
    grid.paths = [...g.level, ...g.upright].flatMap((s) => s.paths);
    shade(grid, paths);
    out.push(grid);
  }
  return out;
}
function gridOf(
  xs: number[],
  ys: number[],
  level: Segment[],
  upright: Segment[],
  words: Word[],
): Grid | undefined {
  const rows = ys.length - 1,
    cols = xs.length - 1;
  type Area = { r0: number; r1: number; c0: number; c1: number };
  let areas: Area[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) areas.push({ r0: r, r1: r, c0: c, c1: c });
  const join = (a: Area, b: Area): Area => ({
    r0: Math.min(a.r0, b.r0),
    r1: Math.max(a.r1, b.r1),
    c0: Math.min(a.c0, b.c0),
    c1: Math.max(a.c1, b.c1),
  });
  const holding = (r: number, c: number) =>
    areas.find((a) => r >= a.r0 && r <= a.r1 && c >= a.c0 && c <= a.c1)!;
  const unite = (a: Area, b: Area) => {
    if (a === b) return;
    let area = join(a, b);
    // Merged cells are rectangles, so absorb whatever the joined area touches.
    for (;;) {
      const hit = areas.filter(
        (o) =>
          o.r0 <= area.r1 &&
          o.r1 >= area.r0 &&
          o.c0 <= area.c1 &&
          o.c1 >= area.c0,
      );
      const next = hit.reduce(join, area);
      areas = areas.filter((o) => !hit.includes(o));
      const same =
        next.r0 === area.r0 &&
        next.r1 === area.r1 &&
        next.c0 === area.c0 &&
        next.c1 === area.c1;
      area = next;
      if (same) break;
    }
    areas.push(area);
  };
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      if (c + 1 < cols && !covers(upright, xs[c + 1], ys[r], ys[r + 1]))
        unite(holding(r, c), holding(r, c + 1));
      if (r + 1 < rows && !covers(level, ys[r + 1], xs[c], xs[c + 1]))
        unite(holding(r, c), holding(r + 1, c));
    }
  const edge = (s?: Segment): Edge | undefined =>
    s && { weight: s.weight, color: s.color };
  const cells = areas
    .sort((a, b) => a.r0 - b.r0 || a.c0 - b.c0)
    .map((a): Cell => {
      const x0 = xs[a.c0],
        x1 = xs[a.c1 + 1],
        y0 = ys[a.r0],
        y1 = ys[a.r1 + 1];
      return {
        row: a.r0,
        col: a.c0,
        rows: a.r1 - a.r0 + 1,
        cols: a.c1 - a.c0 + 1,
        words: words.filter((w) => !w.angle && inBox(w, x0, y0, x1, y1)),
        top: edge(covers(level, y0, x0, x1)),
        bottom: edge(covers(level, y1, x0, x1)),
        left: edge(covers(upright, x0, y0, y1)),
        right: edge(covers(upright, x1, y0, y1)),
      };
    });
  // Text running through the uprights means these lines are a drawing, not cells.
  const inner = words.filter(
    (w) => !w.angle && inBox(w, xs[0], ys[0], xs.at(-1)!, ys.at(-1)!),
  );
  const crossing = inner.filter((w) =>
    cells.some(
      (c) =>
        c.words.includes(w) &&
        (w.x < xs[c.col] - 2 || endOf(w) > xs[c.col + c.cols] + 2),
    ),
  );
  if (!inner.length || crossing.length > inner.length * 0.1) return;
  return { xs, ys, cells, paths: [] };
}
/** Gives each cell the topmost fill behind it and takes those fills off the page. */
function shade(grid: Grid, paths: Path[]) {
  const { xs, ys } = grid;
  const lines = new Set(grid.paths);
  const fills = paths.filter(
    (p) =>
      p.fill &&
      p.rect &&
      // One rectangle can carry both the colour and a border already read as grid lines.
      (!p.stroke || lines.has(p)) &&
      p.alpha > 0.98 &&
      Math.min(p.width, p.height) > 2.6 &&
      p.x > xs[0] - 3 &&
      p.x + p.width < xs.at(-1)! + 3 &&
      p.y > ys[0] - 3 &&
      p.y + p.height < ys.at(-1)! + 3,
  );
  for (const c of grid.cells) {
    const x0 = xs[c.col],
      x1 = xs[c.col + c.cols],
      y0 = ys[c.row],
      y1 = ys[c.row + c.rows];
    const back = fills
      .filter(
        (p) =>
          Math.max(0, Math.min(p.x + p.width, x1) - Math.max(p.x, x0)) *
            Math.max(0, Math.min(p.y + p.height, y1) - Math.max(p.y, y0)) >
          (x1 - x0) * (y1 - y0) * 0.75,
      )
      .at(-1);
    if (back && back.fill !== "#ffffff") c.fill = back.fill;
  }
  grid.paths.push(...fills);
}

type Column = { from: number; to: number };
/** Vertical bands that no more than a few rows cross. */
function gutters(rows: Frag[][], x0: number, x1: number, minimum: number) {
  const allowed = Math.floor(rows.length * 0.12);
  const edges = new Set<number>([x0, x1]);
  for (const f of rows.flat()) edges.add(f.x0).add(f.x1);
  const sorted = [...edges].sort((a, b) => a - b);
  const free: Column[] = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const from = sorted[i],
      to = sorted[i + 1],
      mid = (from + to) / 2;
    const blocked = rows.filter((r) =>
      r.some((f) => f.x0 < mid && f.x1 > mid),
    ).length;
    if (blocked > allowed) continue;
    const last = free.at(-1);
    if (last && Math.abs(last.to - from) < 0.01) last.to = to;
    else free.push({ from, to });
  }
  return free.filter(
    (g) => g.to - g.from >= minimum && g.from > x0 + 1 && g.to < x1 - 1,
  );
}
export function rowsOf(frags: Frag[]) {
  const rows: Frag[][] = [];
  for (const f of [...frags].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0].y - f.y) < Math.max(0.6, f.size * 0.12))
      row.push(f);
    else rows.push([f]);
  }
  rows.forEach((r) => r.sort((a, b) => a.x0 - b.x0));
  return rows;
}
/** Tables ruled only between rows, or drawn as shaded bands. */
export function ruledTables(paths: Path[], words: Word[]): Grid[] {
  type Line = { y: number; x0: number; x1: number; rule?: Rule; path: Path };
  const lines: Line[] = levelRules(paths).map((r) => ({
    y: r.y,
    x0: r.x0,
    x1: r.x1,
    rule: r,
    path: r.path,
  }));
  for (const p of paths)
    if (
      p.fill &&
      p.rect &&
      !p.stroke &&
      p.height > 8 &&
      p.height < 90 &&
      p.width > 100
    )
      lines.push(
        { y: p.y, x0: p.x, x1: p.x + p.width, path: p },
        { y: p.y + p.height, x0: p.x, x1: p.x + p.width, path: p },
      );
  // Cell-wide pieces of one row line count as one line.
  const joined: Line[] = [];
  for (const l of lines.sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const same = joined.findLast(
      (o) =>
        Math.abs(o.y - l.y) < 1.2 && l.x0 <= o.x1 + 1.6 && l.x1 >= o.x0 - 1.6,
    );
    if (same) {
      same.x0 = Math.min(same.x0, l.x0);
      same.x1 = Math.max(same.x1, l.x1);
      if (!same.rule && l.rule) Object.assign(same, { rule: l.rule, y: l.y });
    } else joined.push({ ...l });
  }
  const groups: Line[][] = [];
  for (const l of joined.filter((l) => l.x1 - l.x0 > 90)) {
    const g = groups.find(
      (g) => Math.abs(g[0].x0 - l.x0) < 3 && Math.abs(g[0].x1 - l.x1) < 3,
    );
    if (g) g.push(l);
    else groups.push([l]);
  }
  const out: Grid[] = [];
  const taken = new Set<Word>();
  for (const all of groups) {
    if (all.length < 2) continue;
    // Two tables can share the same width. A wide gap without rules separates them.
    const x0 = all[0].x0,
      x1 = all[0].x1;
    const level = words.filter((w) => !w.angle && !taken.has(w));
    const between = (a: number, b: number) =>
      level.filter((w) => inBox(w, x0 - 2, a, x1 + 2, b));
    for (let start = 0; start + 1 < all.length;) {
      let stop = start + 1;
      const build = (from: number, to: number) =>
        ruledGrid(all.slice(from, to + 1), x0, x1, between, level);
      let best: Grid | undefined,
        end = start;
      for (; stop < all.length; stop++) {
        const next = build(start, stop);
        if (next) {
          best = next;
          end = stop;
        } else if (best) break;
      }
      if (best) {
        best.cells.forEach((c) => c.words.forEach((w) => taken.add(w)));
        shade(best, paths);
        out.push(best);
        start = end;
      } else start++;
    }
  }
  return out;
}
function ruledGrid(
  lines: { y: number; rule?: Rule }[],
  x0: number,
  x1: number,
  between: (a: number, b: number) => Word[],
  all: Word[],
): Grid | undefined {
  const top = lines[0].y,
    bottom = lines.at(-1)!.y;
  const inside = between(top, bottom);
  if (inside.length < 4) return;
  const frags = fragments(inside);
  let rows = rowsOf(frags);
  // The heading row often sits above the first rule.
  const size = rows[0]?.[0].size ?? 10;
  const above = rowsOf(
    fragments(
      all.filter((w) => inBox(w, x0 - 2, top - size * 2.6, x1 + 2, top)),
    ),
  ).at(-1);
  const inner = gutters(rows, x0, x1, Math.max(4, size * 0.45));
  let start = top;
  if (
    above &&
    above.length >= 2 &&
    top - above[0].y < size * 1.6 &&
    above.every((f) => inner.every((g) => f.x1 < g.to + 1 || f.x0 > g.from - 1))
  ) {
    rows = [above, ...rows];
    start = above[0].y - size * 1.05;
  }
  if (rows.length < 2) return;
  const wide = rows.filter((r) => r.length >= 2).length;
  if (wide < 2 || wide < rows.length * 0.6) return;
  const gaps = gutters(rows, x0, x1, Math.max(4, size * 0.45)).filter(
    (g, i, a) => {
      const from = a[i - 1]?.to ?? x0,
        to = g.from;
      return (
        rows.filter((r) => r.some((f) => f.x1 > from && f.x0 < to)).length >=
        Math.max(1, rows.length * 0.3)
      );
    },
  );
  const ruled = lines.filter((l) => l.rule).length + (lines.length > 2 ? 1 : 0);
  if (!gaps.length) return;
  if (gaps.length === 1 && ruled < rows.length * 0.6) return;
  if (gaps.length === 1 && rows.length < 3) return;
  const xs = [x0, ...gaps.map((g) => (g.from + g.to) / 2), x1];
  // Rules bound the rows. Several baselines between two rules are rows of their own
  // unless the rules already separate most lines.
  const marks = [start === top ? top : start, ...lines.map((l) => l.y)].filter(
    (v, i, a) => !i || v - a[i - 1] > 2,
  );
  const dense = marks.length - 1 >= rows.length * 0.55;
  const ys: number[] = [marks[0]];
  for (let i = 0; i + 1 < marks.length; i++) {
    if (!dense) {
      const own = rows.filter(
        (r) => r[0].y > marks[i] && r[0].y < marks[i + 1],
      );
      for (let k = 0; k + 1 < own.length; k++) {
        const low = Math.max(...own[k].map((f) => f.bottom)),
          high = Math.min(...own[k + 1].map((f) => f.top));
        ys.push((low + high) / 2);
      }
    }
    ys.push(marks[i + 1]);
  }
  const words = rows.flat().flatMap((f) => f.words);
  const cells: Cell[] = [];
  const edges = (y: number): Edge | undefined => {
    const r = lines.find((l) => Math.abs(l.y - y) < 1.5)?.rule;
    return r && { weight: r.weight, color: r.color };
  };
  for (let r = 0; r + 1 < ys.length; r++) {
    const row = rows
      .flat()
      .filter(
        (f) => f.y - f.size * 0.3 > ys[r] && f.y - f.size * 0.3 < ys[r + 1],
      );
    for (let c = 0; c + 1 < xs.length;) {
      let span = 1;
      // Text that crosses a gutter spans the columns it touches.
      while (
        c + span + 1 < xs.length &&
        row.some((f) => f.x0 < xs[c + span] - 1 && f.x1 > xs[c + span] + 1)
      )
        span++;
      cells.push({
        row: r,
        col: c,
        rows: 1,
        cols: span,
        words: words.filter((w) =>
          inBox(
            w,
            c ? xs[c] : x0 - 3,
            ys[r],
            c + span + 1 < xs.length ? xs[c + span] : x1 + 3,
            ys[r + 1],
          ),
        ),
        top: edges(ys[r]),
        bottom: edges(ys[r + 1]),
      });
      c += span;
    }
  }
  return {
    xs,
    ys,
    cells,
    paths: lines.flatMap((l) => (l.rule ? [l.rule.path] : [])),
  };
}
/** Three or more columns of short, aligned text without any lines. */
export function alignedTable(
  rows: Frag[][],
  x0: number,
  x1: number,
): Grid | undefined {
  if (rows.length < 3) return;
  const size = rows[0][0].size;
  const gaps = gutters(rows, x0, x1, Math.max(6, size * 0.7));
  if (gaps.length < 2) return;
  const xs = [x0 - 0.5, ...gaps.map((g) => (g.from + g.to) / 2), x1 + 0.5];
  const filled = xs
    .slice(1)
    .map(
      (to, i) =>
        rows.filter((r) => r.some((f) => f.x0 < to && f.x1 > xs[i])).length,
    );
  if (filled.some((n) => n < rows.length * 0.5)) return;
  const ys = [rows[0][0].y - size * 0.95];
  for (let i = 0; i + 1 < rows.length; i++)
    ys.push(
      (Math.max(...rows[i].map((f) => f.bottom)) +
        Math.min(...rows[i + 1].map((f) => f.top))) /
        2,
    );
  ys.push(rows.at(-1)![0].y + size * 0.35);
  const words = rows.flat().flatMap((f) => f.words);
  const cells = ys.slice(1).flatMap((bottom, r) =>
    xs.slice(1).map((right, c): Cell => ({
      row: r,
      col: c,
      rows: 1,
      cols: 1,
      words: words.filter((w) => inBox(w, xs[c], ys[r], right, bottom)),
    })),
  );
  if (cells.reduce((n, c) => n + c.words.length, 0) !== words.length) return;
  return { xs, ys, cells, paths: [] };
}
