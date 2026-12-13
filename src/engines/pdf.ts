/**
 * PDF engine (pdf-lib). DOM-free: runs in the processing worker and in Node tests.
 * Page manipulation copies page objects (content, fonts, images, annotations) between
 * documents; nothing is rasterised.
 */
import {
  DOC_LADDER,
  DOC_PRESETS,
  DOC_STRONGEST,
  type CompressLevel,
} from "@/core/compress/levels";
import {
  EncryptedPDFError,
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
import { structural, geometry } from "./pdfStructure";
import type { Qpdf } from "./security";
import { unzlibSync } from "fflate";
import {
  stem,
  type EngineInput,
  type EngineOutput,
  type EngineResult,
  type Progress,
} from "./types";

const PDF_MIME = "application/pdf";
const noop: Progress = () => {};

export async function loadPdf(input: EngineInput): Promise<PDFDocument> {
  try {
    const doc = await PDFDocument.load(input.bytes, { updateMetadata: false });
    // pdf-lib parses lazily: touch the page tree now so damage surfaces as a clear error here.
    if (doc.getPageCount() < 1) throw new Error("no pages");
    return doc;
  } catch (err) {
    if (
      err instanceof EncryptedPDFError ||
      (err instanceof Error && /encrypt/i.test(err.message))
    ) {
      throw new JobFailure(
        jobError(
          "PASSWORD_PROTECTED",
          `"${input.name}" is password-protected. Remove the password first, then try again.`,
        ),
      );
    }
    throw new JobFailure(
      jobError(
        "CORRUPT_FILE",
        `"${input.name}" couldn't be read as a PDF. It may be damaged.`,
      ),
    );
  }
}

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

export type { CompressLevel } from "@/core/compress/levels";

function isRecodableImage(stream: PDFRawStream): boolean {
  const d = stream.dict;
  if (d.lookup(PDFName.of("Subtype")) !== PDFName.of("Image")) return false;
  const filter = d.lookup(PDFName.of("Filter"));
  const isDct =
    filter === PDFName.of("DCTDecode") ||
    (filter instanceof PDFArray &&
      filter.size() === 1 &&
      filter.lookup(0) === PDFName.of("DCTDecode"));
  if (
    ["Decode", "Mask", "SMask", "ImageMask", "DecodeParms", "SMaskInData"].some(
      (k) => d.has(PDFName.of(k)),
    )
  )
    return false;
  const cs = d.lookup(PDFName.of("ColorSpace"));
  return (
    (isDct ||
      (filter === PDFName.of("FlateDecode") &&
        Number(d.lookup(PDFName.of("BitsPerComponent"))) === 8)) &&
    (cs === PDFName.of("DeviceRGB") || cs === PDFName.of("DeviceGray"))
  );
}

export async function compressOnce(
  input: EngineInput,
  level: CompressLevel,
  recode: JpegRecoder,
  qpdf?: Qpdf,
) {
  const base = await structural(input.bytes, qpdf);
  const unchanged = { bytes: base.bytes, images: 0, recoded: 0 };
  if (level.quality === null || !base.info.sizes.images) return unchanged;
  const doc = await loadPdf({ ...input, bytes: base.bytes });
  let images = 0;
  let recoded = 0;
  if (level.quality !== null) {
    for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream) || !isRecodableImage(obj)) continue;
      images++;
      const width = Number(obj.dict.lookup(PDFName.of("Width"))),
        height = Number(obj.dict.lookup(PDFName.of("Height")));
      if (!(width > 0 && height > 0 && width * height <= 16000000)) continue;
      const channels =
        obj.dict.lookup(PDFName.of("ColorSpace")) === PDFName.of("DeviceGray")
          ? 1
          : 3;
      const raw =
        obj.dict.lookup(PDFName.of("Filter")) === PDFName.of("FlateDecode")
          ? { width, height, channels: channels as 1 | 3 }
          : undefined;
      let result;
      try {
        const pixels = raw
          ? unzlibSync(obj.contents, {
              out: new Uint8Array(width * height * channels + 1),
            })
          : obj.contents;
        if (raw && pixels.length !== width * height * channels) continue;
        result = await recode(pixels, level.quality, level.maxDim, raw);
      } catch {
        continue;
      }
      if (!result || result.bytes.length >= obj.contents.length * 0.95)
        continue;
      const dict = obj.dict.clone(doc.context);
      dict.set(PDFName.of("Width"), PDFNumber.of(result.width));
      dict.set(PDFName.of("Height"), PDFNumber.of(result.height));
      dict.set(PDFName.of("ColorSpace"), PDFName.of("DeviceRGB"));
      dict.set(PDFName.of("BitsPerComponent"), PDFNumber.of(8));
      dict.set(PDFName.of("Filter"), PDFName.of("DCTDecode"));
      dict.delete(PDFName.of("DecodeParms"));
      doc.context.assign(ref as PDFRef, PDFRawStream.of(dict, result.bytes));
      recoded++;
    }
  }
  if (!recoded) return { ...unchanged, images };
  const bytes = await doc.save({
    useObjectStreams: true,
    updateFieldAppearances: false,
  });
  if (
    bytes.length >= base.bytes.length ||
    geometry(await loadPdf({ ...input, bytes })) !== base.shape
  )
    return { ...unchanged, images };
  return { bytes, images, recoded };
}

