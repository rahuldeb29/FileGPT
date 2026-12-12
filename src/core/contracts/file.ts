/**
 * File-level contracts shared by the detection engine, the UI and the worker.
 * Pure types only — no runtime dependencies on the DOM.
 */

/** Formats FileForge can both read and write in Phase 1. */
export const IMAGE_FORMATS = ["jpeg", "png", "webp"] as const;
export type ImageFormat = (typeof IMAGE_FORMATS)[number];

/** Every kind the detection engine can recognise. Only ImageFormat kinds are processable. */
export type FileKind =
  | ImageFormat
  | "gif"
  | "bmp"
  | "avif"
  | "heic"
  | "tiff"
  | "pdf"
  | "svg"
  | "unknown";

export interface FormatInfo {
  readonly kind: FileKind;
  readonly label: string;
  readonly mime: string;
  /** Lower-case extensions without the dot; the first one is canonical. */
  readonly extensions: readonly string[];
}

export type DetectionWarningCode = "EXTENSION_MISMATCH" | "NO_EXTENSION";

export interface DetectionWarning {
  readonly code: DetectionWarningCode;
  readonly message: string;
}

export interface Dimensions {
  readonly width: number;
  readonly height: number;
}

/** The result of successfully detecting a processable file. */
export interface DetectedFile {
  readonly name: string;
  readonly size: number;
  readonly format: ImageFormat;
  readonly mime: string;
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly warnings: readonly DetectionWarning[];
}

export function isImageFormat(kind: string): kind is ImageFormat {
  return (IMAGE_FORMATS as readonly string[]).includes(kind);
}
