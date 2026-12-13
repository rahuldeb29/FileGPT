import type { Box, Run } from "./pdfAnalysis";
import { contains, type Grid } from "./scanGeometry";
import type { Picture } from "./wordScan";
import { advance, scanTypeface } from "./wordMetrics";
export const twips = (points: number) => Math.round(points * 20);
export const median = (a: number[]) =>
  a.sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;
const end = (r: Box) => r.x + r.width;
const bottom = (r: Box) => r.y + r.height;
function bounds(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((r) => r.x)),
    y = Math.min(...boxes.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map(end)) - x,
    height: Math.max(...boxes.map(bottom)) - y,
  };
}
export type Line = Box & {
  runs: Run[];
  source?: Run[];
  baseline: number;
  size: number;
};
type Base = Box & {
  page: number;
  confidence: number;
  z?: number;
  rotation?: number;
};
export type Paragraph = Base & {
  kind: "paragraph" | "heading" | "list" | "header" | "footer";
  align: "left" | "right" | "center" | "both";
  lines: Line[];
  pitch: number;
  size: number;
};
export type Cell = Grid["cells"][number] & {
  paragraphs: Paragraph[];
  picture?: Picture;
};
export type Table = Base & {
  kind: "table";
  grid: Grid;
  cells: Cell[];
  border: boolean;
};
export type Block =
  Paragraph | Table | (Base & { kind: "picture"; picture: Picture });
export type LayoutPage = {
  page: number;
  width: number;
  height: number;
  blocks: Block[];
  margin: number;
  angle: number;
  rotation?: number;
  right?: number;
  bottom?: number;
  correction?: number;
  fitReserve?: number;
  rules?: (Box & { color?: string; z?: number })[];
};
export type LayoutDocument = { pages: LayoutPage[] };
const confidence = (runs: Run[]) =>
  runs.length
    ? runs.reduce((s, r) => s + (r.confidence ?? 100), 0) / runs.length
    : 100;
