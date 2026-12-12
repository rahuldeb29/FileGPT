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
