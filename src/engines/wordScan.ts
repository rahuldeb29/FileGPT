import type { Box, Run } from "./pdfAnalysis";
import {
  detectGrids,
  detectRules,
  estimateTilt,
  faintRule,
  pointBox,
  type Grid,
  type Rule,
} from "./scanGeometry";
import type { Page } from "tesseract.js";
export type Picture = Box & {
  bytes: Uint8Array;
  z?: number;
  rotation?: number;
  format?: "png" | "jpg";
  background?: boolean;
};
export interface Scan {
  runs: Run[];
  grids: Grid[];
  pictures: Picture[];
  rules: Rule[];
  angle: number;
  dpi: number;
}
export type ScanInput = { width: number; height: number; regions: Box[] };
export type ScanReader = (
  canvas: HTMLCanvasElement,
  cell: boolean,
  digits?: boolean,
) => Promise<Page>;
export type Factory = (width: number, height: number) => HTMLCanvasElement;

// The spelling in the same token can disambiguate a misread glyph. Never
// replace an actual digit, a standalone letter, or a conflicting spelling.
const spelledDigits = new Map([
  ["o(zero)", "0"],
  ["i(one)", "1"],
  ["l(one)", "1"],
  ["s(five)", "5"],
  ["b(eight)", "8"],
]);
export function cellText(
  text: string,
  confidence: number,
  box: Box,
  cell: Box,
) {
  // A thin fragment of a vertical rule can survive the crop. A pipe inside
  // the cell or a wider glyph (including a Roman numeral) is still content.
  if (
    text === "|" &&
    box.width < 1 &&
    box.height > box.width * 5 &&
    (box.x - cell.x < 2 || cell.x + cell.width - box.x - box.width < 2)
  )
    return "";
  if (
    confidence === 0 &&
    box.width < 1 &&
    box.height < 1 &&
    /^[()]$/.test(text)
  )
    return "";
  const digit = spelledDigits.get(text.toLowerCase());
  return digit && confidence < 85 ? digit + text.slice(1) : text;
}

