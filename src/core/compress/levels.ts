/**
 * Image re-encoding levels shared by the PDF and Office compressors and their estimates.
 * `quality` null = lossless (no JPEG re-encoding); `maxDim` null = keep image dimensions.
 * Pure data, so the page can show and measure presets without loading pdf-lib.
 */
export interface CompressLevel {
  readonly quality: number | null;
  readonly maxDim: number | null;
}

export const DOC_PRESETS = {
  lossless: { quality: null, maxDim: null },
  high: { quality: 82, maxDim: null },
  balanced: { quality: 68, maxDim: 2000 },
  max: { quality: 45, maxDim: 1300 },
} as const satisfies Record<string, CompressLevel>;

export type DocPresetName = keyof typeof DOC_PRESETS;

/** Search ladder for a target size, from gentlest to strongest. */
export const DOC_LADDER: readonly CompressLevel[] = [
  { quality: null, maxDim: null },
  { quality: 85, maxDim: null },
  { quality: 75, maxDim: null },
  { quality: 65, maxDim: 2400 },
  { quality: 55, maxDim: 2000 },
  { quality: 45, maxDim: 1600 },
  { quality: 38, maxDim: 1300 },
  { quality: 30, maxDim: 1000 },
  { quality: 25, maxDim: 800 },
];

/** The strongest step the target search tries: the smallest it can produce. */
export const DOC_STRONGEST = DOC_LADDER[DOC_LADDER.length - 1]!;

/**
 * PDFs keep their native text when photos get small, so a requested size may go further than
 * the shared ladder before it counts as missed.
 */
export const PDF_LADDER: readonly CompressLevel[] = [
  DOC_LADDER[0]!,
  // A generous limit is worth using: 85 would leave much of it empty.
  { quality: 93, maxDim: null },
  ...DOC_LADDER.slice(1),
  { quality: 22, maxDim: 640 },
  { quality: 20, maxDim: 480 },
  { quality: 18, maxDim: 360 },
];
export const PDF_STRONGEST = PDF_LADDER[PDF_LADDER.length - 1]!;

export interface LevelSearch {
  readonly effort?: import("./targetSize").Effort;
  readonly ladder?: readonly CompressLevel[];
  /**
   * Expected bytes at a level, updated by the caller after each trial. It only chooses which
   * level to encode next. Every reported size is still a real encode.
   */
  readonly predict?: (level: CompressLevel) => number;
}

/** Bracket the gentlest fitting step. Retain only the winning payload. */
export async function searchLevels<
  T extends { bytes: Uint8Array; images: number; hasImages?: boolean },
>(
  target: number | undefined,
  fixed: CompressLevel,
  trial: (level: CompressLevel, pass: number) => Promise<T>,
  { effort = "balanced", ladder = DOC_LADDER, predict }: LevelSearch = {},
) {
  let best = await trial(target ? ladder[0]! : fixed, 0);
  if (
    !target ||
    best.bytes.length <= target ||
    !(best.hasImages ?? best.images)
  )
    return { best, index: 0 };
  const start = Date.now();
  let lo = 1,
    hi = ladder.length - 1,
    index = 0,
    pass = 0;
  const guess = () => {
    for (let i = lo; i < hi; i++)
      if (predict!(ladder[i]!) <= target * 0.98) return i;
    return hi;
  };
  const ratio = target / best.bytes.length;
  let next = predict
    ? guess()
    : ratio < 0.1
      ? 6
      : ratio < 0.22
        ? 4
        : ratio < 0.35
          ? 3
          : 1;
  while (lo <= hi && Date.now() - start < 90000) {
    const result = await trial(ladder[next]!, ++pass);
    const fits = result.bytes.length <= target;
    if (fits || result.bytes.length < best.bytes.length) {
      best = result;
      index = next;
    }
    if (!result.images || (fits && effort === "fast")) break;
    if (fits) hi = next - 1;
    else lo = next + 1;
    if (lo > hi) break;
    if (predict) {
      // The gentler neighbour is clearly too big: the finer search takes over from here.
      if (fits && predict(ladder[hi]!) > target * 1.2) break;
      next = guess();
    }
    // Probe the neighbour of a good prediction before bisecting wide gaps.
    else next = pass === 1 && fits ? hi : Math.floor((lo + hi) / 2);
  }
  return { best, index };
}