const marker = /^\s*(?:[\u2022\u25cf\u25aa-]\s*|\d+[.)]\s+|[a-z]\)\s*)/i;
export function linesOf(words: Run[]): Line[] {
  const rows: Run[][] = [];
  for (const r of [...words].sort((a, b) => a.y - b.y)) {
    const last = rows.at(-1),
      p = last?.[0];
    if (
      p &&
      last &&
      ((r.lineId !== undefined &&
        r.lineId === p.lineId &&
        r.y - p.y < Math.max(6, p.size * 0.7)) ||
        Math.abs(p.y - r.y) < Math.max(2, Math.min(p.size, r.size) * 0.38))
    )
      last.push(r);
    else rows.push([r]);
  }
  return rows.map((row) => {
    const runs = row.sort((a, b) => a.x - b.x),
      baseline = median(row.map((r) => r.y)),
      size = median(row.map((r) => r.size));
    const x = runs[0].x;
    return {
      x,
      y: baseline - size * 0.84,
      width: Math.max(...runs.map((r) => r.x + r.width)) - x,
      height: size,
      baseline,
      runs,
      size,
    };
  });
}
function paragraphs(
  page: number,
  lines: Line[],
  region: Box,
  normal: number,
  cell = false,
): Paragraph[] {
  const groups: Line[][] = [];
  for (const line of lines) {
    const group = groups.at(-1),
      last = group?.at(-1),
      first = line.runs[0];
    const d = last ? line.baseline - last.baseline : 0;
    const short = last && end(last) < end(region) - region.width * 0.22;
    if (
      last &&
      group &&
      d < Math.max(2.15 * normal, 1.88 * last.size) &&
      d > last.size * 0.55 &&
      !short &&
      line.x - last.x < 10 &&
      Math.abs(line.x - last.x) < normal * 4 &&
      Math.abs(line.size - last.size) < normal * 0.46 &&
      !marker.test(first.text) &&
      !last.runs.some((r) => r.divider) &&
      !(last.runs.every((r) => r.underline) && !first.underline) &&
      !cell
    )
      group.push(line);
    else groups.push([line]);
  }
  return groups.map((group) => {
    const runs = group.flatMap((l) => l.runs),
      first = group[0],
      b = bounds(group);
    const scan = runs.every((r) => r.confidence !== undefined);
    const measured = median(group.map((l) => l.size));
    // An underline, stamp or speck can inflate a short OCR line's ink box.
    // Require corroborating glyph advances before calling it a large title.
    const widthEstimate =
      scan && group.length === 1 && measured > normal * 1.22
        ? median(
            runs
              .filter((r) => r.text.length >= 3)
              .map((r) => r.width / advance(r, 1)),
          )
        : 0;
    const raw =
      widthEstimate > 0 && widthEstimate < normal * 1.17 ? normal : measured;
    const fit = scan ? scanTypeface(runs) : undefined;
    const size = scan
      ? Math.round(
          Math.max(
            7,
            Math.min(
              36,
              fit && fit.size > normal * 0.75 && fit.size < normal * 1.35
                ? fit.size
                : raw > normal * 1.28
                  ? Math.min(raw, normal * 1.55)
                  : normal,
            ),
          ) * 2,
        ) / 2
      : raw;
    const pitch =
      group.length > 1
        ? (group.at(-1)!.baseline - first.baseline) / (group.length - 1)
        : size * 1.12;
    // A left-aligned paragraph with a short last line often has a
    // centered bounding box. Inspect each line's center independently.
    const centered = group.every(
      (l) =>
        Math.abs(l.x + end(l) - region.x - end(region)) <
        Math.max(12, region.width * 0.07),
    );
    const heading =
      group.length === 1 &&
      (raw > normal * 1.22 ||
        (runs.every((r) => r.bold) && b.width < region.width * 0.9));
    const family =
      runs.filter((r) => /sans|helvetica|arial/i.test(r.family)).length >
      runs.length * 0.55
        ? "Arial"
        : "Times New Roman";
    const normalized = group.map((line) => {
      const parts: Run[] = [];
      const boldLine =
        line.runs.filter((r) => r.bold).length >= line.runs.length * 0.35;
      for (const word of line.runs) {
        const prev = parts.at(-1);
        const run =
          word.confidence === undefined
            ? word
            : {
                ...word,
                family,
                size,
                bold: heading || (word.bold && boldLine),
              };
        if (
          prev &&
          scan &&
          prev.bold === run.bold &&
          prev.underline === run.underline &&
          prev.italic === run.italic &&
          prev.color === run.color &&
          run.x - prev.x - prev.width < Math.max(12, size * 1.25)
        ) {
          const join =
            /^[,.;:!?%)\]}]/.test(run.text) || /[(\[{]$/.test(prev.text);
          prev.text += (join ? "" : " ") + run.text;
          prev.width = run.x + run.width - prev.x;
        } else parts.push({ ...run });
      }
      return { ...line, source: line.runs, runs: parts };
    });
    return {
      ...b,
      page,
      z: runs[0].z,
      rotation: runs[0].rotation ?? 0,
      confidence: confidence(runs),
      kind: marker.test(first.runs[0].text)
        ? "list"
        : heading
          ? "heading"
          : "paragraph",
      align:
        group.length > 1 &&
        group
          .slice(0, -1)
          .every((l) => end(l) > end(region) - region.width * 0.08)
          ? "both"
          : centered && b.width < region.width * 0.9
            ? "center"
            : b.x > region.x + region.width * 0.54
              ? "right"
              : "left",
      size,
      pitch,
      lines: normalized,
    };
  });
}
function inferred(lines: Line[], width: number): Grid[] {
  const groups: Grid[] = [];
  function split(l: Line) {
    const parts: Run[][] = [];
    l.runs.forEach((r, i) => {
      const prev = l.runs[i - 1];
      if (!prev || r.x - prev.x - prev.width > Math.max(22, r.size * 2.6))
        parts.push([]);
      parts.at(-1)!.push(r);
    });
    return parts;
  }
  for (let i = 0; i < lines.length; i++) {
    const start = i,
      parts = split(lines[i]);
    if (parts.length < 2 || parts.length > 10) continue;
    while (
      lines[i + 1] &&
      lines[i + 1].baseline - lines[i].baseline < lines[i].size * 2.5
    ) {
      const next = split(lines[i + 1]);
      if (
        next.length !== parts.length ||
        next.some((p, j) => Math.abs(p[0].x - parts[j][0].x) > 9)
      )
        break;
      i++;
    }
    if (i === start) continue;
    const rows = lines.slice(start, i + 1);
    const columns =
      rows.length >= 3 &&
      parts.length === 2 &&
      !rows.some((r) => /^\d/.test(split(r)[1][0].text));
    const x = parts
      .map((p) => Math.max(0, p[0].x - 3))
      .concat(Math.min(width, Math.max(...rows.map(end)) + 6));
    const y = (columns ? [rows[0]] : rows)
      .map((l) => l.y - 1)
      .concat(bottom(rows.at(-1)!) + 2);
    groups.push({
      x,
      y,
      cells: y.slice(1).flatMap((v, row) =>
        x.slice(1).map((u, col) => ({
          x: x[col],
          y: y[row],
          width: u - x[col],
          height: v - y[row],
          row,
          col,
          rows: 1,
          cols: 1,
        })),
      ),
    });
  }
  return groups;
}
export function reconstruct(
  page: number,
  width: number,
  height: number,
  words: Run[],
  grids: Grid[] = [],
  pictures: Picture[] = [],
  angle = 0,
): LayoutPage {
  const blocks: Block[] = [];
  const face = scanTypeface(words);
  const valid = words
    .filter(
      (r) => r.x < width && r.y > 0 && r.y <= height + 2 && r.x + r.width > 0,
    )
    .map((r) =>
      !face || r.confidence === undefined ? r : { ...r, family: face.family },
    );
  const observed =
    median(
      valid
        .filter((r) => r.size >= 6 && r.size <= 30 && r.text.length > 2)
        .map((r) => r.size),
    ) ||
    median(valid.map((r) => r.size)) ||
    11;
  const normal =
    face && Math.abs(face.size / observed - 1) < 0.32 ? face.size : observed;
  const used = new Set<Run>(),
    media = new Set<Picture>();
  function table(grid: Grid, border: boolean) {
    const { x, y } = grid;
    const cells = grid.cells.map((cell) => {
      const members = valid.filter(
        (r) =>
          !used.has(r) &&
          contains(
            cell,
            r.x + r.width / 2,
            r.y - (r.inkHeight ?? r.size) * 0.4,
          ),
      );
      members.forEach((r) => used.add(r));
      const picture = pictures.find((p) =>
        contains(cell, p.x + p.width / 2, p.y + p.height / 2),
      );
      if (picture) media.add(picture);
      const lines = linesOf(members);
      const paragraphsInCell = paragraphs(page, lines, cell, normal, border);
      return { ...cell, paragraphs: paragraphsInCell, picture };
    });
    blocks.push({
      page,
      kind: "table",
      grid,
      cells,
      confidence:
        median(cells.flatMap((c) => c.paragraphs.map((p) => p.confidence))) ||
        100,
      border,
      x: x[0],
      y: y[0],
      width: x.at(-1)! - x[0],
      height: y.at(-1)! - y[0],
    });
  }
  grids.forEach((g) => table(g, true));
  const remaining = () => linesOf(valid.filter((r) => !used.has(r)));
  inferred(remaining(), width).forEach((g) => table(g, false));
  for (const picture of pictures)
    if (!media.has(picture))
      blocks.push({
        page,
        kind: "picture",
        picture,
        confidence: 100,
        ...picture,
      });
  const lines = remaining();
  const left = Math.max(0, Math.min(width * 0.2, ...lines.map((l) => l.x)));
  const right = Math.min(width, Math.max(width * 0.8, ...lines.map(end)));
  blocks.push(
    ...paragraphs(
      page,
      lines,
      { x: left, y: 0, width: right - left, height },
      normal,
    ),
  );
  blocks.sort((a, b) => a.y - b.y || a.x - b.x);
  return {
    page,
    width,
    height,
    blocks,
    angle,
    right: Math.max(
      0,
      Math.floor(
        Math.min(width * 0.25, ...blocks.map((b) => width - end(b))) - 4,
      ),
    ),
    bottom: Math.max(
      0,
      Math.floor(
        Math.min(height * 0.15, ...blocks.map((b) => height - bottom(b))) - 9,
      ),
    ),
    margin: Math.max(
      0,
      Math.floor(Math.min(width * 0.25, ...blocks.map((b) => b.x))),
    ),
  };
}
