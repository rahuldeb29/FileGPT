/**
 * PDF engine (pdf-lib). DOM-free: runs in the processing worker and in Node tests.
 * Page manipulation copies page objects (content, fonts, images, annotations) between
 * documents; nothing is rasterised.
 */
import {
  DOC_PRESETS,
  PDF_LADDER,
  PDF_STRONGEST,
  searchLevels,
  type CompressLevel,
} from "@/core/compress/levels";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  StandardFonts,
  degrees,
  rgb,
} from "pdf-lib";
import { JobFailure, jobError } from "@/core/contracts/job";
import { parsePages, parseRanges } from "@/core/docs/pages";
import { structural, geometry, loadPdf } from "./pdfStructure";
import { inParallel } from "./parallel";
import type { Qpdf } from "./security";
import {
  pageImages,
  readImage,
  shrinkMask,
  type Raster,
  type Skipped,
} from "./pdfImages";
import {
  stem,
  type EngineInput,
  type EngineOutput,
  type EngineResult,
  type Progress,
} from "./types";

const PDF_MIME = "application/pdf";
const noop: Progress = () => {};

export { loadPdf };

async function save(doc: PDFDocument): Promise<Uint8Array> {
  return doc.save({ useObjectStreams: true });
}

const pdfOut = (name: string, bytes: Uint8Array): EngineOutput => ({
  name,
  mime: PDF_MIME,
  bytes,
});
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * One entry of a page plan: page `page` (0-based) of input `file`, rotated by `rotate` more
 * degrees; or, when `blank` is set, a new empty page of that size in points (file/page ignored).
 */
export interface PagePlanEntry {
  readonly file: number;
  readonly page: number;
  readonly rotate: number;
  readonly blank?:
    { readonly width: number; readonly height: number } | undefined;
}

/**
 * Document-level features that page copying can't carry into a new PDF. Reported so a merge
 * never silently claims full preservation.
 */
export function documentFeatureWarnings(
  docs: readonly PDFDocument[],
  names: readonly string[],
): string[] {
  const found = new Map<string, string[]>();
  const add = (feature: string, name: string) =>
    found.set(feature, [...(found.get(feature) ?? []), name]);
  docs.forEach((d, i) => {
    const name = `"${names[i]}"`;
    const cat = d.catalog;
    const form = cat.lookup(PDFName.of("AcroForm"));
    if (form instanceof PDFDict) {
      const fields = form.lookup(PDFName.of("Fields"));
      const sigFlags = form.lookup(PDFName.of("SigFlags"));
      if (sigFlags instanceof PDFNumber && sigFlags.asNumber() > 0)
        add(
          "digital signatures (any signature is invalidated by rebuilding the file)",
          name,
        );
      if (fields instanceof PDFArray && fields.size() > 0)
        add(
          "fillable form fields (their widgets may remain visible, but they are no longer a working form)",
          name,
        );
    }
    if (cat.lookup(PDFName.of("Outlines")) instanceof PDFDict)
      add("bookmarks", name);
    const names_ = cat.lookup(PDFName.of("Names"));
    if (names_ instanceof PDFDict && names_.lookup(PDFName.of("EmbeddedFiles")))
      add("embedded file attachments", name);
    if (cat.lookup(PDFName.of("StructTreeRoot")))
      add("accessibility tags (reading order and structure)", name);
  });
  const out = [...found].map(
    ([feature, files]) =>
      `Not carried over: ${feature}, from ${files.join(", ")}.`,
  );
  out.push(
    "Document title, author and other metadata start fresh; page content, fonts, images and links on pages are kept.",
  );
  return out;
}

/** Build one PDF from a page plan. Underlies organise, extract, delete, rotate, split and merge. */
export async function buildFromPlan(
  inputs: readonly EngineInput[],
  plan: readonly PagePlanEntry[],
  progress: Progress = noop,
): Promise<Uint8Array> {
  if (plan.length === 0)
    throw new JobFailure(
      jobError("INVALID_PARAMS", "Keep at least one page.", { field: "pages" }),
    );
  return buildFromDocs(await Promise.all(inputs.map(loadPdf)), plan, progress);
}

async function buildFromDocs(
  sources: readonly PDFDocument[],
  plan: readonly PagePlanEntry[],
  progress: Progress,
): Promise<Uint8Array> {
  if (plan.length === 0)
    throw new JobFailure(
      jobError("INVALID_PARAMS", "Keep at least one page.", { field: "pages" }),
    );
  const out = await PDFDocument.create();
  for (let i = 0; i < plan.length; i++) {
    const { file, page, rotate, blank } = plan[i]!;
    if (blank) {
      const p = out.addPage([blank.width, blank.height]);
      if (rotate % 360 !== 0)
        p.setRotation(degrees(((rotate % 360) + 360) % 360));
      progress((i + 1) / plan.length, `Page ${i + 1} of ${plan.length}`);
      continue;
    }
    const src = sources[file];
    if (!src || page < 0 || page >= src.getPageCount()) {
      throw new JobFailure(
        jobError(
          "INVALID_PARAMS",
          `Page ${page + 1} of file ${file + 1} doesn't exist.`,
          { field: "pages" },
        ),
      );
    }
    const [copied] = await out.copyPages(src, [page]);
    const p = out.addPage(copied!);
    if (rotate % 360 !== 0)
      p.setRotation(
        degrees((((p.getRotation().angle + rotate) % 360) + 360) % 360),
      );
    progress((i + 1) / plan.length, `Page ${i + 1} of ${plan.length}`);
  }
  return save(out);
}

