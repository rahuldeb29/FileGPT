import {
  isImageFormat,
  type DetectedFile,
  type DetectionWarning,
} from "../contracts/file";
import { jobError, type JobError } from "../contracts/job";
import { LIMITS, formatBytes } from "../limits";
import { readDimensions } from "./dimensions";
import { FORMATS, sniffKind } from "./signatures";

export type DetectionResult =
  | { readonly ok: true; readonly file: DetectedFile }
  | { readonly ok: false; readonly error: JobError };

export function extensionOf(name: string): string | null {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return null;
  return base.slice(dot + 1).toLowerCase();
}

/**
 * Detect and vet a file from its leading bytes.
 * @param head   the first bytes of the file (up to LIMITS.detectionBytes is plenty)
 * @param name   the original file name, used only for warnings
 * @param size   the full file size in bytes
 */
export function detectFile(
  head: Uint8Array,
  name: string,
  size: number,
): DetectionResult {
  if (size === 0 || head.length === 0) {
    return { ok: false, error: jobError("EMPTY_FILE", "This file is empty.") };
  }
  if (size > LIMITS.maxInputBytes) {
    return {
      ok: false,
      error: jobError(
        "FILE_TOO_LARGE",
        `This file is ${formatBytes(size)}. The limit is ${formatBytes(LIMITS.maxInputBytes)}.`,
        { size, limit: LIMITS.maxInputBytes },
      ),
    };
  }

  const kind = sniffKind(head);
  const info = FORMATS[kind];
  if (!isImageFormat(kind)) {
    const message =
      kind === "unknown"
        ? "We couldn't recognise this file. FileForge currently works with JPEG, PNG and WebP images."
        : `${info.label} files aren't supported yet. FileForge currently works with JPEG, PNG and WebP images.`;
    return {
      ok: false,
      error: jobError("UNSUPPORTED_FORMAT", message, { kind }),
    };
  }

  const dims = readDimensions(kind, head);
  if (!dims) {
    return {
      ok: false,
      error: jobError(
        "CORRUPT_FILE",
        `This looks like a ${info.label} file, but its header is damaged or incomplete.`,
        { kind },
      ),
    };
  }
  if (
    dims.width > LIMITS.maxDimension ||
    dims.height > LIMITS.maxDimension ||
    dims.width * dims.height > LIMITS.maxPixels
  ) {
    return {
      ok: false,
      error: jobError(
        "IMAGE_TOO_LARGE",
        `This image is ${dims.width}×${dims.height}. The limit is ${LIMITS.maxPixels / 1_000_000} megapixels and ${LIMITS.maxDimension}px per side.`,
        { width: dims.width, height: dims.height },
      ),
    };
  }

  const warnings: DetectionWarning[] = [];
  const ext = extensionOf(name);
  if (ext === null) {
    warnings.push({
      code: "NO_EXTENSION",
      message: `No file extension; detected ${info.label} from its contents.`,
    });
  } else if (!info.extensions.includes(ext)) {
    warnings.push({
      code: "EXTENSION_MISMATCH",
      message: `Named .${ext} but the contents are ${info.label}. FileForge will treat it as ${info.label}.`,
    });
  }

  return {
    ok: true,
    file: {
      name,
      size,
      format: kind,
      mime: info.mime,
      label: info.label,
      width: dims.width,
      height: dims.height,
      warnings,
    },
  };
}

/** Browser helper: read the head of a File/Blob and detect it. */
export async function detectBlob(
  blob: Blob & { name?: string },
  name = blob.name ?? "file",
): Promise<DetectionResult> {
  const head = new Uint8Array(
    await blob.slice(0, LIMITS.detectionBytes).arrayBuffer(),
  );
  return detectFile(head, name, blob.size);
}
