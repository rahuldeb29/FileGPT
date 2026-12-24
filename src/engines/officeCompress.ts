/**
 * PowerPoint, Word and Excel compression that keeps documents editable.
 *
 * Only embedded raster images and the ZIP container change:
 *   - JPEG media are re-encoded (MozJPEG) at the chosen quality, optionally capped in pixels;
 *   - PNG media are optimised losslessly (OxiPNG), or downscaled when a pixel cap applies;
 *     transparency is kept;
 *   - byte-identical media are stored once and every relationship is pointed at that copy;
 *   - XML parts are deflated at level 9.
 * Text, shapes, charts, tables, formulas, masters, layouts, themes and notes are untouched.
 * Each media part keeps its name and format, so no relationship or content type changes
 * except for removed duplicates. Slides and pages are never flattened into pictures.
 */
import { JobFailure, jobError } from "@/core/contracts/job";
import { inParallel } from "./parallel";
import { formatBytes } from "@/core/limits";
import {
  readContentTypes,
  readPkg,
  readRels,
  relativeTarget,
  resolveTarget,
  writePkg,
  writeRels,
  type Pkg,
} from "./ooxml";
import {
  DOC_LADDER,
  searchLevels,
  DOC_PRESETS,
  type CompressLevel,
} from "@/core/compress/levels";
import {
  stem,
  type EngineInput,
  type EngineResult,
  type Progress,
} from "./types";

export type OfficeKind = "pptx" | "docx" | "xlsx";

/** Picture bytes being encoded at the same time. Keeps memory in check on photo-heavy files. */
const BYTES_AT_ONCE = 12_000_000;

export interface OfficeImageCodec {
  /** Pictures the codec can encode at the same time. */
  readonly parallel?: number;
  recodeJpeg(
    bytes: Uint8Array,
    quality: number,
    maxDim: number | null,
  ): Promise<{ bytes: Uint8Array; width: number; height: number } | null>;
  /** Lossless PNG optimisation, downscaled first when `maxDim` is set. Null = leave as is. */
  optimisePng(
    bytes: Uint8Array,
    maxDim: number | null,
  ): Promise<{ bytes: Uint8Array; width: number; height: number } | null>;
}

const MEDIA_DIR: Record<OfficeKind, string> = {
  pptx: "ppt/media/",
  docx: "word/media/",
  xlsx: "xl/media/",
};