export async function mergePdfs(
  inputs: readonly EngineInput[],
  progress: Progress = noop,
): Promise<EngineResult> {
  if (inputs.length < 2)
    throw new JobFailure(
      jobError("INVALID_PARAMS", "Add at least two PDFs to merge."),
    );
  const docs = await Promise.all(inputs.map(loadPdf));
  const plan = docs.flatMap((d, file) =>
    d.getPageIndices().map((page) => ({ file, page, rotate: 0 })),
  );
  const bytes = await buildFromDocs(docs, plan, progress);
  return {
    outputs: [pdfOut(`${stem(inputs[0]!.name)}-merged.pdf`, bytes)],
    notes: [
      `Merged ${plural(inputs.length, "file")}, ${plural(plan.length, "page")}, in the order shown.`,
      ...documentFeatureWarnings(
        docs,
        inputs.map((i) => i.name),
      ),
    ],
    facts: { Pages: plan.length, Files: inputs.length },
  };
}

export type SplitMode = "ranges" | "every" | "each";

export async function splitPdf(
  input: EngineInput,
  mode: SplitMode,
  ranges: string,
  every: number,
  progress: Progress = noop,
): Promise<EngineResult> {
  const doc = await loadPdf(input);
  const total = doc.getPageCount();
  let groups: number[][];
  if (mode === "each") groups = doc.getPageIndices().map((p) => [p]);
  else if (mode === "every") {
    const n = Math.max(1, Math.floor(every));
    groups = [];
    for (let i = 0; i < total; i += n)
      groups.push(
        Array.from({ length: Math.min(n, total - i) }, (_, k) => i + k),
      );
  } else groups = parseRanges(ranges, total);
  const base = stem(input.name);
  const outputs: EngineOutput[] = [];
  for (let g = 0; g < groups.length; g++) {
    const pages = groups[g]!;
    const bytes = await buildFromPlan(
      [input],
      pages.map((page) => ({ file: 0, page, rotate: 0 })),
    );
    const label =
      pages.length === 1
        ? `p${pages[0]! + 1}`
        : `p${pages[0]! + 1}-${pages[pages.length - 1]! + 1}`;
    outputs.push(pdfOut(`${base}-${label}.pdf`, bytes));
    progress((g + 1) / groups.length, `File ${g + 1} of ${groups.length}`);
  }
  return {
    outputs,
    notes: [
      `Split ${plural(total, "page")} into ${plural(outputs.length, "PDF")}.`,
    ],
    facts: { "Source pages": total, Files: outputs.length },
  };
}

export async function extractPages(
  input: EngineInput,
  spec: string,
  progress: Progress = noop,
): Promise<EngineResult> {
  const doc = await loadPdf(input);
  const pages = parsePages(spec, doc.getPageCount());
  const bytes = await buildFromPlan(
    [input],
    pages.map((page) => ({ file: 0, page, rotate: 0 })),
    progress,
  );
  return {
    outputs: [pdfOut(`${stem(input.name)}-extracted.pdf`, bytes)],
    notes: [`Kept ${pages.length} of ${plural(doc.getPageCount(), "page")}.`],
    facts: { Pages: pages.length },
  };
}

export async function deletePages(
  input: EngineInput,
  spec: string,
  progress: Progress = noop,
): Promise<EngineResult> {
  const doc = await loadPdf(input);
  const total = doc.getPageCount();
  const drop = new Set(parsePages(spec, total));
  const keep = doc.getPageIndices().filter((p) => !drop.has(p));
  if (keep.length === 0)
    throw new JobFailure(
      jobError(
        "INVALID_PARAMS",
        "That would delete every page. Keep at least one.",
        { field: "pages" },
      ),
    );
  const bytes = await buildFromPlan(
    [input],
    keep.map((page) => ({ file: 0, page, rotate: 0 })),
    progress,
  );
  return {
    outputs: [pdfOut(`${stem(input.name)}-edited.pdf`, bytes)],
    notes: [`Deleted ${plural(drop.size, "page")}; ${keep.length} remain.`],
    facts: { Pages: keep.length },
  };
}

export async function rotatePages(
  input: EngineInput,
  angle: number,
  spec: string,
  progress: Progress = noop,
): Promise<EngineResult> {
  const doc = await loadPdf(input);
  const chosen = new Set(parsePages(spec, doc.getPageCount()));
  const plan = doc
    .getPageIndices()
    .map((page) => ({ file: 0, page, rotate: chosen.has(page) ? angle : 0 }));
  const bytes = await buildFromPlan([input], plan, progress);
  return {
    outputs: [pdfOut(`${stem(input.name)}-rotated.pdf`, bytes)],
    notes: [
      `Rotated ${plural(chosen.size, "page")} by ${angle}°. Rotation is lossless.`,
    ],
    facts: { Pages: plan.length },
  };
}

/** Organise / combine: an explicit plan built by the page organiser UI. */
export async function organizePdf(
  inputs: readonly EngineInput[],
  plan: readonly PagePlanEntry[],
  progress: Progress = noop,
  outName?: string,
): Promise<EngineResult> {
  const docs = await Promise.all(inputs.map(loadPdf));
  const used = new Set(plan.filter((e) => !e.blank).map((e) => e.file));
  const bytes = await buildFromDocs(docs, plan, progress);
  const blanks = plan.filter((e) => e.blank).length;
  return {
    outputs: [
      pdfOut(
        `${outName ? safeStem(outName) : `${stem(inputs[0]!.name)}-organized`}.pdf`,
        bytes,
      ),
    ],
    notes: [
      `Built a ${plan.length}-page PDF from ${plural(used.size, "file")}${blanks ? ` with ${plural(blanks, "blank page")}` : ""}. Pages are copied, not re-rendered: text stays selectable.`,
      ...documentFeatureWarnings(
        docs.filter((_, i) => used.has(i)),
        inputs.filter((_, i) => used.has(i)).map((i) => i.name),
      ),
    ],
    facts: { Pages: plan.length, Files: used.size },
  };
}