export const PDF_PRESETS = DOC_PRESETS;
const LADDER = DOC_LADDER;
export const PDF_STRONGEST = DOC_STRONGEST;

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
  },
  recode: JpegRecoder,
  progress: Progress = noop,
): Promise<EngineResult> {
  const original = input.bytes.length;
  progress(0, "Checking resources and optimising streams");
  const base = await structural(input.bytes, opts.qpdf);
  const start = Date.now();
  let best: {
    bytes: Uint8Array;
    images: number;
    recoded: number;
    level: CompressLevel;
  } | null = null;
  const levels = opts.targetBytes
    ? LADDER
    : [opts.level ?? PDF_PRESETS.balanced];
  for (let i = 0; i < levels.length; i++) {
    if (i && Date.now() - start > 90000) break;
    const level =
      opts.downsample === false ? { ...levels[i], maxDim: null } : levels[i]!;
    progress(
      i / levels.length,
      level.quality === null
        ? "Optimising structure"
        : `Re-encoding images at quality ${level.quality}`,
    );
    const r = await compressOnce(input, level, recode, opts.qpdf);
    if (!best || r.bytes.length < best.bytes.length) best = { ...r, level };
    if (opts.targetBytes && r.bytes.length <= opts.targetBytes) {
      best = { ...r, level }; // gentlest ladder step that meets the target
      const prev = levels[i - 1];
      if (prev?.quality != null && level.quality !== null) {
        // The ladder is coarse: bisect between the step that was too big and this one, keeping
        // the largest result that still fits, so quality isn't thrown away needlessly.
        let lo = 0; // fraction of the way from `level` back towards `prev`
        let hi = 1;
        for (let k = 0; k < 3; k++) {
          const t = (lo + hi) / 2;
          const between = interpolateLevel(level, prev, t);
          progress(
            (i + (k + 1) / 4) / levels.length,
            `Fine-tuning at quality ${between.quality}`,
          );
          const rr = await compressOnce(input, between, recode, opts.qpdf);
          if (rr.bytes.length <= opts.targetBytes) {
            if (rr.recoded) best = { ...rr, level: between };
            lo = t;
          } else hi = t;
        }
      }
      break;
    }
    if (opts.targetBytes && level.quality !== null && r.images === 0) break; // no images to squeeze further
  }
  const b = best!;
  const useOriginal = b.bytes.length >= original; // never hand back something bigger
  const outBytes = useOriginal ? input.bytes.slice() : b.bytes;
  const missed =
    opts.targetBytes !== undefined && outBytes.length > opts.targetBytes;
  const notes = [
    b.recoded
      ? `${b.recoded} images re-encoded at quality ${b.level.quality}${b.level.maxDim ? ", longest side at most " + b.level.maxDim + "px" : ""}.`
      : "Structural trials completed without re-encoding images.",
  ];
  if (useOriginal)
    notes.unshift(
      "No additional size reduction was found with the current preservation settings. Returning the original file.",
    );
  if (missed)
    notes.push(
      "Above target. Try a larger limit or explicitly allow page rasterization in Extreme settings.",
    );
  if (base.failed)
    notes.push(
      "qpdf could not validate a rewrite. Used the remaining structural trials.",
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
      ...(b.recoded && b.level.quality ? { Quality: b.level.quality } : {}),
    },
  };
}
