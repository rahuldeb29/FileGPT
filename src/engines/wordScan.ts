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
  /** Background colours of table cells, by cell position. */
  fills?: (Box & { color: string })[];
  /** Usual colour of the printed lines. */
  lineColor?: string;
  /** The scanned areas hold nothing but clearly read words on plain paper. */
  textOnly?: boolean;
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
/** Stroke thickness, slant and inner gaps of one printed word, in pixels. */
function strokesOf(
  box: { x0: number; x1: number; y0: number; y1: number },
  isInk: (x: number, y: number) => boolean,
) {
  const { x0, x1, y0, y1 } = box;
  const lengths: number[] = [],
    points: number[] = [];
  const used = new Uint8Array(Math.max(0, x1 - x0));
  for (let y = y0; y < y1; y++) {
    let from = -1;
    for (let x = x0; x <= x1; x++) {
      const hit = x < x1 && isInk(x, y);
      if (hit) {
        used[x - x0] = 1;
        if (from < 0) from = x;
      } else if (from >= 0) {
        lengths.push(x - from);
        // The outline is enough to see how the letters lean.
        points.push(from - x0, y1 - y, x - 1 - x0, y1 - y);
        from = -1;
      }
    }
  }
  // Serifs, bars and joins are long, dots and tips are short. The middle shows the stems.
  lengths.sort((a, b) => a - b);
  const middle = lengths.slice(
    Math.floor(lengths.length * 0.2),
    Math.ceil(lengths.length * 0.6),
  );
  const stem = middle.length
    ? middle.reduce((n, v) => n + v, 0) / middle.length
    : undefined;
  // Upright strokes fall into few columns once the lean is taken out.
  let slant = 0,
    best = 0;
  if (points.length > 60)
    for (let lean = -0.1; lean < 0.4; lean += 0.05) {
      const columns = new Uint32Array(x1 - x0 + (y1 - y0) + 2);
      const shift = Math.ceil((y1 - y0) * 0.4);
      for (let i = 0; i < points.length; i += 2)
        columns[
          Math.max(0, Math.round(points[i] - lean * points[i + 1]) + shift)
        ]++;
      let score = 0;
      for (const n of columns) score += n * n;
      if (score > best) {
        best = score;
        slant = lean;
      }
    }
  const gaps: [number, number][] = [];
  for (let x = 0, from = -1; x < used.length; x++)
    if (!used[x]) from = from < 0 ? x : from;
    else {
      if (from > 0 && x - from > (y1 - y0) * 0.1) gaps.push([from, x]);
      from = -1;
    }
  return { stem, slant, gaps };
}
/** Colour of the printed lines, from the darkest pixel across each one. */
function lineColor(
  data: Uint8ClampedArray,
  w: number,
  sx: number,
  sy: number,
  rules: Rule[],
) {
  const found: number[][] = [];
  for (const r of rules.slice(0, 40))
    for (const part of [0.2, 0.5, 0.8]) {
      const x = Math.round((r.start + (r.end - r.start) * part) * sx),
        middle = Math.round(r.at * sy);
      let best = [255, 255, 255];
      for (let y = Math.max(0, middle - 3); y <= middle + 3; y++) {
        const i = 4 * (y * w + x);
        if (data[i + 1] < best[1]) best = [data[i], data[i + 1], data[i + 2]];
      }
      if (best[1] < 221) found.push(best);
    }
  if (!found.length) return;
  const middle = found.sort((a, b) => b[1] - a[1])[
    Math.floor(found.length / 2)
  ];
  return "#" + middle.map((n) => n.toString(16).padStart(2, "0")).join("");
}
/** Logos, stamps, signatures and photos: compact areas of ink that were not read as text. */
function graphics(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  page: ScanInput,
  runs: Run[],
  grids: Grid[],
  rules: Rule[],
  pictures: Box[],
): Box[] {
  const block = 3,
    nx = Math.ceil(page.width / block),
    ny = Math.ceil(page.height / block);
  const sx = w / page.width,
    sy = h / page.height;
  const ink = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      let n = 0,
        all = 0;
      const x1 = Math.min(w, (i + 1) * block * sx),
        y1 = Math.min(h, (j + 1) * block * sy);
      for (let y = Math.floor(j * block * sy); y < y1; y += 2)
        for (let x = Math.floor(i * block * sx); x < x1; x += 2) {
          const k = 4 * (y * w + x);
          all++;
          if (
            data[k + 1] < 170 ||
            Math.max(data[k], data[k + 1], data[k + 2]) -
              Math.min(data[k], data[k + 1], data[k + 2]) >
              60
          )
            n++;
        }
      if (n > all * 0.12) ink[j * nx + i] = 1;
    }
  const clear = (b: Box, by: number) => {
    for (
      let j = Math.max(0, Math.floor((b.y - by) / block));
      j < Math.min(ny, Math.ceil((b.y + b.height + by) / block));
      j++
    )
      for (
        let i = Math.max(0, Math.floor((b.x - by) / block));
        i < Math.min(nx, Math.ceil((b.x + b.width + by) / block));
        i++
      )
        ink[j * nx + i] = 0;
  };
  for (const r of runs)
    if ((r.confidence ?? 100) >= 55)
      clear(
        { x: r.x, y: r.y - r.inkHeight!, width: r.width, height: r.inkHeight! },
        1.5,
      );
  for (const g of grids)
    clear(
      {
        x: g.x[0],
        y: g.y[0],
        width: g.x.at(-1)! - g.x[0],
        height: g.y.at(-1)! - g.y[0],
      },
      3,
    );
  for (const r of rules)
    clear({ x: r.start, y: r.at, width: r.end - r.start, height: 0 }, 2);
  for (const p of pictures) clear(p, 2);
  const out: Box[] = [];
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start]) continue;
    const queue = [start];
    ink[start] = 0;
    let left = nx,
      right = 0,
      top = ny,
      bottom = 0,
      count = 0;
    while (queue.length) {
      const at = queue.pop()!,
        i = at % nx,
        j = (at - i) / nx;
      count++;
      left = Math.min(left, i);
      right = Math.max(right, i);
      top = Math.min(top, j);
      bottom = Math.max(bottom, j);
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const x = i + dx,
            y = j + dy;
          if (x < 0 || y < 0 || x >= nx || y >= ny || !ink[y * nx + x])
            continue;
          ink[y * nx + x] = 0;
          queue.push(y * nx + x);
        }
    }
    const box = {
      x: Math.max(0, left * block - 1),
      y: Math.max(0, top * block - 1),
      width: (right - left + 1) * block + 2,
      height: (bottom - top + 1) * block + 2,
    };
    if (
      count >= 14 &&
      box.width > 17 &&
      box.height > 17 &&
      box.width * box.height < page.width * page.height * 0.7
    )
      out.push(box);
  }
  return out
    .sort((a, b) => b.width * b.height - a.width * a.height)
    .slice(0, 12);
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
  /** Share of a line that is really printed. Serifs in a row look like a line with gaps. */
  function solidity(r: Rule) {
    let hit = 0,
      all = 0;
    const middle = Math.round(r.at * sy);
    for (let x = Math.ceil(r.start * sx); x < r.end * sx; x++) {
      all++;
      for (
        let y = Math.max(0, middle - 2);
        y <= Math.min(h - 1, middle + 2);
        y++
      )
        if (data[4 * (y * w + x) + 1] < 200) {
          hit++;
          break;
        }
    }
    return all ? hit / all : 0;
  }
  // Light text on a dark cell counts as ink too.
  function collect(result: Page, ox = 0, oy = 0, cell?: Box, dark?: number) {
    const isInk = (index: number) =>
      dark === undefined
        ? data[index + 1] < 125
        : data[index + 1] > (dark + 255) / 2;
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
                  r.at >= baseline + 0.4 &&
                  r.at <= baseline + 3 &&
                  solidity(r) > 0.9,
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
                if (isInk(index)) {
                  ink++;
                  red += data[index];
                  green += data[index + 1];
                  blue += data[index + 2];
                }
              }
            const channels = [red, green, blue].map((n) =>
              Math.round(n / Math.max(ink, 1)),
            );
            const shape = strokesOf(
              {
                x0: Math.floor(b.x * sx),
                x1: Math.min(w, Math.ceil((b.x + b.width) * sx)),
                y0: Math.floor(b.y * sy),
                y1: Math.min(h, Math.ceil((b.y + b.height) * sy)),
              },
              (x, y) => isInk(4 * (y * w + x)),
            );
            const color =
              dark !== undefined
                ? channels.every((n) => n > 185)
                  ? "#ffffff"
                  : "#" +
                    channels
                      .map((n) => n.toString(16).padStart(2, "0"))
                      .join("")
                : Math.max(...channels) - Math.min(...channels) > 30
                  ? "#" +
                    channels
                      .map((n) => n.toString(16).padStart(2, "0"))
                      .join("")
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
              stem: shape.stem && shape.stem / sx,
              slant: shape.slant,
              gaps: shape.gaps.map(([a, z]): [number, number] => [
                b.x + a / sx,
                b.x + z / sx,
              ]),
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
  /** Most common colour inside a box, ignoring its edges. */
  function backdrop(b: Box): [number, number, number] {
    const buckets = new Map<number, [number, number, number, number]>();
    const x0 = Math.ceil((b.x + 1.5) * sx),
      x1 = Math.floor((b.x + b.width - 1.5) * sx);
    const y0 = Math.ceil((b.y + 1.5) * sy),
      y1 = Math.floor((b.y + b.height - 1.5) * sy);
    const step = Math.max(
      1,
      Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 4000)),
    );
    for (let y = y0; y < y1; y += step)
      for (let x = x0; x < x1; x += step) {
        const i = 4 * (y * w + x);
        const key =
          ((data[i] >> 4) << 8) |
          ((data[i + 1] >> 4) << 4) |
          (data[i + 2] >> 4);
        const sum = buckets.get(key) ?? [0, 0, 0, 0];
        sum[0] += data[i];
        sum[1] += data[i + 1];
        sum[2] += data[i + 2];
        sum[3]++;
        buckets.set(key, sum);
      }
    const top = [...buckets.values()].sort((a, b) => b[3] - a[3])[0];
    return top
      ? [top[0] / top[3], top[1] / top[3], top[2] / top[3]]
      : [255, 255, 255];
  }
  const hexOf = (rgb: number[]) =>
    "#" +
    rgb
      .map((n) =>
        Math.round(Math.max(0, Math.min(255, n)))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
  const paper = backdrop({
    x: 0,
    y: 0,
    width: page.width,
    height: page.height,
  });
  const fills: NonNullable<Scan["fills"]> = [];
  // A compact, nearly square graphic in a header cell is kept outside OCR.
  for (const g of grids) {
    let serialColumn = false;
    for (const b of g.cells) {
      signal.throwIfAborted();
      const inset = Math.max(2, Math.round(sx * 1.25)),
        pad = 14;
      const back = backdrop(b);
      if (back.some((n, i) => Math.abs(n - paper[i]) > 9))
        fills.push({ ...b, color: hexOf(back) });
      const dark = back[1] < 140 ? back[1] : undefined;
      const tile = crop(sheet, b, page, create, inset, pad);
      const face = tile.getContext("2d")!;
      const image = face.getImageData(0, 0, tile.width, tile.height);
      const pixels = image.data;
      if (dark !== undefined || back[1] < 235) {
        // Give the reader dark letters on white, whatever the cell looks like.
        for (let y = pad; y < tile.height - pad; y++)
          for (let x = pad; x < tile.width - pad; x++) {
            const i = 4 * (y * tile.width + x);
            const v =
              dark !== undefined
                ? 255 - Math.max(0, pixels[i + 1] - dark) * (255 / (255 - dark))
                : pixels[i + 1] * (255 / back[1]);
            pixels[i] = pixels[i + 1] = pixels[i + 2] = Math.min(255, v);
          }
        face.putImageData(image, 0, 0);
      }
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
        collect(result, ox, oy, b, dark);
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
  for (const box of graphics(
    data,
    w,
    h,
    page,
    runs.filter((r) => !rejected.has(r)),
    grids,
    rules,
    pictures,
  )) {
    await picture(box);
    for (const r of runs)
      if (
        r.x + r.width / 2 > box.x &&
        r.x + r.width / 2 < box.x + box.width &&
        r.y - r.inkHeight! / 2 > box.y &&
        r.y - r.inkHeight! / 2 < box.y + box.height
      )
        rejected.add(r);
  }
  const kept = runs.filter((r) => !rejected.has(r));
  /** Everything outside the words has the light colour of the paper itself. */
  const plain = (area: Box) => {
    const back = backdrop(area);
    if (Math.min(...back) < 215) return false;
    const step = Math.max(2, Math.round(sx * 2));
    let all = 0,
      other = 0;
    for (
      let y = area.y * sy + step;
      y < (area.y + area.height) * sy - 1;
      y += step
    )
      for (
        let x = area.x * sx + step;
        x < (area.x + area.width) * sx - 1;
        x += step
      ) {
        const px = x / sx,
          py = y / sy;
        if (
          kept.some(
            (r) =>
              px > r.x - 3 &&
              px < r.x + r.width + 3 &&
              py > r.y - r.size - 3 &&
              py < r.y + r.size * 0.4 + 3,
          )
        )
          continue;
        const i = 4 * (Math.floor(y) * w + Math.floor(x));
        all++;
        if (back.some((n, c) => Math.abs(n - data[i + c]) > 24)) other++;
      }
    return other <= all * 0.01;
  };
  const textOnly =
    page.regions.length > 0 &&
    kept.length > 0 &&
    !pictures.length &&
    kept.every((r) => (r.confidence ?? 0) >= 80) &&
    page.regions.every(plain);
  sheet.width = 1;
  // Normalize neutral text by page, never by OCR confidence. Sampling
  // includes antialiased edges, so favor the darker quarter of the ink.
  if (grayscale.length >= 12) {
    grayscale.sort((a, b) => a - b);
    const seen = grayscale[Math.floor(grayscale.length / 4)] - 12;
    // Black ink never scans as pure black. Only a clearly lighter grey is a colour choice.
    const gray = seen < 62 ? 0 : Math.min(85, seen);
    const shade = "#" + gray.toString(16).padStart(2, "0").repeat(3);
    for (const r of runs) if (r.color === "#000000") r.color = shade;
  }
  // A row of serifs along a baseline is not a line.
  const lines = rules.filter(
    (r) =>
      !runs.some(
        (t) =>
          Math.abs(r.at - t.y) < 1.2 &&
          t.x < r.end - 4 &&
          t.x + t.width > r.start + 4,
      ) || solidity(r) > 0.9,
  );
  return {
    runs: kept,
    textOnly,
    angle,
    grids,
    pictures,
    rules: lines,
    fills,
    lineColor: lineColor(data, w, sx, sy, rules),
    dpi: Math.round(sx * 72),
  };
}