/** A user-chosen output file name, reduced to safe characters. */
export function safeStem(name: string): string {
  const s = name
    .replace(/\.(pdf|pptx)$/i, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .trim()
    .slice(0, 120);
  return s || "document";
}

/* ------------------------------------------------------------------ images → PDF */

export type PaperSize = "fit" | "a4" | "letter";
export type Orientation = "auto" | "portrait" | "landscape";
export interface ImagesToPdfOptions {
  readonly paper: PaperSize;
  readonly orientation: Orientation;
  readonly marginMm: number;
}
/** Converts a non-JPEG/PNG image (e.g. WebP) to PNG bytes. Injected: the worker uses canvas, tests use sharp. */
export type ToPng = (bytes: Uint8Array, mime: string) => Promise<Uint8Array>;

const PAPER: Record<Exclude<PaperSize, "fit">, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

export async function imagesToPdf(
  images: readonly (EngineInput & { kind: string })[],
  opts: ImagesToPdfOptions,
  toPng: ToPng,
  progress: Progress = noop,
): Promise<EngineResult> {
  if (images.length === 0)
    throw new JobFailure(jobError("INVALID_PARAMS", "Add at least one image."));
  const doc = await PDFDocument.create();
  const margin = Math.max(0, opts.marginMm) * (72 / 25.4);
  for (let i = 0; i < images.length; i++) {
    const img = images[i]!;
    let embedded;
    try {
      embedded =
        img.kind === "jpeg"
          ? await doc.embedJpg(img.bytes)
          : img.kind === "png"
            ? await doc.embedPng(img.bytes)
            : await doc.embedPng(await toPng(img.bytes, `image/${img.kind}`));
    } catch {
      throw new JobFailure(
        jobError(
          "DECODE_FAILED",
          `"${img.name}" couldn't be read as an image.`,
        ),
      );
    }
    const { width: iw, height: ih } = embedded;
    let pw: number;
    let ph: number;
    if (opts.paper === "fit") {
      pw = iw + 2 * margin;
      ph = ih + 2 * margin;
    } else {
      const [a, b] = PAPER[opts.paper];
      const landscape =
        opts.orientation === "landscape" ||
        (opts.orientation === "auto" && iw > ih);
      [pw, ph] = landscape ? [b, a] : [a, b];
    }
    const page = doc.addPage([pw, ph]);
    const scale = Math.min(
      (pw - 2 * margin) / iw,
      (ph - 2 * margin) / ih,
      opts.paper === "fit" ? 1 : Infinity,
    );
    const w = iw * scale;
    const h = ih * scale;
    page.drawImage(embedded, {
      x: (pw - w) / 2,
      y: (ph - h) / 2,
      width: w,
      height: h,
    });
    progress((i + 1) / images.length, `Image ${i + 1} of ${images.length}`);
  }
  const bytes = await save(doc);
  return {
    outputs: [
      pdfOut(
        images.length === 1 ? `${stem(images[0]!.name)}.pdf` : "images.pdf",
        bytes,
      ),
    ],
    notes: [
      `${plural(images.length, "image")} placed one per page.`,
      "JPEG and PNG images are embedded without re-encoding; other formats are converted to lossless PNG first.",
    ],
    facts: {
      Pages: images.length,
      Paper: opts.paper === "fit" ? "Fit to image" : opts.paper.toUpperCase(),
    },
  };
}

/* ------------------------------------------------------------------ stamping */

export type StampPosition =
  | "bottom-center"
  | "bottom-right"
  | "bottom-left"
  | "top-center"
  | "top-right"
  | "top-left";

export async function addPageNumbers(
  input: EngineInput,
  opts: {
    position: StampPosition;
    start: number;
    format: string;
    fontSize: number;
    skipFirst: boolean;
  },
): Promise<EngineResult> {
  const doc = await loadPdf(input);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const counted = pages.length - (opts.skipFirst ? 1 : 0);
  let numbered = 0;
  pages.forEach((page, i) => {
    if (opts.skipFirst && i === 0) return;
    const n = opts.start + numbered++;
    const text = opts.format
      .replaceAll("{n}", String(n))
      .replaceAll("{total}", String(counted + opts.start - 1));
    const { width, height } = page.getSize();
    const tw = font.widthOfTextAtSize(text, opts.fontSize);
    const m = 28;
    const [v, h] = opts.position.split("-") as [
      "top" | "bottom",
      "left" | "center" | "right",
    ];
    const x =
      h === "left" ? m : h === "right" ? width - m - tw : (width - tw) / 2;
    const y = v === "top" ? height - m - opts.fontSize : m;
    page.drawText(text, {
      x,
      y,
      size: opts.fontSize,
      font,
      color: rgb(0.15, 0.15, 0.17),
    });
  });
  return {
    outputs: [pdfOut(`${stem(input.name)}-numbered.pdf`, await save(doc))],
    notes: [
      `Numbered ${numbered} of ${plural(pages.length, "page")}. Numbers are added as new text; existing content is untouched.`,
    ],
    facts: { Pages: pages.length },
  };
}

export async function addWatermark(
  input: EngineInput,
  opts: { text: string; opacity: number; fontSize: number; diagonal: boolean },
): Promise<EngineResult> {
  const text = opts.text.trim();
  if (!text)
    throw new JobFailure(
      jobError("INVALID_PARAMS", "Enter the watermark text.", {
        field: "text",
      }),
    );
  const doc = await loadPdf(input);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    const tw = font.widthOfTextAtSize(text, opts.fontSize);
    const angle = opts.diagonal ? Math.atan2(height, width) : 0;
    const x =
      width / 2 -
      (Math.cos(angle) * tw) / 2 +
      (Math.sin(angle) * opts.fontSize) / 3;
    const y =
      height / 2 -
      (Math.sin(angle) * tw) / 2 -
      (Math.cos(angle) * opts.fontSize) / 3;
    page.drawText(text, {
      x,
      y,
      size: opts.fontSize,
      font,
      color: rgb(0.75, 0.1, 0.1),
      opacity: opts.opacity / 100,
      rotate: degrees((angle * 180) / Math.PI),
    });
  }
  return {
    outputs: [pdfOut(`${stem(input.name)}-watermarked.pdf`, await save(doc))],
    notes: [
      "The watermark is a visible text overlay on every page. It is not a security measure: PDF editors can remove it.",
    ],
    facts: { Pages: doc.getPageCount() },
  };
}

