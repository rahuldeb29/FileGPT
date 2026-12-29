/**
 * Target-size search, independent of any codec.
 *
 * The caller injects `encode(quality, scale)`; this module decides which qualities and
 * scales to try. Strategy:
 *   1. Binary search integer quality in [minQuality, maxQuality] at the current scale,
 *      keeping the highest quality whose output fits.
 *   2. If even minQuality doesn't fit (or the format is lossless), shrink the scale by
 *      ≈ sqrt(target / smallest) × 0.95 and repeat, for at most `maxRounds` rounds.
 *
 * With `sampler`, small samples of the image choose the next quality, so a large image needs
 * two or three full encodes instead of eight. Samples never decide the outcome: a result is
 * always a full encode, and so is the size that rules a resolution out.
 */

export interface EncodeAttempt {
  readonly bytes: ArrayBuffer;
  readonly size: number;
}

export type SearchEncoder = (
  quality: number,
  scale: number,
) => Promise<EncodeAttempt>;

type Sample = (quality: number) => Promise<number>;

export interface TargetSearchOptions {
  readonly targetBytes: number;
  /** Lossy formats search quality; lossless formats only change scale. */
  readonly lossy: boolean;
  readonly allowResize: boolean;
  readonly minQuality?: number;
  readonly maxQuality?: number;
  readonly initialQuality?: number;
  readonly maxEncodesPerRound?: number;
  readonly maxRounds?: number;
  /** Smallest permitted scale (e.g. so the image keeps ≥ 16 px per side). */
  readonly minScale?: number;
  readonly onAttempt?: (attempt: number, estimatedTotal: number) => void;
  /** Cheap size estimates at one scale, or nothing when a full encode is cheap enough. */
  readonly sampler?: (
    scale: number,
  ) => Sample | undefined | Promise<Sample | undefined>;
}

export type TargetSearchResult =
  | {
      readonly ok: true;
      readonly bytes: ArrayBuffer;
      readonly size: number;
      readonly quality: number;
      readonly scale: number;
      readonly attempts: number;
    }
  | {
      readonly ok: false;
      readonly closest: {
        readonly size: number;
        readonly quality: number;
        readonly scale: number;
      };
      readonly attempts: number;
    };

export type Effort = "fast" | "balanced" | "maximum";

export function searchBudget(
  bytes: number,
  pixels: number,
  minQuality: number,
  effort?: Effort,
) {
  // A tight pixel budget is often infeasible at full resolution. Verify the
  // floor first so we can resize without paying for a full binary search.
  return {
    initialQuality: bytes / pixels < 0.1 ? minQuality : 65,
    maxEncodesPerRound: effort === "fast" ? 4 : effort === "maximum" ? 9 : 8,
  };
}

export const LOSSLESS_QUALITY = 100;

