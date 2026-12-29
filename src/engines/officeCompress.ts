/**
 * PowerPoint, Word and Excel compression that keeps documents editable.
 *
 * Only embedded raster images and the ZIP container change:
 *   - JPEG media are re-encoded (MozJPEG) at the chosen quality, optionally capped in pixels;
 *   - PNG media are optimised losslessly (OxiPNG), or downscaled when a pixel cap applies;
 *     transparency is kept;
 *   - byte-identical media are stored once and every relationship is pointed at that copy;
 *   - XML parts are deflated at level 9 or kept compressed by the ZIP trial.
 * Text, shapes, charts, tables, formulas, masters, layouts, themes and notes are untouched.
 * Each media part keeps its name and format, so no relationship or content type changes
 * except for removed duplicates. Slides and pages are never flattened into pictures.
 */
import { JobFailure, jobError } from "@/core/contracts/job";
import { inParallel } from "./parallel";
import { mediaFingerprint, sameBytes } from "./mediaBytes";
import { formatBytes } from "@/core/limits";
import {
  contentTypeOf,
  decodeXml,
  encodeXml,
  getXml,
  readContentTypes,
  readPkg,
  relativeTarget,
  relsPathFor,
  resolveTarget,
  setXml,
  writePkg,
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

/** The compression job may only replace or remove these existing parts.
 * The session owns all other parts, including unmodified document XML. */
export interface OfficePackage {
  readonly parts: ReadonlyMap<string, Uint8Array>;
  write(parts: Pkg): Uint8Array;
}

/** Picture bytes being encoded at the same time. Keeps memory in check on photo-heavy files. */
const BYTES_AT_ONCE = 12_000_000;

export interface OfficeImageCodec {
  openOfficeZip?(bytes: Uint8Array): Promise<OfficePackage | Record<string, Uint8Array> | undefined>;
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

// Length is free and usually unique. Hash only equal-length candidates,
// then require byte equality. Keep all part names until relationship repair.
function mediaGroups(pkg: Pkg, dir: string) {
  const bySize = new Map<number, string[]>();
  for (const [name, bytes] of pkg) {
    if (!name.startsWith(dir) || name.endsWith(".rels")) continue;
    const bucket = bySize.get(bytes.length);
    if (bucket) bucket.push(name);
    else bySize.set(bytes.length, [name]);
  }
  const groups: string[][] = [];
  for (const names of bySize.values()) {
    if (names.length === 1) {
      groups.push(names);
      continue;
    }
    const byHash = new Map<string, string[][]>();
    for (const name of names) {
      const bytes = pkg.get(name)!;
      const hash = mediaFingerprint(bytes);
      const candidates = byHash.get(hash) ?? [];
      const match = candidates.find((group) =>
        sameBytes(pkg.get(group[0]!)!, bytes),
      );
      if (match) {
        match.push(name);
        // Keep one immutable source buffer even when distinct part names are required.
        pkg.set(name, pkg.get(match[0]!)!);
      }
      else {
        const group = [name];
        candidates.push(group);
        byHash.set(hash, candidates);
        groups.push(group);
      }
    }
  }
  return groups;
}

/** Source part of a .rels file: ppt/slides/_rels/slide1.xml.rels → ppt/slides/slide1.xml. */
function sourceOfRels(relsPath: string): string | null {
  const m = /^(.*?)_rels\/([^/]+)\.rels$/.exec(relsPath);
  if (!m) return null;
  return `${m[1]}${m[2]}`;
}

/** Stores byte-identical media once. Returns how many duplicate parts were removed. */
function dedupeMedia(pkg: Pkg, groups: string[][]): number {
  if (!groups.some((names) => names.length > 1)) return 0;
  const ct = readContentTypes(pkg);
  // The shared content-type reader only recognizes plain double-quoted
  // overrides. Any explicit PartName must survive, including prefixed
  // elements, single quotes and numeric entities.
  const protectedParts = new Set<string>();
  const types = getXml(pkg, "[Content_Types].xml") ?? "";
  for (const match of types.matchAll(/\sPartName\s*=\s*(["'])(.*?)\1/g)) {
    protectedParts.add(decodeXml(match[2]!).replace(/^\//, "").toLowerCase());
  }
  const replace = new Map<string, string>();
  for (const names of groups) {
    if (names.length < 2) continue;
    const keep = new Map<string, string>();
    for (const name of names) {
      const type = contentTypeOf(ct, name);
      if (!type || protectedParts.has(name.toLowerCase()) || pkg.has(relsPathFor(name))) continue;
      const first = keep.get(type);
      if (first) replace.set(name, first);
      else keep.set(type, name);
    }
  }
  if (replace.size === 0) return 0;
  const edits = new Map<string, string>();
  for (const relsPath of [...pkg.keys()]) {
    if (!relsPath.endsWith(".rels")) continue;
    const source = relsPath === "_rels/.rels" ? "" : sourceOfRels(relsPath);
    if (source === null) continue;
    // Only rewrite the internal target. Re-serializing all relationships can
    // double-escape an unrelated hyperlink or discard producer attributes.
    const xml = getXml(pkg, relsPath)!;
    // This writer emits UTF-8. A UTF-16 relationship could still point at
    // a removed part. Commit no edits until every relationship is readable.
    if (xml.includes("\0") || xml.includes("\uFFFD")) return 0;
    const next = xml.replace(/<(?:[\w.-]+:)?Relationship\b[^>]*>/g, (tag) => {
      if (/\sTargetMode\s*=\s*["']External["']/.test(tag)) return tag;
      return tag.replace(/(\sTarget\s*=\s*)(["'])(.*?)\2/, (attr, prefix, quote, target: string) => {
        const to = replace.get(resolveTarget(source, target));
        if (!to) return attr;
        const decoded = decodeXml(target);
        const fragment = decoded.indexOf("#");
        const path = relativeTarget(source, to) + (fragment < 0 ? "" : decoded.slice(fragment));
        return prefix + quote + encodeXml(path).replace(/'/g, "&apos;") + quote;
      });
    });
    if (next !== xml) edits.set(relsPath, next);
  }
  for (const [path, xml] of edits) setXml(pkg, path, xml);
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

/** Share only the prepared source. Each estimate or compression pass owns
 * its map and applies its own codec, quality and resolution to each group. */
async function prepare(input: EngineInput, kind: OfficeKind, open?: OfficeImageCodec["openOfficeZip"]) {
  const entries = await open?.(input.bytes);
  const session = entries?.parts instanceof Map ? entries as OfficePackage : undefined;
  const pkg: Pkg = session ? new Map(session.parts) :
    entries ? new Map(Object.entries(entries)) : readPkg(input.bytes, input.name);
  const groups = mediaGroups(pkg, MEDIA_DIR[kind]);
  const deduped = dedupeMedia(pkg, groups);
  const media = groups.map((names) => ({
    parts: names.filter((name) => pkg.has(name)),
    count: names.length,
  }));
  return { pkg, media, deduped, session };
}
type Prepared = Awaited<ReturnType<typeof prepare>>;
const packages = new WeakMap<Uint8Array, {
  kind: OfficeKind;
  open: OfficeImageCodec["openOfficeZip"];
  ready: Promise<Prepared>;
}>();

/** One compression pass at a fixed level. */
export async function compressOfficeOnce(
  input: EngineInput,
  kind: OfficeKind,
  level: CompressLevel,
  codec: OfficeImageCodec,
  done?: (share: number) => void,
): Promise<OfficeCompressStats> {
  const open = codec.openOfficeZip;
  let pending = packages.get(input.bytes);
  if (pending?.kind !== kind || pending.open !== open) {
    pending = { kind, open, ready: prepare(input, kind, open) };
    packages.set(input.bytes, pending);
  }
  const source = await pending.ready.catch((error) => {
    if (packages.get(input.bytes) === pending) packages.delete(input.bytes);
    throw error;
  });
  const { media, deduped, session } = source;
  const pkg = new Map(source.pkg);
  let images = 0;
  let recoded = 0;
  let resized = 0;
  const encodeOne = async ({ parts, count }: Prepared["media"][number]) => {
    const bytes = pkg.get(parts[0]!)!;
    let out: { bytes: Uint8Array; width?: number; height?: number } | null =
      null;
    if (isJpeg(bytes)) {
      images += count;
      if (level.quality === null) return; // lossless: JPEG data is never re-encoded
      out = await codec.recodeJpeg(bytes, level.quality, level.maxDim);
    } else if (isPng(bytes)) {
      images += count;
      out = await codec.optimisePng(bytes, level.maxDim);
    } else return; // EMF, WMF, GIF, TIFF, SVG, video and audio are copied as they are
    // Keep the original unless the new bytes are meaningfully smaller.
    if (out && out.bytes.length < bytes.length * 0.97) {
      for (const name of parts) pkg.set(name, out.bytes);
      recoded += count;
      if (Math.max(out.width ?? 0, out.height ?? 0) === level.maxDim)
        resized += count;
    }
  };
  let finished = 0;
  await inParallel(
    media,
    {
      limit: codec.parallel ?? 1,
      capacity: BYTES_AT_ONCE,
      weight: ({ parts }) => pkg.get(parts[0]!)!.length,
    },
    async (item) => {
      await encodeOne(item);
      done?.(++finished / media.length);
    },
  );
  return {
    bytes: session ? session.write(pkg) : writePkg(pkg, { level: 9 }),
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