/* ------------------------------------------------------------------ metadata */

const INFO_KEYS = [
  "Title",
  "Author",
  "Subject",
  "Keywords",
  "Creator",
  "Producer",
  "CreationDate",
  "ModDate",
  "Trapped",
];

export async function inspectPdfMetadata(
  input: EngineInput,
): Promise<Record<string, string>> {
  const doc = await loadPdf(input);
  const out: Record<string, string> = {};
  const get = (k: string, v: string | Date | undefined) => {
    if (v !== undefined && String(v).trim() !== "")
      out[k] = v instanceof Date ? v.toISOString() : String(v);
  };
  get("Title", doc.getTitle());
  get("Author", doc.getAuthor());
  get("Subject", doc.getSubject());
  get("Keywords", doc.getKeywords());
  get("Creator", doc.getCreator());
  get("Producer", doc.getProducer());
  try {
    get("Created", doc.getCreationDate());
    get("Modified", doc.getModificationDate());
  } catch {
    /* malformed dates are simply not reported */
  }
  if (doc.catalog.has(PDFName.of("Metadata"))) out["XMP metadata"] = "present";
  return out;
}

export async function removePdfMetadata(
  input: EngineInput,
): Promise<EngineResult> {
  const before = await inspectPdfMetadata(input);
  const doc = await loadPdf(input);
  const infoRef = doc.context.trailerInfo.Info;
  const info = infoRef ? doc.context.lookup(infoRef) : undefined;
  if (info instanceof PDFDict)
    for (const k of INFO_KEYS) info.delete(PDFName.of(k));
  doc.catalog.delete(PDFName.of("Metadata"));
  for (const page of doc.getPages()) page.node.delete(PDFName.of("Metadata"));
  const bytes = await save(doc);
  const removed = Object.keys(before);
  return {
    outputs: [pdfOut(`${stem(input.name)}-clean.pdf`, bytes)],
    notes: [
      removed.length
        ? `Removed: ${removed.map((k) => `${k} (${before[k]})`).join("; ")}.`
        : "The document had no document-level metadata to remove.",
      "Page content is unchanged. Text printed on the pages themselves is not metadata and is not removed.",
    ],
    facts: { "Fields removed": removed.length, Pages: doc.getPageCount() },
  };
}

/* ------------------------------------------------------------------ compression */

/** Re-encode JPEG bytes. Injected: the worker uses canvas + MozJPEG, tests use sharp. Null = skip. */
export type JpegRecoder = (
  bytes: Uint8Array,
  quality: number,
  maxDim: number | null,
  raw?: { width: number; height: number; channels: 1 | 3 },
) => Promise<{ bytes: Uint8Array; width: number; height: number } | null>;
/** About how many bytes `JpegRecoder` would return, measured on part of the picture. */
export type JpegSampler = (
  bytes: Uint8Array,
  quality: number,
  maxDim: number | null,
  raw: Parameters<JpegRecoder>[3],
  /** How many of the picture's own pixels to look at. */
  pixels: number,
) => Promise<number | null>;
/** Pixels being encoded at the same time. Keeps many large pictures from filling the memory. */
const PIXELS_AT_ONCE = 24_000_000;

export type { CompressLevel } from "@/core/compress/levels";

/** Work shared by every trial on one document, so no picture is decoded twice. */
interface Session {
  base: Awaited<ReturnType<typeof structural>>;
  doc?: Awaited<ReturnType<typeof loadPdf>>;
  images?: ReturnType<typeof pageImages>;
  rasters: Map<PDFRef, Raster | Skipped>;
  held: number;
}
const RASTER_CACHE = 128 * 1024 * 1024;
/** Above this, a picture is always sampled down so a phone can decode it. */
const FULL_PIXELS = 16_000_000;

/**
 * Estimates and the compression that follows them read the same document, so its structure and
 * decoded pictures are kept as long as the caller keeps the file.
 */
const sessions = new WeakMap<
  Uint8Array,
  { qpdf?: Qpdf; session: Promise<Session> }
>();
function openSession(input: EngineInput, qpdf?: Qpdf): Promise<Session> {
  const known = sessions.get(input.bytes);
  if (known && known.qpdf === qpdf) return known.session;
  const session = structural(input.bytes, qpdf).then((base): Session => ({
    base,
    rasters: new Map(),
    held: 0,
  }));
  sessions.set(input.bytes, { qpdf, session });
  session.catch(() => sessions.delete(input.bytes));
  return session;
}
async function sessionDoc(session: Session, input: EngineInput) {
  const doc = (session.doc ??= await loadPdf({
    ...input,
    bytes: session.base.bytes,
  }));
  session.images ??= pageImages(doc);
  return { doc, images: session.images };
}
function rasterFor(session: Session, ref: PDFRef, stream: PDFRawStream) {
  const known = session.rasters.get(ref);
  if (known) return known;
  const read = readImage(stream);
  const cost = "skip" in read || !read.raw ? 0 : read.data.length;
  if (session.held + cost <= RASTER_CACHE) {
    session.held += cost;
    session.rasters.set(ref, read);
  }
  return read;
}