export async function searchTargetSize(
  encode: SearchEncoder,
  opts: TargetSearchOptions,
): Promise<TargetSearchResult> {
  const minQ = opts.minQuality ?? 30;
  const maxQ = opts.maxQuality ?? 95;
  const perRound = opts.maxEncodesPerRound ?? 8;
  const maxRounds = opts.allowResize ? (opts.maxRounds ?? 4) : 0;
  const minScale = opts.minScale ?? 0.01;
  const estimatedTotal = (opts.lossy ? perRound : 1) * (maxRounds + 1);

  let attempts = 0;
  let closest = {
    size: Number.POSITIVE_INFINITY,
    quality: opts.lossy ? minQ : LOSSLESS_QUALITY,
    scale: 1,
  };
  let scale = 1;

  const tryEncode = async (q: number, s: number) => {
    const r = await encode(q, s);
    attempts++;
    opts.onAttempt?.(attempts, estimatedTotal);
    if (r.size < closest.size) closest = { size: r.size, quality: q, scale: s };
    return r;
  };

  // Real size divided by sampled size. It carries over to smaller scales.
  let bias = 1;
  const guided = async (sample: (quality: number) => Promise<number>) => {
    const known = new Map<number, number>();
    const estimate = async (q: number) => {
      const size = known.get(q) ?? (await sample(q));
      known.set(q, size);
      return size * bias;
    };
    let lo = minQ,
      hi = maxQ,
      smallest = Number.POSITIVE_INFINITY,
      best: { r: EncodeAttempt; q: number } | undefined;
    for (let n = 0; n < perRound && lo <= hi; n++) {
      // The highest quality that should fit, or the lowest one left.
      let q = lo;
      for (let a = lo, b = hi; a <= b;) {
        const mid = (a + b) >> 1;
        if ((await estimate(mid)) <= opts.targetBytes) {
          q = mid;
          a = mid + 1;
        } else b = mid - 1;
      }
      if (best && q === lo && (await estimate(q)) > opts.targetBytes * 1.004)
        break;
      const r = await tryEncode(q, scale);
      bias *= r.size / (await estimate(q));
      if (r.size <= opts.targetBytes) {
        best = { r, q };
        lo = q + 1;
      } else {
        if (q === minQ) smallest = r.size;
        hi = q - 1;
      }
    }
    if (!best && smallest === Number.POSITIVE_INFINITY) {
      const r = await tryEncode(minQ, scale);
      smallest = r.size;
      if (r.size <= opts.targetBytes) best = { r, q: minQ };
    }
    return { best, smallest };
  };

  for (let round = 0; round <= maxRounds; round++) {
    let smallestThisRound: number;
    const sample = opts.lossy ? await opts.sampler?.(scale) : undefined;

    if (sample) {
      const { best, smallest } = await guided(sample);
      if (best)
        return {
          ok: true,
          bytes: best.r.bytes,
          size: best.r.size,
          quality: best.q,
          scale,
          attempts,
        };
      smallestThisRound = smallest;
    } else if (opts.lossy) {
      let lo = minQ;
      let hi = maxQ;
      let best: { r: EncodeAttempt; q: number } | null = null;
      let minSize = Number.POSITIVE_INFINITY;
      let triedMin = false;
      let encodes = 0;
      let miss: { q: number; size: number } | undefined;
      let guess = opts.initialQuality ?? Math.floor((lo + hi) / 2);
      while (lo <= hi && encodes < perRound) {
        // Bound interpolation so the remaining probes can still search either
        // half exhaustively when the pass budget permits.
        const radius = 2 ** (perRound - encodes - 1) - 1;
        const lower = Math.max(lo, hi - radius);
        const upper = Math.min(hi, lo + radius);
        const mid =
          lower <= upper
            ? Math.max(lower, Math.min(upper, guess))
            : Math.max(lo, Math.min(hi, guess));
        const r = await tryEncode(mid, scale);
        encodes++;
        if (mid === minQ) {
          triedMin = true;
          minSize = r.size;
        }
        if (r.size <= opts.targetBytes) {
          if (!best || mid > best.q) best = { r, q: mid };
          lo = mid + 1;
        } else {
          miss = { q: mid, size: r.size };
          hi = mid - 1;
        }
        if (best && miss) {
          const fraction =
            (opts.targetBytes - best.r.size) / (miss.size - best.r.size);
          guess = Math.round(best.q + (miss.q - best.q) * fraction);
        } else {
          const ratio = opts.targetBytes / Math.max(1, r.size);
          guess = Math.round(mid + 30 * Math.log(ratio));
          // Leave room to bracket a fit very near the floor. Two low
          // successes otherwise force the next binary probe far above it.
          if (best && mid === minQ && perRound >= 8)
            guess = Math.max(guess, minQ + 8);
        }
      }
      if (best) {
        return {
          ok: true,
          bytes: best.r.bytes,
          size: best.r.size,
          quality: best.q,
          scale,
          attempts,
        };
      }
      if (!triedMin) {
        const r = await tryEncode(minQ, scale);
        minSize = r.size;
        if (r.size <= opts.targetBytes) {
          return {
            ok: true,
            bytes: r.bytes,
            size: r.size,
            quality: minQ,
            scale,
            attempts,
          };
        }
      }
      smallestThisRound = minSize;
    } else {
      const r = await tryEncode(LOSSLESS_QUALITY, scale);
      if (r.size <= opts.targetBytes) {
        return {
          ok: true,
          bytes: r.bytes,
          size: r.size,
          quality: LOSSLESS_QUALITY,
          scale,
          attempts,
        };
      }
      smallestThisRound = r.size;
    }

    if (round === maxRounds) break;
    // Encoded size scales roughly with pixel count, i.e. with scale².
    const factor = Math.min(
      0.95,
      Math.max(0.1, Math.sqrt(opts.targetBytes / smallestThisRound) * 0.95),
    );
    const next = scale * factor;
    if (next < minScale) break;
    scale = next;
  }

  return { ok: false, closest, attempts };
}
