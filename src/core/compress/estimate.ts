/**
 * Pure helpers for compression estimates. Every number they produce comes from measured
 * trial encodes (a quality → bytes curve, or trial runs of a document compressor); these
 * functions only interpolate, extrapolate and choose between measurements. Nothing here
 * guesses a size from a format name.
 */

export interface CurvePoint {
  /** Encoder quality 1..100. */
  readonly q: number;
  /** Measured (or tile-extrapolated) bytes at that quality. */
  readonly bytes: number;
}

/**
 * Bytes at quality `q`, interpolated in log space between the two nearest measured points.
 * Encoders aren't strictly monotonic, so the curve is first made monotonic (running max).
 */
export function bytesAtQuality(
  curve: readonly CurvePoint[],
  q: number,
): number | null {
  const pts = monotone(curve);
  if (pts.length === 0) return null;
  if (q <= pts[0]!.q) return pts[0]!.bytes;
  const last = pts[pts.length - 1]!;
  if (q >= last.q) return last.bytes;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    if (q <= b.q) {
      const t = (q - a.q) / (b.q - a.q);
      const la = Math.log(Math.max(1, a.bytes));
      const lb = Math.log(Math.max(1, b.bytes));
      return Math.round(Math.exp(la + t * (lb - la)));
    }
  }
  return last.bytes;
}

/**
 * The highest quality whose estimated size fits `targetBytes`, or null when even the lowest
 * measured quality is too big. Searches integer qualities in [minQ, maxQ].
 */
export function qualityForTarget(
  curve: readonly CurvePoint[],
  targetBytes: number,
  minQ = 1,
  maxQ = 100,
): number | null {
  let best: number | null = null;
  for (let q = minQ; q <= maxQ; q++) {
    const b = bytesAtQuality(curve, q);
    if (b !== null && b <= targetBytes) best = q;
  }
  return best;
}

function monotone(curve: readonly CurvePoint[]): CurvePoint[] {
  const sorted = [...curve]
    .filter((p) => Number.isFinite(p.bytes) && p.bytes > 0)
    .sort((a, b) => a.q - b.q);
  let max = 0;
  return sorted.map((p) => {
    max = Math.max(max, p.bytes);
    return { q: p.q, bytes: max };
  });
}

/**
 * Whole-image bytes from tiles encoded at full resolution: tile bytes per pixel × image
 * pixels, plus the fixed container overhead measured once (headers, tables).
 */
export function extrapolateFromTiles(
  tileBytes: number,
  tilePixels: number,
  imagePixels: number,
  overheadBytes: number,
): number {
  if (tilePixels <= 0) return tileBytes;
  const payload = Math.max(0, tileBytes - overheadBytes);
  return Math.round(overheadBytes + (payload / tilePixels) * imagePixels);
}

/** Tile rectangles (full resolution) that sample a large image: centre plus four quadrants. */
export function sampleTiles(
  width: number,
  height: number,
  budgetPixels: number,
): { x: number; y: number; w: number; h: number }[] {
  if (width * height <= budgetPixels)
    return [{ x: 0, y: 0, w: width, h: height }];
  const per = budgetPixels / 5;
  const side = Math.max(16, Math.floor(Math.sqrt(per)));
  const w = Math.min(width, side);
  const h = Math.min(height, side);
  const cx = (f: number) =>
    Math.max(0, Math.min(width - w, Math.round(width * f - w / 2)));
  const cy = (f: number) =>
    Math.max(0, Math.min(height - h, Math.round(height * f - h / 2)));
  return [
    { x: cx(0.5), y: cy(0.5), w, h },
    { x: cx(0.25), y: cy(0.25), w, h },
    { x: cx(0.75), y: cy(0.25), w, h },
    { x: cx(0.25), y: cy(0.75), w, h },
    { x: cx(0.75), y: cy(0.75), w, h },
  ];
}

/**
 * Small squares from all over an image, packed into one smaller image. Encoding it shows how
 * the size changes with quality at a fraction of the cost. The squares start and end on codec
 * block borders, so packing them adds almost nothing.
 */
export function mosaic(
  image: { data: Uint8ClampedArray; width: number; height: number },
  budgetPixels: number,
): {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
} | null {
  const side = 128;
  const { width, height } = image;
  const columns = Math.floor(width / side),
    rows = Math.floor(height / side);
  if (columns < 2 || rows < 2) return null;
  const share = Math.sqrt(budgetPixels / (width * height));
  if (share >= 0.7) return null;
  const across = Math.max(2, Math.min(columns, Math.round(columns * share))),
    down = Math.max(2, Math.min(rows, Math.round(rows * share)));
  const w = across * side,
    h = down * side;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < down; j++) {
    const row = Math.floor(((j + 0.5) * rows) / down) * side;
    for (let i = 0; i < across; i++) {
      // Shift every other row, so regular patterns are not hit in the same place.
      const at = (i + (j % 2 ? 0.75 : 0.25)) / across;
      const left = Math.floor(at * columns) * side;
      for (let y = 0; y < side; y++) {
        const from = ((row + y) * width + left) * 4;
        data.set(
          image.data.subarray(from, from + side * 4),
          ((j * side + y) * w + i * side) * 4,
        );
      }
    }
  }
  return { data, width: w, height: h };
}

export type SizeUnit = "KB" | "MB";

/** User input → bytes. Rejects zero, negatives and non-numbers. 1 KB = 1024 bytes. */
export function parseTargetSize(raw: string, unit: SizeUnit): number | null {
  const text = raw.trim().replace(",", ".");
  if (!/^\d*\.?\d+$/.test(text)) return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * (unit === "MB" ? 1024 * 1024 : 1024));
}

export const TARGET_PRESETS_KB = [
  20, 50, 100, 200, 500, 1024, 2048, 5120,
] as const;

/**
 * Presets worth offering: below the original size, and not far below what is achievable
 * (a preset under half the estimated minimum would only fail).
 */
export function usefulPresets(
  originalBytes: number,
  minBytes: number | null,
): number[] {
  return TARGET_PRESETS_KB.filter((kb) => {
    const b = kb * 1024;
    if (b >= originalBytes * 0.95) return false;
    if (minBytes !== null && b < minBytes * 0.5) return false;
    return true;
  });
}

export function reduction(original: number, out: number): number {
  if (original <= 0) return 0;
  return Math.round((1 - out / original) * 100);
}

/** Latest-wins sequencing: a result is applied only if no newer request was made since. */
export class LatestOnly {
  private n = 0;
  next(): number {
    return ++this.n;
  }
  isCurrent(ticket: number): boolean {
    return ticket === this.n;
  }
}

/** Qualities sampled for a lossy curve: densest where people actually compress (60–90). */
export const CURVE_QUALITIES = [10, 25, 40, 55, 65, 75, 82, 90] as const;