const sizeOf = (image: PDFRawStream, key: "Width" | "Height") => {
  const v = image.dict.lookup(PDFName.of(key));
  return v instanceof PDFNumber ? v.asNumber() : 0;
};

/** The side limit for one picture: what the level says, or less for very large pictures. */
function sideLimit(
  { width, height }: { width: number; height: number },
  maxDim: number | null,
) {
  const pixels = width * height;
  if (pixels <= FULL_PIXELS) return maxDim;
  const roomy = Math.floor(
    Math.max(width, height) * Math.sqrt(FULL_PIXELS / pixels),
  );
  return maxDim === null || maxDim > roomy ? roomy : maxDim;
}

export async function compressOnce(
  input: EngineInput,
  level: CompressLevel,
  recode: JpegRecoder,
  qpdf?: Qpdf,
  {
    shared,
    parallel = 1,
    done,
  }: {
    shared?: Session;
    /** Pictures encoded at the same time. */
    parallel?: number;
    done?: (share: number) => void;
  } = {},
) {
  const session = shared ?? (await openSession(input, qpdf));
  const { base } = session;
  const unchanged = {
    bytes: base.bytes,
    images: 0,
    recoded: 0,
    resized: 0,
    cmyk: 0,
    skipped: {} as Record<string, number>,
  };
  const { quality } = level;
  if (quality === null || !base.info.sizes.images) return unchanged;
  const { doc, images: found } = await sessionDoc(session, input);
  // All trials start from the same native resources, never a previous lossy pass.
  const originals = new Map<PDFRef, PDFRawStream>();
  const swap = (ref: PDFRef, from: PDFRawStream, to: PDFRawStream) => {
    if (!originals.has(ref)) originals.set(ref, from);
    doc.context.assign(ref, to);
  };
  const skipped: Record<string, number> = {};
  try {
    let images = 0,
      recoded = 0,
      resized = 0,
      cmyk = 0;
    let finished = 0;
    const pixels = ([, obj]: (typeof found)[number]) =>
      sizeOf(obj, "Width") * sizeOf(obj, "Height");
    const encodeOne = async ([ref, obj]: (typeof found)[number]) => {
      const raster = rasterFor(session, ref, obj);
      if ("skip" in raster) {
        skipped[raster.skip] = (skipped[raster.skip] ?? 0) + 1;
        return;
      }
      images++;
      const { width, height, channels, raw } = raster;
      const maxDim = sideLimit(raster, level.maxDim);
      let result;
      try {
        result = await recode(
          raster.data,
          quality,
          maxDim,
          raw ? { width, height, channels } : undefined,
        );
      } catch {
        skipped.unreadable = (skipped.unreadable ?? 0) + 1;
        return;
      }
      if (!result || result.bytes.length >= obj.contents.length * 0.95) return;
      const dict = obj.dict.clone(doc.context);
      dict.set(PDFName.of("Width"), PDFNumber.of(result.width));
      dict.set(PDFName.of("Height"), PDFNumber.of(result.height));
      dict.set(PDFName.of("ColorSpace"), raster.space);
      dict.set(PDFName.of("BitsPerComponent"), PDFNumber.of(8));
      dict.set(PDFName.of("Filter"), PDFName.of("DCTDecode"));
      for (const k of ["DecodeParms", "DP", "Decode", "Intent"])
        dict.delete(PDFName.of(k));
      swap(ref, obj, PDFRawStream.of(dict, result.bytes));
      recoded++;
      if (result.width < width) resized++;
      if (raster.cmyk) cmyk++;
      const maskRef = obj.dict.get(PDFName.of("SMask"));
      const mask = obj.dict.lookup(PDFName.of("SMask"));
      if (maskRef instanceof PDFRef && mask instanceof PDFRawStream) {
        const small = shrinkMask(
          doc,
          mask,
          Math.max(result.width, result.height),
        );
        if (small) swap(maskRef, mask, small);
      }
    };
    await inParallel(
      found,
      { limit: parallel, capacity: PIXELS_AT_ONCE, weight: pixels },
      async (item) => {
        await encodeOne(item);
        done?.(++finished / found.length);
      },
    );
    if (!recoded) return { ...unchanged, images, skipped };
    const bytes = await doc.save({
      useObjectStreams: true,
      updateFieldAppearances: false,
    });
    if (
      bytes.length >= base.bytes.length ||
      geometry(await loadPdf({ ...input, bytes })) !== base.shape
    )
      return { ...unchanged, images, skipped };
    return { bytes, images, recoded, resized, cmyk, skipped };
  } finally {
    for (const [ref, obj] of originals) doc.context.assign(ref, obj);
  }
}

/** Typical bits per pixel of a photo at a JPEG quality. Only guides which trial runs next. */
const bitsPerPixel = (q: number) => 0.16 + 0.1 * Math.exp(q / 31);

