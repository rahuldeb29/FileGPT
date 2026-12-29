/**
 * Archive engine (fflate). ZIP create/extract, GZIP and TAR extraction.
 * Extraction is bounded: entry count, total expanded size and per-entry compression ratio are
 * checked from the central directory *before* anything is decompressed, and every path is
 * sanitised so nothing can escape into absolute or parent directories.
 */
import { gunzipSync, unzipSync, zipSync, type Zippable } from "fflate";
import { JobFailure, jobError } from "@/core/contracts/job";
import { formatBytes } from "@/core/limits";
import {
  stem,
  uniqueNames,
  type EngineInput,
  type EngineOutput,
  type EngineResult,
} from "./types";

export const ARCHIVE_LIMITS = {
  maxEntries: 5000,
  maxTotalBytes: 1024 * 1024 * 1024, // 1 GB expanded
  maxRatio: 250, // a single entry expanding more than 250× is treated as a bomb
} as const;

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  txt: "text/plain",
  csv: "text/csv",
  json: "application/json",
  xml: "application/xml",
  html: "text/html",
  zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export function mimeForName(name: string): string {
  return (
    MIME[name.split(".").pop()?.toLowerCase() ?? ""] ??
    "application/octet-stream"
  );
}

/** Returns a safe relative path, or null for entries that must be skipped. */
export function safePath(raw: string): string | null {
  const parts = raw.replace(/\\/g, "/").split("/");
  const clean: string[] = [];
  for (const p of parts) {
    if (p === "" || p === ".") continue;
    if (p === "..") return null; // traversal: reject the entry outright
    if (/^[a-zA-Z]:$/.test(p)) return null; // drive letter
    clean.push(p.replace(/[\u0000-\u001f<>:"|?*]/g, "_"));
  }
  if (clean.length === 0 || raw.endsWith("/")) return null; // empty or a directory entry
  return clean.join("/");
}

export function createZip(
  inputs: readonly EngineInput[],
  level: number,
): EngineResult {
  if (inputs.length === 0)
    throw new JobFailure(jobError("INVALID_PARAMS", "Add at least one file."));
  const files: Zippable = {};
  const named = uniqueNames(
    inputs.map((i) => ({
      name: i.name.split(/[\\/]/).pop() || "file",
      bytes: i.bytes,
    })),
  );
  const lvl = Math.max(0, Math.min(9, Math.round(level))) as
    0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  for (const f of named) files[f.name] = [f.bytes, { level: lvl }];
  const bytes = zipSync(files);
  const total = inputs.reduce((s, i) => s + i.bytes.length, 0);
  return {
    outputs: [
      {
        name:
          inputs.length === 1 ? `${stem(inputs[0]!.name)}.zip` : "files.zip",
        mime: "application/zip",
        bytes,
      },
    ],
    notes: [
      `Packed ${inputs.length} file${inputs.length === 1 ? "" : "s"} (${formatBytes(total)}) at compression level ${lvl}.`,
      lvl === 0
        ? "Level 0 stores files without compressing them."
        : "Already-compressed files such as JPEG, MP4 or ZIP barely shrink further.",
    ],
    facts: { Files: inputs.length, Level: lvl },
  };
}

export function checkZipBounds(bytes: Uint8Array): void {
  let count = 0;
  let total = 0;
  unzipSync(bytes, {
    filter: (f) => {
      count++;
      total += f.originalSize;
      if (count > ARCHIVE_LIMITS.maxEntries) {
        throw new JobFailure(
          jobError(
            "UNSAFE_ARCHIVE",
            `This archive has more than ${ARCHIVE_LIMITS.maxEntries} entries.`,
          ),
        );
      }
      if (total > ARCHIVE_LIMITS.maxTotalBytes) {
        throw new JobFailure(
          jobError(
            "UNSAFE_ARCHIVE",
            `This archive would expand to more than ${formatBytes(ARCHIVE_LIMITS.maxTotalBytes)}.`,
          ),
        );
      }
      if (
        f.size > 0 &&
        f.originalSize / f.size > ARCHIVE_LIMITS.maxRatio &&
        f.originalSize > 10 * 1024 * 1024
      ) {
        throw new JobFailure(
          jobError(
            "UNSAFE_ARCHIVE",
            `"${f.name}" expands ${Math.round(f.originalSize / f.size)}× — refusing a likely decompression bomb.`,
          ),
        );
      }
      return false;
    },
  });
}

/** List entries without extracting (for previews). */
export function listZip(
  bytes: Uint8Array,
): { name: string; size: number; compressed: number }[] {
  const out: { name: string; size: number; compressed: number }[] = [];
  unzipSync(bytes, {
    filter: (f) => (
      out.push({ name: f.name, size: f.originalSize, compressed: f.size }),
      false
    ),
  });
  return out;
}

function extractZipEntries(bytes: Uint8Array, verified?: Record<string, Uint8Array>): {
  outputs: EngineOutput[];
  skipped: string[];
} {
  if (verified) return zipOutputs(verified);
  try {
    checkZipBounds(bytes);
  } catch (err) {
    if (err instanceof JobFailure) throw err;
    throw new JobFailure(
      jobError(
        "CORRUPT_FILE",
        "This ZIP couldn't be read. It may be damaged, encrypted or use an unsupported compression method.",
      ),
    );
  }
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new JobFailure(
      jobError(
        "CORRUPT_FILE",
        "This ZIP couldn't be extracted. Encrypted ZIPs and unusual compression methods aren't supported.",
      ),
    );
  }
  return zipOutputs(entries);
}

function zipOutputs(entries: Record<string, Uint8Array>) {
  const outputs: EngineOutput[] = [];
  const skipped: string[] = [];
  for (const [name, data] of Object.entries(entries)) {
    const safe = safePath(name);
    if (safe === null) {
      if (!name.endsWith("/")) skipped.push(name);
      continue;
    }
    outputs.push({ name: safe, mime: mimeForName(safe), bytes: data });
  }
  return { outputs, skipped };
}

/** Minimal ustar/GNU tar reader (regular files only). */
export function readTar(bytes: Uint8Array): {
  outputs: EngineOutput[];
  skipped: string[];
} {
  const outputs: EngineOutput[] = [];
  const skipped: string[] = [];
  const dec = new TextDecoder();
  const cut = (s: string) =>
    s.includes("\0") ? s.slice(0, s.indexOf("\0")) : s;
  const str = (o: number, n: number) =>
    cut(dec.decode(bytes.subarray(o, o + n)));
  let off = 0;
  let longName: string | null = null;
  let total = 0;
  while (off + 512 <= bytes.length) {
    if (bytes.subarray(off, off + 512).every((b) => b === 0)) break;
    const size = parseInt(str(off + 124, 12).trim() || "0", 8);
    if (!Number.isFinite(size) || size < 0)
      throw new JobFailure(
        jobError("CORRUPT_FILE", "This TAR archive has a damaged header."),
      );
    const type = String.fromCharCode(bytes[off + 156]!);
    const prefix = str(off + 345, 155);
    let name =
      longName ?? (prefix ? `${prefix}/${str(off, 100)}` : str(off, 100));
    longName = null;
    const dataStart = off + 512;
    if (dataStart + size > bytes.length)
      throw new JobFailure(
        jobError("CORRUPT_FILE", "This TAR archive is truncated."),
      );
    if (type === "L") {
      longName = cut(dec.decode(bytes.subarray(dataStart, dataStart + size)));
    } else if (type === "0" || type === "\0" || type === "7") {
      total += size;
      if (
        outputs.length >= ARCHIVE_LIMITS.maxEntries ||
        total > ARCHIVE_LIMITS.maxTotalBytes
      ) {
        throw new JobFailure(
          jobError(
            "UNSAFE_ARCHIVE",
            "This archive is too large to extract in the browser.",
          ),
        );
      }
      const safe = safePath(name);
      if (safe)
        outputs.push({
          name: safe,
          mime: mimeForName(safe),
          bytes: bytes.slice(dataStart, dataStart + size),
        });
      else skipped.push(name);
    } else if (type !== "5" && type !== "x" && type !== "g") {
      skipped.push(name); // links, devices: never materialised
    }
    name = "";
    off = dataStart + Math.ceil(size / 512) * 512;
  }
  return { outputs, skipped };
}

function gunzipBounded(bytes: Uint8Array): Uint8Array {
  // ISIZE (last 4 bytes) is the expanded size mod 2^32: a cheap pre-check before inflating.
  const n = bytes.length;
  const isize =
    n >= 4
      ? (bytes[n - 4]! |
          (bytes[n - 3]! << 8) |
          (bytes[n - 2]! << 16) |
          (bytes[n - 1]! << 24)) >>>
        0
      : 0;
  if (isize > ARCHIVE_LIMITS.maxTotalBytes)
    throw new JobFailure(
      jobError(
        "UNSAFE_ARCHIVE",
        `This file would expand to ${formatBytes(isize)}.`,
      ),
    );
  try {
    return gunzipSync(bytes);
  } catch {
    throw new JobFailure(
      jobError(
        "CORRUPT_FILE",
        "This GZIP file couldn't be decompressed. It may be damaged.",
      ),
    );
  }
}

export function isTar(bytes: Uint8Array): boolean {
  return bytes.length > 262 && String.fromCharCode(...bytes.subarray(257, 262)) === "ustar";
}

export function extractArchive(
  input: EngineInput,
  kind: "zip" | "gz" | "tar",
  inflated?: Uint8Array,
  verifiedZip?: Record<string, Uint8Array>,
): EngineResult {
  let res: { outputs: EngineOutput[]; skipped: string[] };
  let label = kind.toUpperCase();
  if (kind === "zip") res = extractZipEntries(input.bytes, verifiedZip);
  else if (kind === "tar") res = readTar(input.bytes);
  else {
    const inner = inflated ?? gunzipBounded(input.bytes);
    if (isTar(inner)) {
      res = readTar(inner);
      label = "TAR.GZ";
    } else {
      const base =
        input.name.replace(/\.gz$/i, "").split(/[\\/]/).pop() || "file";
      res = {
        outputs: [
          {
            name: base === input.name ? `${stem(input.name)}` : base,
            mime: mimeForName(base),
            bytes: inner,
          },
        ],
        skipped: [],
      };
    }
  }
  if (res.outputs.length === 0)
    throw new JobFailure(
      jobError(
        "CORRUPT_FILE",
        "This archive contains no files that can be extracted.",
      ),
    );
  const total = res.outputs.reduce((s, o) => s + o.bytes.length, 0);
  const notes = [
    `Extracted ${res.outputs.length} file${res.outputs.length === 1 ? "" : "s"} (${formatBytes(total)}) from the ${label} archive.`,
  ];
  if (res.skipped.length)
    notes.push(
      `Skipped ${res.skipped.length} unsafe or special entr${res.skipped.length === 1 ? "y" : "ies"} (absolute paths, "..", links): ${res.skipped.slice(0, 5).join(", ")}${res.skipped.length > 5 ? "…" : ""}.`,
    );
  return {
    outputs: res.outputs,
    notes,
    facts: { Files: res.outputs.length, Expanded: formatBytes(total) },
  };
}

/** Combine several ZIPs into one, de-duplicating clashing paths. */
export function mergeZips(inputs: readonly EngineInput[]): EngineResult {
  const all: EngineOutput[] = [];
  for (const i of inputs) all.push(...extractZipEntries(i.bytes).outputs);
  const files: Zippable = {};
  for (const f of uniqueNames(all)) files[f.name] = [f.bytes, { level: 6 }];
  const bytes = zipSync(files);
  return {
    outputs: [{ name: "merged.zip", mime: "application/zip", bytes }],
    notes: [
      `Combined ${inputs.length} archives into one with ${all.length} files. Clashing names get a numbered suffix.`,
    ],
    facts: { Files: all.length },
  };
}
