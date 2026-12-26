/** Hard limits that keep the browser tab responsive and memory-safe. */
export const LIMITS = {
  /** Largest input file accepted. */
  maxInputBytes: 50 * 1024 * 1024,
  /** Largest single document, archive or data file (PDF, Office, ZIP…). */
  maxDocBytes: 500 * 1024 * 1024,
  /** Largest combined selection for one document operation. */
  maxDocTotalBytes: 1024 * 1024 * 1024,
  /** Largest decoded image (width × height). 40 MP ≈ 160 MB of RGBA. */
  maxPixels: 40_000_000,
  /** Largest single edge, for both input and requested output. */
  maxDimension: 16_384,
  /** Bytes read from the head of a file for detection. Large EXIF blocks sit before JPEG SOF. */
  detectionBytes: 1024 * 1024,
  /** Worker job timeout. */
  jobTimeoutMs: 120_000,
} as const;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(2) : mb.toFixed(1)} MB`;
}

/** "5 pages", "12 slides", "3 sheets", or nothing for files that have none. */
export function countLabel(item: {
  pages?: number;
  count?: number;
  kind?: string | null;
}): string | undefined {
  const n = item.pages ?? item.count;
  if (!n) return;
  const unit = item.pages ? "page" : item.kind === "pptx" ? "slide" : "sheet";
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}