/** Predicts trial sizes from the pictures in the file and corrects itself with every trial. */
async function predictor(session: Session, input: EngineInput) {
  const { images } = await sessionDoc(session, input);
  const pictures: { bytes: number; pixels: number; side: number }[] = [];
  for (const [ref, stream] of images) {
    const raster = rasterFor(session, ref, stream);
    if ("skip" in raster) continue;
    pictures.push({
      bytes: stream.contents.length,
      pixels: raster.width * raster.height,
      side: Math.max(raster.width, raster.height),
    });
  }
  const rest =
    session.base.bytes.length - pictures.reduce((n, p) => n + p.bytes, 0);
  let detail = 1;
  const sum = (level: CompressLevel, k: number) =>
    pictures.reduce((n, p) => {
      const scale = level.maxDim ? Math.min(1, level.maxDim / p.side) : 1;
      return (
        n +
        Math.min(
          p.bytes,
          (k * p.pixels * scale ** 2 * bitsPerPixel(level.quality ?? 95)) / 8,
        )
      );
    }, 0);
  return {
    rest,
    predict: (level: CompressLevel) => rest + sum(level, detail),
    learn(level: CompressLevel, bytes: number) {
      const expected = sum(level, 1);
      if (level.quality !== null && expected > 0)
        detail = Math.max(0.05, Math.min(8, (bytes - rest) / expected));
    },
  };
}

/** Pictures sampled per level. The largest ones decide the size of a document. */
const SAMPLED = 24;

/**
 * Like `predictor`, but measured: part of every large picture is really encoded at the level
 * asked about. Each full trial afterwards corrects what the samples leave out.
 */
async function sampler(
  session: Session,
  input: EngineInput,
  sample: JpegSampler,
  parallel: number,
) {
  const { images } = await sessionDoc(session, input);
  const pictures: {
    raster: Raster;
    bytes: number;
    pixels: number;
    side: number;
  }[] = [];
  for (const [ref, stream] of images) {
    const raster = rasterFor(session, ref, stream);
    if ("skip" in raster) continue;
    pictures.push({
      raster,
      bytes: stream.contents.length,
      pixels: raster.width * raster.height,
      side: Math.max(raster.width, raster.height),
    });
  }
  pictures.sort((a, b) => b.bytes - a.bytes);
  const total = pictures.reduce((n, p) => n + p.bytes, 0);
  const rest = session.base.bytes.length - total;
  const formula = (p: (typeof pictures)[number], level: CompressLevel) => {
    const scale = level.maxDim ? Math.min(1, level.maxDim / p.side) : 1;
    return (p.pixels * scale ** 2 * bitsPerPixel(level.quality ?? 95)) / 8;
  };
  const chosen = pictures.slice(0, SAMPLED);
  // Many pictures even out each other's errors, so each one needs a smaller part.
  const pixels = Math.round(
    Math.max(60_000, Math.min(500_000, 1_600_000 / (chosen.length || 1))),
  );
  return {
    rest,
    any: pictures.length > 0,
    /** Bytes all pictures would take at this level, before any correction. */
    async measure(level: CompressLevel): Promise<number> {
      const sizes: number[] = [];
      let measured = 0,
        guessed = 0;
      await inParallel(
        chosen.map((p, i) => ({ p, i })),
        { limit: parallel, capacity: Infinity, weight: () => 1 },
        async ({ p, i }) => {
          const { width, height, channels, raw, data } = p.raster;
          const n = await sample(
            data,
            level.quality!,
            sideLimit(p.raster, level.maxDim),
            raw ? { width, height, channels } : undefined,
            pixels,
          ).catch(() => null);
          if (n !== null) {
            measured += n;
            guessed += formula(p, level);
          }
          sizes[i] = Math.min(p.bytes, n ?? p.bytes);
        },
      );
      const ratio = guessed ? measured / guessed : 1;
      return (
        sizes.reduce((sum, n) => sum + n, 0) +
        pictures
          .slice(SAMPLED)
          .reduce((n, p) => n + Math.min(p.bytes, ratio * formula(p, level)), 0)
      );
    },
  };
}

/** A point on the ladder. 2.5 is halfway between the second and the third step. */
function levelAt(ladder: readonly CompressLevel[], at: number): CompressLevel {
  const i = Math.min(ladder.length - 1, Math.floor(at));
  return i === at
    ? ladder[i]!
    : interpolateLevel(ladder[i + 1]!, ladder[i]!, 1 - (at - i));
}

/**
 * Finds the gentlest level that fits. Samples describe how size changes along the ladder, a full
 * trial confirms the choice, and its real size corrects the samples for the next aim. Usually one
 * or two full trials instead of four to six. Null = nothing on the ladder is likely to fit.
 */