export function crop(
  c: HTMLCanvasElement,
  box: Box,
  page: ScanInput,
  create: Factory,
  inset = 0,
  pad = 0,
) {
  const sx = c.width / page.width,
    sy = c.height / page.height;
  const x = Math.round(box.x * sx) + inset,
    y = Math.round(box.y * sy) + inset;
  const w = Math.max(1, Math.round(box.width * sx) - 2 * inset),
    h = Math.max(1, Math.round(box.height * sy) - 2 * inset);
  const tile = create(w + pad * 2, h + pad * 2),
    ctx = tile.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, tile.width, tile.height);
  ctx.drawImage(c, x, y, w, h, pad, pad, w, h);
  return tile;
}
export async function recognizeLayout(
  canvas: HTMLCanvasElement,
  page: ScanInput,
  create: Factory,
  read: ScanReader,
  jpeg: (c: HTMLCanvasElement) => Promise<Uint8Array>,
  signal: AbortSignal,
): Promise<Scan> {
  const { width: w, height: h } = canvas,
    sx = w / page.width,
    sy = h / page.height;
  const src = canvas.getContext("2d", { willReadFrequently: true })!;
  const angle = page.regions.length
    ? 0
    : estimateTilt(src.getImageData(0, 0, w, h).data, w, h);
  const sheet = create(w, h),
    ctx = sheet.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate((-angle * Math.PI) / 180);
  ctx.drawImage(canvas, -w / 2, -h / 2);
  ctx.restore();
  if (page.regions.length) {
    const mask = create(w, h),
      m = mask.getContext("2d")!;
    m.fillStyle = "white";
    m.fillRect(0, 0, w, h);
    for (const r of page.regions)
      m.drawImage(
        canvas,
        r.x * sx,
        r.y * sy,
        r.width * sx,
        r.height * sy,
        r.x * sx,
        r.y * sy,
        r.width * sx,
        r.height * sy,
      );
    ctx.drawImage(mask, 0, 0);
    mask.width = 1;
  }
  const frame = ctx.getImageData(0, 0, w, h),
    data = frame.data;
  const rules = detectRules(data, w, h, page),
    vertical = detectRules(data, w, h, page, true);
  const grids = detectGrids(rules, vertical, (line) =>
    faintRule(data, w, sx, sy, line),
  );
  // The broad grid detector bridges gaps and can also see tightly printed
  // letters as a rule. Underlines need continuous ink along a single row.
  const underlines = rules.filter((r) => {
    const start = Math.ceil(r.start * sx),
      end = Math.floor(r.end * sx);
    for (
      let y = Math.round(r.at * sy) - 3;
      y <= Math.round(r.at * sy) + 2;
      y++
    ) {
      let ink = 0;
      for (let x = start; x < end; x++)
        if (data[4 * (y * w + x) + 1] < 221) ink++;
      if (ink >= (end - start) * 0.83) return true;
    }
    return false;
  });
  if (grids.reduce((s, g) => s + g.cells.length, 0) > 180)
    throw Error(
      "Too many detected cells on this page. Select a smaller range or use Visual Copy.",
    );
  const runs: Run[] = [],
    pictures: Picture[] = [];
  const grayscale: number[] = [];
  let lineId = 0;
  function collect(result: Page, ox = 0, oy = 0, cell?: Box) {
    for (const block of result.blocks ?? [])
      for (const para of block.paragraphs)
        for (const line of para.lines) {
          lineId++;
          for (const word of line.words) {
            const { x0, y0, x1, y1 } = word.bbox;
            if (!word.text.trim() || x1 <= x0 || y1 <= y0) continue;
            const b = pointBox(
              { x: x0 + ox, y: y0 + oy, width: x1 - x0, height: y1 - y0 },
              canvas,
              page,
            );
            if (b.x < 0 || b.y < 0 || b.height > page.height * 0.13) continue;
            const text = cell
              ? cellText(word.text.trim(), word.confidence, b, cell)
              : word.text.trim();
            if (!text) continue;
            // Descenders extend below the baseline. Use Tesseract's fitted
            // line instead of letting each word's ink bottom set its own y.
            const base = line.baseline;
            const fitted =
              base &&
              (base.y0 +
                ((base.y1 - base.y0) * ((x0 + x1) / 2 - base.x0)) /
                  Math.max(1, base.x1 - base.x0) +
                oy) /
                sy;
            const baseline =
              fitted && Math.abs(fitted - b.y - b.height) < b.height * 0.48
                ? fitted
                : b.y + b.height;
            const underline =
              !cell &&
              underlines.some(
                (r) =>
                  r.start <= b.x + 2 &&
                  r.end >= b.x + b.width - 2 &&
                  r.at >= baseline - 1 &&
                  r.at <= baseline + 3,
              );
            let ink = 0,
              red = 0,
              green = 0,
              blue = 0;
            for (
              let y = Math.floor(b.y * sy);
              y < (b.y + b.height) * sy;
              y += 2
            )
              for (
                let x = Math.floor(b.x * sx);
                x < (b.x + b.width) * sx;
                x += 2
              ) {
                const index = 4 * (y * w + x);
                if (data[index + 1] < 125) {
                  ink++;
                  red += data[index];
                  green += data[index + 1];
                  blue += data[index + 2];
                }
              }
            const channels = [red, green, blue].map((n) =>
              Math.round(n / Math.max(ink, 1)),
            );
            const color =
              Math.max(...channels) - Math.min(...channels) > 30
                ? "#" +
                  channels.map((n) => n.toString(16).padStart(2, "0")).join("")
                : "#000000";
            const density = (ink * 4) / ((x1 - x0) * (y1 - y0));
            if (color === "#000000" && ink >= 16) grayscale.push(channels[1]);
            runs.push({
              text,
              x: b.x,
              y: baseline,
              width: b.width,
              inkHeight: b.height,
              size: b.height * 1.36,
              family: "Times New Roman",
              bold: density > 0.305,
              density,
              rotation: 0,
              z: runs.length,
              underline,
              color,
              lineId,
              confidence: word.confidence,
            });
          }
        }
  }
  async function picture(box: Box) {
    const tile = crop(sheet, box, page, create);
    pictures.push({ ...box, bytes: await jpeg(tile) });
    tile.width = 1;
  }
  // A compact, nearly square graphic in a header cell is kept outside OCR.
  for (const g of grids) {
    let serialColumn = false;
    for (const b of g.cells) {
      signal.throwIfAborted();
      const inset = Math.max(2, Math.round(sx * 1.25)),
        pad = 14;
      const tile = crop(sheet, b, page, create, inset, pad);
      const pixels = tile
        .getContext("2d")!
        .getImageData(0, 0, tile.width, tile.height).data;
      let peak = 0,
        dense = 0;
      let left = tile.width,
        right = 0,
        top = tile.height,
        bottom = 0;
      for (let y = pad; y < tile.height - pad; y++) {
        let n = 0;
        for (let x = pad; x < tile.width - pad; x++)
          if (pixels[4 * (y * tile.width + x) + 1] < 175) {
            n++;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
          }
        if (n > 3) dense++;
        peak = Math.max(peak, n);
      }
      if (
        g.y.length === 2 &&
        b.width < 2 * b.height &&
        b.height > 26 &&
        dense > 0.52 * b.height * sy
      ) {
        await picture({
          x: b.x + 2,
          y: b.y + 2,
          width: b.width - 4,
          height: b.height - 4,
        });
      } else if (peak >= 2) {
        let result = await read(tile, true);
        let ox = Math.round(b.x * sx) + inset - pad;
        let oy = Math.round(b.y * sy) + inset - pad;
        if (!b.row && !b.col)
          serialColumn = /^(?:s[il]{0,2}\.?\s*no\.?|serial\s+no\.?|#)$/i.test(
            result.text.trim(),
          );
        // A lone digit surrounded by white space often reads as punctuation.
        // Retry the ink bounds, without inferring a number from the row index.
        if (
          serialColumn &&
          b.row &&
          !b.col &&
          b.cols === 1 &&
          !/^\d+\.?$/.test(result.text.trim()) &&
          bottom > top &&
          right - left < (bottom - top) * 2
        ) {
          const w = right - left + 1,
            h = bottom - top + 1;
          const tight = create(w + 24, h + 24);
          const pen = tight.getContext("2d")!;
          pen.fillStyle = "white";
          pen.fillRect(0, 0, tight.width, tight.height);
          pen.drawImage(tile, left, top, w, h, 12, 12, w, h);
          const retry = await read(tight, true, true);
          tight.width = 1;
          if (retry.confidence >= 55 && /^\d+$/.test(retry.text.trim())) {
            result = retry;
            ox += left - 12;
            oy += top - 12;
          } else if (!result.text.trim() || result.confidence < 50) {
            await picture({
              x: b.x + 1,
              y: b.y + 1,
              width: b.width - 2,
              height: b.height - 2,
            });
            tile.width = 1;
            continue;
          }
        }
        collect(result, ox, oy, b);
      }
      tile.width = 1;
    }
    ctx.fillRect(
      g.x[0] * sx - 5,
      g.y[0] * sy - 5,
      (g.x.at(-1)! - g.x[0]) * sx + 10,
      (g.y.at(-1)! - g.y[0]) * sy + 10,
    );
  }
  // Separate isolated handwritten marks below body copy from printed text.
  const bands: number[][] = [];
  for (let y = Math.round(h * 0.53); y < h - 4; y++) {
    let left = w,
      right = 0,
      n = 0;
    for (let x = Math.round(w * 0.08); x < w * 0.96; x++)
      if (data[(y * w + x) * 4 + 1] < 125) {
        left = Math.min(left, x);
        right = x;
        n++;
      }
    if (n < 4) continue;
    let last = bands.at(-1);
    if (!last || last[1] < y - 3) {
      last = [y, y, left, right];
      bands.push(last);
    }
    last[1] = y;
    last[2] = Math.min(left, last[2]);
    last[3] = Math.max(right, last[3]);
  }
  for (const [y, end, l, r] of bands) {
    if (
      l < w * 0.42 ||
      r - l < w * 0.06 ||
      r - l > w * 0.36 ||
      end - y < 15 * sy ||
      end - y > 50 * sy ||
      grids.some((g) => end >= g.y[0] * sy && y <= g.y.at(-1)! * sy)
    )
      continue;
    let right = l,
      empty = 0;
    for (let x = l; x <= r; x++) {
      let dark = false;
      for (let v = y + 3; v <= end; v++)
        if (data[(v * w + x) * 4 + 1] < 125) {
          dark = true;
          break;
        }
      if (dark) {
        empty = 0;
        right = x;
      } else if (++empty > sx * 16 && right - l > sx * 26) break;
    }
    const box = pointBox(
      { x: l - 3, y: y - 3, width: right - l + 7, height: end - y + 7 },
      canvas,
      page,
    );
    await picture(box);
    ctx.fillRect(l - 4, y - 4, right - l + 9, end - y + 9);
  }
  // Remove light paper noise without destroying thin characters.
  const cleaned = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < cleaned.data.length; i += 4) {
    const v = (cleaned.data[i + 1] - 60) * 1.42;
    cleaned.data[i] = cleaned.data[i + 1] = cleaned.data[i + 2] = v;
  }
  ctx.putImageData(cleaned, 0, 0);
  signal.throwIfAborted();
  const tableWords = runs.length;
  collect(await read(sheet, false));

  // Crop from the original deskewed pixels, before masking and thresholding.
  // Cell OCR has already read the table regions that were blanked for this pass.
  ctx.putImageData(frame, 0, 0);
  const body = runs.slice(tableWords);
  const rejected = new Set<Run>();
  for (const r of body) {
    if (
      rejected.has(r) ||
      r.x < page.width * 0.66 ||
      r.size < 15 ||
      (r.confidence ?? 100) > 35 ||
      !(r.y < page.height * 0.08 || r.y > page.height * 0.52)
    )
      continue;
    const nearby = body.filter(
      (o) =>
        !rejected.has(o) &&
        o.x > page.width * 0.65 &&
        o.x <= r.x + r.width + 42 &&
        o.x + o.width >= r.x - 42 &&
        Math.abs(o.y - r.y) < 14,
    );
    if (nearby.length > 8 || nearby.some((o) => o.confidence! >= 90)) continue;
    const l = Math.min(...nearby.map((o) => o.x)),
      top = Math.max(0, Math.min(...nearby.map((o) => o.y - o.inkHeight!)) - 2);
    const width = Math.max(...nearby.map((o) => o.x + o.width)) - l + 4,
      height = Math.max(...nearby.map((o) => o.y)) - top + 2;
    if (height < 13 || width < 8 || width > page.width * 0.3) continue;
    await picture({ x: l - 2, y: top, width, height });
    nearby.forEach((o) => rejected.add(o));
  }
  sheet.width = 1;
  // Normalize neutral text by page, never by OCR confidence. Sampling
  // includes antialiased edges, so favor the darker quarter of the ink.
  if (grayscale.length >= 12) {
    grayscale.sort((a, b) => a - b);
    const gray = Math.min(
      85,
      Math.max(0, grayscale[Math.floor(grayscale.length / 4)] - 12),
    );
    const shade = "#" + gray.toString(16).padStart(2, "0").repeat(3);
    for (const r of runs) if (r.color === "#000000") r.color = shade;
  }
  return {
    runs: runs.filter((r) => !rejected.has(r)),
    angle,
    grids,
    pictures,
    rules,
    dpi: Math.round(sx * 72),
  };
}
