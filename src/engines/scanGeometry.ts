import type { Box } from "./pdfAnalysis";
// Coordinates are points from the top left of the displayed CropBox.
// Use both actual canvas dimensions because PDF.js rounds each independently.
export function pointBox(
  b: Box,
  pixels: { width: number; height: number },
  page: { width: number; height: number },
): Box {
  const sx = page.width / pixels.width,
    sy = page.height / pixels.height;
  return {
    x: b.x * sx,
    y: b.y * sy,
    width: b.width * sx,
    height: b.height * sy,
  };
}
export type Rule = { at: number; start: number; end: number };
export type Grid = {
  x: number[];
  y: number[];
  cells: (Box & { row: number; col: number; rows: number; cols: number })[];
};
export const contains = (b: Box, x: number, y: number) =>
  x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
export function estimateTilt(data: Uint8ClampedArray, w: number, h: number) {
  const points: number[] = [];
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 900000)));
  for (let y = step; y < h - step; y += step)
    for (let x = step; x < w - step; x += step)
      if (data[(y * w + x) * 4 + 1] < 147) points.push(x, y);
  if (points.length < 500) return 0;
  const stride = 2 * Math.max(1, Math.ceil(points.length / 180000));
  let best = 0,
    score = 0,
    flat = 0;
  const bins = new Uint32Array(h + w + 4);
  function test(angle: number) {
    const slope = Math.tan((angle * Math.PI) / 180);
    bins.fill(0);
    for (let i = 0; i < points.length; i += stride)
      bins[Math.round(points[i + 1] + (w / 2 - points[i]) * slope + w / 2)]++;
    let energy = 0;
    for (let i = 1; i < bins.length - 1; i++)
      energy += bins[i] * (bins[i] + bins[i - 1] + bins[i + 1]);
    if (!angle) flat = energy;
    if (energy > score) {
      best = angle;
      score = energy;
    }
  }
  for (let i = -25; i <= 25; i++) test(i / 5);
  const coarse = best;
  for (let j = -10; j <= 10; j++) test(coarse + j * 0.02);
  return score > flat * 1.015 ? best : 0;
}
// Bridge small gaps in thin, antialiased rules. Reject sparse runs of printed glyphs.
export function detectRules(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  page: { width: number; height: number },
  vertical = false,
) {
  const across = vertical ? h : w,
    depth = vertical ? w : h;
  const sx = (vertical ? page.height : page.width) / across,
    sy = (vertical ? page.width : page.height) / depth;
  const min = (vertical ? 20 : 42) / sx,
    skip = Math.ceil((vertical ? 4 : 3) / sx);
  // A line stands out from both sides, or is the edge of a filled area. The inside of a dark
  // table row is neither, but light borders can cross it.
  const step = vertical ? 4 : w * 4;
  const reach = Math.max(3, Math.round(3 / sy));
  const isLine = (i: number, pos: number) => {
    const at = (k: number) =>
      data[pos + Math.max(-i, Math.min(depth - 1 - i, k)) * step];
    const dark = Math.min(at(-1), at(0), at(1));
    const a = at(-reach),
      b = at(reach);
    if (dark < 221 && a > dark + 26 && b > dark + 26) return true;
    if (dark < 221 && Math.abs(at(-2) - at(2)) > 45) return true;
    const light = Math.max(at(-1), at(0), at(1));
    return a < 170 && b < 170 && light > Math.max(a, b) + 24;
  };
  const found: Rule[] = [];
  for (let i = 1; i < depth - 1; i++) {
    let start = -1,
      last = 0,
      count = 0;
    for (let j = 0; j <= across; j++) {
      const pos = (vertical ? j * w + i : i * w + j) * 4 + 1;
      if (j < across && isLine(i, pos)) {
        if (start < 0) start = j;
        last = j;
        count++;
      } else if (start >= 0 && (j - last > skip || j === across)) {
        if (last - start >= min && count > 0.91 * (last - start)) {
          const rule = { at: i * sy, start: start * sx, end: last * sx };
          const same = found
            .slice(-16)
            .find(
              (r) =>
                Math.abs(r.at - rule.at) < 2 &&
                r.start <= rule.end + 3 &&
                r.end >= rule.start - 3,
            );
          if (same) {
            same.start = Math.min(same.start, rule.start);
            same.end = Math.max(same.end, rule.end);
            same.at = (same.at + rule.at) / 2;
          } else found.push(rule);
        }
        start = -1;
        count = 0;
      }
    }
  }
  return found.slice(0, 500);
}
const spans = (r: Rule, v: number, t = 3) => r.start - t <= v && v <= r.end + t;
function positions(values: number[]) {
  const result: number[] = [];
  for (const v of values.sort((a, b) => a - b)) {
    if (!result.length || v - result.at(-1)! > 4) result.push(v);
    else result[result.length - 1] = (result.at(-1)! + v) / 2;
  }
  return result;
}
// A faint segment can drop out of an otherwise clear row boundary. Check
// only the missing segment, so blank areas in genuinely merged cells stay open.
export function faintRule(
  data: Uint8ClampedArray,
  w: number,
  sx: number,
  sy: number,
  { at, start, end }: Rule,
) {
  const row = Math.round(at * sy);
  const radius = Math.ceil(sy * 1.25);
  const left = Math.ceil((start + 2) * sx);
  const right = Math.floor((end - 2) * sx);
  if (right - left < 12) return false;
  // Measure one row at a time. Combining ink across the whole band can
  // mistake a line of text in a merged cell for a horizontal border.
  for (let y = row - radius; y <= row + radius; y++) {
    let covered = 0;
    for (let x = left; x < right; x++)
      if (data[4 * (y * w + x) + 1] < 238) covered++;
    if (covered > (right - left) * 0.6) return true;
  }
  return false;
}
export function detectGrids(
  horizontal: Rule[],
  vertical: Rule[],
  hasFaintRule?: (rule: Rule) => boolean,
): Grid[] {
  const grids: Grid[] = [];
  // PDF paths can be painted in any order, including bottom to top.
  const full = horizontal
    .filter((r) => r.end - r.start > 90)
    .sort((a, b) => a.at - b.at);
  for (const top of full) {
    if (
      grids.some(
        (g) =>
          top.at < g.y.at(-1)! + 3 &&
          top.at >= g.y[0] - 3 &&
          spans(top, g.x[0]),
      )
    )
      continue;
    const candidates = full.filter(
      (r) =>
        r.at > top.at + 9 &&
        Math.abs(r.start - top.start) < 6 &&
        Math.abs(r.end - top.end) < 6,
    );
    const sides = vertical.filter(
      (v) => spans(top, v.at, 5) && spans(v, top.at, 5),
    );
    const bottom = candidates
      .filter((r) => sides.filter((v) => spans(v, r.at, 5)).length >= 2)
      .at(-1);
    if (!bottom) continue;
    const vs = vertical.filter(
      (v) =>
        (spans(v, top.at, 4) ||
          spans(v, bottom.at, 4) ||
          full.filter((h) => spans(v, h.at) && spans(h, v.at)).length >= 2) &&
        spans(top, v.at, 5) &&
        v.end > top.at + 4 &&
        v.start < bottom.at - 4,
    );
    const hs = horizontal.filter(
      (r) =>
        r.end - r.start > (top.end - top.start) * 0.27 &&
        r.at >= top.at - 3 &&
        r.at <= bottom.at + 3 &&
        r.end > top.start + 3 &&
        r.start < top.end - 3,
    );
    const x = positions([top.start, top.end, ...vs.map((v) => v.at)]),
      y = positions(hs.map((r) => r.at));
    if (x.length < 3 || x.length > 25 || y.length < 2 || y.length > 100)
      continue;
    const cells: Grid["cells"] = [];
    const taken = new Set<string>();
    for (let i = 0; i < y.length - 1; i++)
      for (let j = 0; j < x.length - 1; j++) {
        if (taken.has(i + ":" + j)) continue;
        let c = j + 1,
          r = i + 1;
        while (
          c < x.length - 1 &&
          !vs.some(
            (v) =>
              Math.abs(v.at - x[c]) < 3 && spans(v, (y[i] + y[i + 1]) / 2, 1),
          )
        )
          c++;
        while (
          r < y.length - 1 &&
          !hs.some(
            (h) => Math.abs(h.at - y[r]) < 3 && spans(h, (x[j] + x[c]) / 2, 2),
          ) &&
          !hasFaintRule?.({ at: y[r], start: x[j], end: x[c] })
        )
          r++;
        for (let a = i; a < r; a++)
          for (let b = j; b < c; b++) taken.add(a + ":" + b);
        cells.push({
          row: i,
          col: j,
          rows: r - i,
          cols: c - j,
          x: x[j],
          y: y[i],
          width: x[c] - x[j],
          height: y[r] - y[i],
        });
      }
    grids.push({ x, y, cells });
  }
  return grids;
}