async function aimForTarget<T extends { bytes: Uint8Array; recoded: number }>(
  target: number,
  model: Awaited<ReturnType<typeof sampler>>,
  trial: (level: CompressLevel) => Promise<T>,
  adjust: (level: CompressLevel) => CompressLevel,
  effort: import("@/core/compress/targetSize").Effort,
): Promise<T | null> {
  const end = LADDER.length - 1;
  const passes = effort === "maximum" ? 5 : effort === "fast" ? 2 : 3;
  const enough = target * (effort === "maximum" ? 0.985 : 0.88);
  /** Sampled sizes by place on the ladder. They stay valid when the aim changes. */
  const curve = new Map<number, number>();
  const known = new Map<string, number>();
  const at = (place: number) => adjust(levelAt(LADDER, place));
  // Neighbouring places can round to the same level, which is measured once.
  const same = (a: number, b: number) =>
    JSON.stringify(at(a)) === JSON.stringify(at(b));
  const sampled = async (place: number) => {
    const key = JSON.stringify(at(place));
    const size =
      curve.get(place) ??
      known.get(key) ??
      Math.max(1, await model.measure(at(place)));
    known.set(key, size);
    curve.set(place, size);
    return size;
  };
  /** The gentlest place whose sampled size is at most `goal`. Null = there is none. */
  const place = async (goal: number, from: number): Promise<number | null> => {
    // From the middle outwards: the gentlest levels take longest to sample and rarely fit.
    let found = Math.max(from, START);
    if ((await sampled(found)) > goal) {
      found = end;
      if ((await sampled(end)) > goal) return null;
    } else
      while (found > from) {
        const gentler = Math.max(from, Math.ceil(found) - 1);
        if ((await sampled(gentler)) > goal) break;
        found = gentler;
      }
    if (found === from) return from;
    for (let i = 0; i < 6; i++) {
      const spots = [...curve.keys()].sort((a, b) => a - b);
      const over = spots.filter((at) => at >= from && curve.get(at)! > goal);
      const lo = Math.max(from, ...over);
      found = Math.min(...spots.filter((at) => at > lo));
      const size = curve.get(found)!;
      if (size > goal * 0.95 || found - lo < 0.08) break;
      // Sizes fall roughly evenly on a log scale, so aim there instead of halving.
      const above = Math.log(curve.get(lo)!);
      const share = (above - Math.log(goal * 0.98)) / (above - Math.log(size));
      const next = lo + (found - lo) * Math.max(0.1, Math.min(0.9, share));
      // Whole steps can be reused by later aims, but one that is known already adds nothing.
      const step = Math.round(next);
      const spot = found - lo > 1.5 && !curve.has(step) ? step : next;
      if (same(spot, lo) || same(spot, found)) break;
      await sampled(spot);
    }
    return found;
  };
  let best: T | null = null;
  let trust = 1,
    margin = 0.95,
    from = 1;
  let last: number | null = null;
  for (let pass = 0; pass < passes; pass++) {
    const goal = (target * margin - model.rest) / trust;
    let next = goal > 0 ? await place(goal, from) : null;
    if (next === null) {
      // The strongest level is worth one try when the samples say it only just misses.
      if (best || (await sampled(end)) > goal * 1.15) break;
      next = end;
    }
    if (last !== null) {
      // After a miss, move on until the level is really another one.
      while (!best && next < end && same(next, last))
        next = Math.min(end, next + 0.1);
      const now = at(next),
        before = at(last);
      const points = Math.abs((now.quality ?? 95) - (before.quality ?? 95));
      // One or two points of quality can't be seen, but cost another full pass.
      if (
        now.maxDim === before.maxDim &&
        points < (best && effort !== "maximum" ? 3 : 1)
      )
        break;
    }
    last = next;
    const result = await trial(at(next));
    const size = result.bytes.length;
    if (result.recoded)
      trust = Math.max(
        0.4,
        Math.min(2.5, (size - model.rest) / (await sampled(next))),
      );
    if (size <= target) {
      if (!best || size > best.bytes.length) best = result;
      if (effort === "fast" || next <= 1 || !result.recoded || size >= enough)
        break;
      margin = 0.97;
    } else {
      // Too big: this level is out, and the next aim keeps more distance.
      from = Math.min(end, Math.max(from, next + 0.06));
      margin = 0.95 - 0.02 * pass;
    }
  }
  return best;
}

export const PDF_PRESETS = DOC_PRESETS;
const LADDER = PDF_LADDER;
/** Where the search for a size starts: quality 75 at the original resolution. */
const START = Math.max(
  1,
  LADDER.findIndex((l) => l.quality === 75),
);
export { PDF_STRONGEST };

/** A level `t` of the way from `a` (stronger) towards `b` (gentler). */
function interpolateLevel(
  a: CompressLevel,
  b: CompressLevel,
  t: number,
): CompressLevel {
  const qa = a.quality ?? 85;
  const qb = b.quality ?? 85;
  const quality = Math.round(qa + (qb - qa) * t);
  let maxDim: number | null = null;
  if (a.maxDim !== null) {
    const db = b.maxDim ?? Math.round(a.maxDim * 1.5); // "no limit" ≈ half again larger
    maxDim = Math.round(a.maxDim + (db - a.maxDim) * t);
  }
  return { quality, maxDim };
}