const MIME: Record<OfficeKind, string> = {
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export const OFFICE_PRESETS = DOC_PRESETS;

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8;
const isPng = (b: Uint8Array) =>
  b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

function hashBytes(b: Uint8Array): string {
  // FNV-1a plus the length: only finds candidates, which are then compared byte for byte.
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) {
    h ^= b[i]!;
    h = Math.imul(h, 0x01000193);
  }
  return `${b.length}:${(h >>> 0).toString(16)}`;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Source part of a .rels file: ppt/slides/_rels/slide1.xml.rels → ppt/slides/slide1.xml. */
function sourceOfRels(relsPath: string): string | null {
  const m = /^(.*?)_rels\/([^/]+)\.rels$/.exec(relsPath);
  if (!m) return null;
  return `${m[1]}${m[2]}`;
}

/** Stores byte-identical media once. Returns how many duplicate parts were removed. */
function dedupeMedia(pkg: Pkg, dir: string): number {
  const ct = readContentTypes(pkg);
  const byHash = new Map<string, string[]>();
  for (const [name, bytes] of pkg) {
    if (!name.startsWith(dir) || ct.overrides.has(name)) continue;
    const h = hashBytes(bytes);
    byHash.set(h, [...(byHash.get(h) ?? []), name]);
  }
  const replace = new Map<string, string>();
  for (const names of byHash.values()) {
    if (names.length < 2) continue;
    const keep = names[0]!;
    for (const other of names.slice(1))
      if (sameBytes(pkg.get(keep)!, pkg.get(other)!)) replace.set(other, keep);
  }
  if (replace.size === 0) return 0;
  for (const relsPath of [...pkg.keys()]) {
    if (!relsPath.endsWith(".rels")) continue;
    const source = sourceOfRels(relsPath);
    if (!source) continue; // the package root never points at media
    const rels = readRels(pkg, source);
    let changed = false;
    const next = rels.map((r) => {
      if (r.external) return r;
      const to = replace.get(resolveTarget(source, r.target));
      if (!to) return r;
      changed = true;
      return { ...r, target: relativeTarget(source, to) };
    });
    if (changed) writeRels(pkg, source, next);
  }
  for (const dup of replace.keys()) pkg.delete(dup);
  return replace.size;
}

export interface OfficeCompressStats {
  readonly bytes: Uint8Array;
  readonly images: number;
  readonly recoded: number;
  /** Pictures that now have exactly the level's largest side. */
  readonly resized: number;
  readonly deduped: number;
  readonly level: CompressLevel;
}

/** Estimates and the compression after them unpack the same file, so its parts are kept with it. */
const packages = new WeakMap<Uint8Array, Pkg>();
function unpacked(input: EngineInput): Pkg {
  let pkg = packages.get(input.bytes);
  if (!pkg) packages.set(input.bytes, (pkg = readPkg(input.bytes, input.name)));
  return pkg;
}

/** One compression pass at a fixed level. */
export async function compressOfficeOnce(
  input: EngineInput,
  kind: OfficeKind,
  level: CompressLevel,
  codec: OfficeImageCodec,
  done?: (share: number) => void,
): Promise<OfficeCompressStats> {
  const pkg = new Map(unpacked(input));
  const dir = MEDIA_DIR[kind];
  let images = 0;
  let recoded = 0;
  let resized = 0;
  const media = [...pkg].filter(([name]) => name.startsWith(dir));
  const encodeOne = async ([name, bytes]: [string, Uint8Array]) => {
    let out: { bytes: Uint8Array; width?: number; height?: number } | null =
      null;
    if (isJpeg(bytes)) {
      images++;
      if (level.quality === null) return; // lossless: JPEG data is never re-encoded
      out = await codec.recodeJpeg(bytes, level.quality, level.maxDim);
    } else if (isPng(bytes)) {
      images++;
      out = await codec.optimisePng(bytes, level.maxDim);
    } else return; // EMF, WMF, GIF, TIFF, SVG, video and audio are copied as they are
    // Keep the original unless the new bytes are meaningfully smaller.
    if (out && out.bytes.length < bytes.length * 0.97) {
      pkg.set(name, out.bytes);
      recoded++;
      if (Math.max(out.width ?? 0, out.height ?? 0) === level.maxDim) resized++;
    }
  };
  let finished = 0;
  await inParallel(
    media,
    {
      limit: codec.parallel ?? 1,
      capacity: BYTES_AT_ONCE,
      weight: ([, bytes]) => bytes.length,
    },
    async (item) => {
      await encodeOne(item);
      done?.(++finished / media.length);
    },
  );
  const deduped = dedupeMedia(pkg, dir);
  return {
    bytes: writePkg(pkg, { level: 9 }),
    images,
    recoded,
    resized,
    deduped,
    level,
  };
}

export async function compressOffice(
  input: EngineInput,
  kind: OfficeKind,
  opts: {
    level?: CompressLevel;
    targetBytes?: number;
    retainOutput?: boolean;
    effort?: import("@/core/compress/targetSize").Effort;
  },
  codec: OfficeImageCodec,
  progress: Progress = () => {},
): Promise<EngineResult> {
  const original = input.bytes.length;
  const { best, index } = await searchLevels(
    opts.targetBytes,
    opts.level ?? OFFICE_PRESETS.balanced,
    async (level, pass) => {
      // Every pass covers part of what is left, by the pictures it has really finished.
      const report = (share: number) =>
        progress(
          0.9 * (1 - 0.6 ** pass + 0.6 ** pass * 0.4 * share),
          level.quality === null
            ? "Compressing your file"
            : "Optimizing images",
        );
      report(0);
      return compressOfficeOnce(input, kind, level, codec, report);
    },
    { effort: opts.effort },
  );
  let b = best;
  // Maximum spends up to three extra probes restoring quality within the
  // winning resolution. Never change document geometry or resample twice.
  if (
    opts.effort === "maximum" &&
    opts.targetBytes &&
    index > 1 &&
    b.bytes.length <= opts.targetBytes
  ) {
    let low = b.level.quality!;
    let high = DOC_LADDER[index - 1]!.quality!;
    for (let n = 0; n < 3 && high - low > 1; n++) {
      const quality = Math.floor((low + high) / 2);
      progress(0.9 + n * 0.03, "Optimizing images");
      const trial = await compressOfficeOnce(
        input,
        kind,
        { quality, maxDim: b.level.maxDim },
        codec,
      );
      if (trial.bytes.length <= opts.targetBytes) {
        b = trial;
        low = quality;
      } else high = quality;
    }
  }
  const useOriginal = b.bytes.length >= original;
  const outBytes = useOriginal ? input.bytes.slice() : b.bytes;
  const missed =
    opts.targetBytes !== undefined && outBytes.length > opts.targetBytes;
  if (opts.targetBytes && missed && !opts.retainOutput) {
    throw new JobFailure(
      jobError(
        "TARGET_UNREACHABLE",
        `The smallest ${kind.toUpperCase()} tested while staying editable was ${formatBytes(outBytes.length)}, above your ${formatBytes(opts.targetBytes)} target.${b.images === 0 ? " It has no JPEG or PNG images to shrink; its size is text, formatting or other media." : " The rest is text, formatting, fonts or media FileGPT can't re-encode (such as video, EMF or GIF)."}`,
        { bestBytes: outBytes.length, target: opts.targetBytes },
      ),
    );
  }
  const notes: string[] = [];
  if (useOriginal)
    notes.push(
      "No smaller version could be produced, so the original bytes are returned unchanged.",
    );
  notes.push(
    useOriginal
      ? "None of the settings tried made this file smaller."
      : b.level.quality === null
        ? `${b.recoded} of ${b.images} picture${b.images === 1 ? "" : "s"} packed tighter without changing a pixel.`
        : `${b.recoded} of ${b.images} picture${b.images === 1 ? "" : "s"} compressed again, photos at quality ${b.level.quality} of 100${b.resized && b.level.maxDim ? ` and at most ${b.level.maxDim.toLocaleString("en-US")} pixels on the long side` : ""}. PNG pictures stay lossless.`,
  );
  if (!useOriginal && b.deduped)
    notes.push(
      `${b.deduped} duplicate image${b.deduped === 1 ? " was" : "s were"} stored once and shared.`,
    );
  notes.push(
    kind === "pptx"
      ? "Slides stay editable: text, shapes, charts, layouts, masters, themes and speaker notes are untouched."
      : kind === "docx"
        ? "Text, tables, styles and document structure are untouched."
        : "Cell values, formulas, sheets (including hidden ones) and formatting are untouched.",
  );
  return {
    outputs: [
      {
        name: `${stem(input.name)}-compressed.${kind}`,
        mime: MIME[kind],
        bytes: outBytes,
      },
    ],
    notes,
    facts: {
      ...(opts.retainOutput && opts.targetBytes
        ? {
            "Target bytes": opts.targetBytes,
            "Target met": missed ? "No" : "Yes",
            "Output bytes": outBytes.length,
          }
        : {}),
      "Images optimised": useOriginal ? "0" : `${b.recoded} / ${b.images}`,
      ...(b.level.quality ? { Quality: b.level.quality } : {}),
    },
  };
}
