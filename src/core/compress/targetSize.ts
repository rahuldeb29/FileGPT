/**
 * Target-size search, independent of any codec.
 *
 * The caller injects `encode(quality, scale)`; this module decides which qualities and
 * scales to try. Strategy:
 *   1. Binary search integer quality in [minQuality, maxQuality] at the current scale,
 *      keeping the highest quality whose output fits.
 *   2. If even minQuality doesn't fit (or the format is lossless), shrink the scale by
 *      ≈ sqrt(target / smallest) × 0.95 and repeat, for at most `maxRounds` rounds.
 */

export interface EncodeAttempt {
  readonly bytes: ArrayBuffer;
  readonly size: number;
}

export type SearchEncoder = (
  quality: number,
  scale: number,
) => Promise<EncodeAttempt>;

export interface TargetSearchOptions {
  readonly targetBytes: number;
  /** Lossy formats search quality; lossless formats only change scale. */
  readonly lossy: boolean;
  readonly allowResize: boolean;
  readonly minQuality?: number;
  readonly maxQuality?: number;
  readonly maxEncodesPerRound?: number;
  readonly maxRounds?: number;
  /** Smallest permitted scale (e.g. so the image keeps ≥ 16 px per side). */
  readonly minScale?: number;
  readonly onAttempt?: (attempt: number, estimatedTotal: number) => void;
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

  for (let round = 0; round <= maxRounds; round++) {
    let smallestThisRound: number;

    if (opts.lossy) {
      let lo = minQ;
      let hi = maxQ;
      let best: { r: EncodeAttempt; q: number } | null = null;
      let minSize = Number.POSITIVE_INFINITY;
      let triedMin = false;
      let encodes = 0;
      while (lo <= hi && encodes < perRound) {
        const mid = Math.floor((lo + hi) / 2);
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
          hi = mid - 1;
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