export async function compressPdf(
  input: EngineInput,
  opts: {
    level?: CompressLevel;
    targetBytes?: number;
    qpdf?: Qpdf;
    downsample?: boolean;
    effort?: import("@/core/compress/targetSize").Effort;
    parallel?: number;
    sample?: JpegSampler;
  },
  recode: JpegRecoder,
  progress: Progress = noop,
): Promise<EngineResult> {
  const original = input.bytes.length;
  progress(0, "Preparing your PDF");
  const session = await openSession(input, opts.qpdf);
  const { base } = session;
  const start = Date.now();
  const target = opts.targetBytes;
  const adjust = (step: CompressLevel) =>
    opts.downsample === false ? { ...step, maxDim: null } : step;
  const model =
    target && base.info.sizes.images && base.bytes.length > target
      ? await predictor(session, input)
      : undefined;
  let attempts = 0;
  const trial = async (step: CompressLevel) => {
    const level = adjust(step);
    // Every pass covers part of what is left, by the pictures it has really finished.
    const from = 1 - 0.6 ** attempts;
    const report = (share: number) =>
      progress(
        from + 0.6 ** attempts * 0.4 * share,
        level.quality === null ? "Compressing your PDF" : "Optimizing images",
      );
    report(0);
    const r = await compressOnce(input, level, recode, opts.qpdf, {
      shared: session,
      parallel: opts.parallel,
      done: report,
    });
    attempts++;
    if (r.recoded) model?.learn(level, r.bytes.length);
    return {
      ...r,
      level,
      hasImages:
        level.quality === null ? base.info.sizes.images > 0 : r.images > 0,
    };
  };
  let aimed: Awaited<ReturnType<typeof trial>> | null = null;
  if (model && opts.sample) {
    const pictures = await sampler(
      session,
      input,
      opts.sample,
      opts.parallel ?? 1,
    );
    if (pictures.any)
      aimed = await aimForTarget(
        target!,
        pictures,
        trial,
        adjust,
        opts.effort ?? "balanced",
      );
  }
  const { best, index } = aimed
    ? { best: aimed, index: 0 }
    : await searchLevels(target, opts.level ?? PDF_PRESETS.balanced, trial, {
        effort: opts.effort,
        ladder: LADDER,
        predict: model && ((level) => model.predict(adjust(level))),
      });
  let b = best;
  if (target && b.bytes.length <= target && index > 1) {
    const prev = adjust(LADDER[index - 1]!);
    let lo = 0,
      hi = 1;
    const rounds =
      opts.effort === "fast" ? 0 : opts.effort === "maximum" ? 5 : 3;
    // Close enough: another full pass would not be visible.
    const enough = target * (opts.effort === "maximum" ? 0.985 : 0.94);
    // Rounding can land on a setting already encoded. Move that bound instead.
    const tested = new Map([
      [JSON.stringify(best.level), true],
      [JSON.stringify(prev), false],
    ]);
    for (
      let k = 0, guard = 0;
      k < rounds &&
      guard < 12 &&
      b.bytes.length < enough &&
      Date.now() - start < 90000;
      guard++
    ) {
      let t = (lo + hi) / 2;
      // Trust the prediction once. After a miss, halve the remaining gap.
      if (model && hi === 1) {
        // Take the gentlest mix the calibrated prediction still allows.
        for (let i = 19; i > 0; i--) {
          const at = lo + ((hi - lo) * i) / 20;
          if (
            model.predict(interpolateLevel(best.level, prev, at)) <=
            target * 0.98
          ) {
            t = at;
            break;
          }
        }
      }
      const between = interpolateLevel(best.level, prev, t);
      // One or two points of quality can't be seen, but cost another full pass.
      if (
        opts.effort !== "maximum" &&
        b.recoded &&
        b.level.maxDim === between.maxDim &&
        Math.abs((between.quality ?? 95) - (b.level.quality ?? 95)) < 3
      )
        break;
      const key = JSON.stringify(between);
      let fits = tested.get(key);
      if (fits === undefined) {
        const result = await trial(between);
        k++;
        fits = result.bytes.length <= target;
        tested.set(key, fits);
        if (fits && result.recoded && result.bytes.length > b.bytes.length)
          b = result;
      }
      if (fits) lo = t;
      else hi = t;
    }
  }
  const useOriginal = b.bytes.length >= original; // never hand back something bigger
  const outBytes = useOriginal
    ? input.bytes.slice()
    : b.bytes === base.bytes
      ? base.bytes.slice()
      : b.bytes;
  const missed =
    opts.targetBytes !== undefined && outBytes.length > opts.targetBytes;
  const notes = [
    b.recoded
      ? `${plural(b.recoded, "picture")} compressed again at quality ${b.level.quality} of 100${b.resized && b.level.maxDim ? `, at most ${b.level.maxDim.toLocaleString("en-US")} pixels on the long side` : ""}. Text and line art are unchanged.`
      : "Repacked without changing any picture.",
  ];
  if (useOriginal)
    notes.unshift(
      "No additional size reduction was found with the current preservation settings. Returning the original file.",
    );
  if (missed) {
    const kept = Object.values(b.skipped).reduce((n, v) => n + v, 0);
    notes.push(
      `This is the smallest copy found with the current settings, ${(outBytes.length - opts.targetBytes!).toLocaleString("en-US")} bytes above the requested size.` +
        (model && model.rest > opts.targetBytes!
          ? ` Text, fonts, vector graphics and unsupported images alone take about ${Math.round(model.rest / 1024).toLocaleString("en-US")} KB.`
          : "") +
        (kept
          ? ` ${plural(kept, "image")} in a format that can't be re-encoded here stayed unchanged.`
          : ""),
    );
  }
  if (b.cmyk)
    notes.push(
      `${plural(b.cmyk, "CMYK image")} converted to RGB. Keep the original for professional printing.`,
    );
  if (base.failed)
    notes.push(
      "This PDF could not be fully restructured, so a simpler repack was used.",
    );
  return {
    outputs: [pdfOut(`${stem(input.name)}-compressed.pdf`, outBytes)],
    notes,
    facts: {
      Strategy: base.engine + (b.recoded ? " + image optimization" : ""),
      "Lossless bytes": base.bytes.length,
      ...(b.recoded
        ? { "Image side limit": b.level.maxDim ?? "Original" }
        : {}),
      "Text-preserving bytes": outBytes.length,
      "Original bytes": original,
      "Output bytes": outBytes.length,
      Reduction: ((1 - outBytes.length / original) * 100).toFixed(1) + "%",
      ...(opts.targetBytes
        ? {
            "Target bytes": opts.targetBytes,
            "Target met": missed ? "No" : "Yes",
          }
        : {}),
      "Image bytes": base.info.sizes.images,
      "Font bytes": base.info.sizes.fonts,
      "Images re-encoded": `${b.recoded} / ${b.images}`,
      Attempts: attempts,
      ...(Object.keys(b.skipped).length
        ? {
            "Images kept as they are": Object.entries(b.skipped)
              .map(([reason, n]) => n + " " + reason)
              .join(", "),
          }
        : {}),
      ...(b.recoded && b.level.quality ? { Quality: b.level.quality } : {}),
    },
  };
}
