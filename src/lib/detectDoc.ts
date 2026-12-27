/** Reads a selected file and identifies it by content (signature, ZIP structure, text shape). */
import { KIND_INFO, sniffUniversal, type UKind } from "@/core/docs/kinds";
import { LIMITS, formatBytes } from "@/core/limits";

export type DocDetection =
  | { ok: true; kind: UKind; label: string; bytes: Uint8Array }
  | { ok: false; message: string };

export async function detectDoc(file: File): Promise<DocDetection> {
  if (file.size === 0) return { ok: false, message: "Empty file" };
  if (file.size > LIMITS.maxDocBytes)
    return {
      ok: false,
      message: `Larger than ${formatBytes(LIMITS.maxDocBytes)}`,
    };
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { ok: false, message: "Couldn't be read" };
  }
  return detectBytes(bytes, file.name);
}

/** Validate in-memory results before creating any further buffer copies. */
export function detectBytes(bytes: Uint8Array, name: string): DocDetection {
  if (!bytes.length) return { ok: false, message: "Empty file" };
  if (bytes.length > LIMITS.maxDocBytes)
    return {
      ok: false,
      message: `Larger than ${formatBytes(LIMITS.maxDocBytes)}`,
    };
  const kind = sniffUniversal(bytes, name);
  if (kind === "unknown") return { ok: false, message: "Unrecognised format" };
  return { ok: true, kind, label: KIND_INFO[kind].label, bytes };
}
