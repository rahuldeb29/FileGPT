import {
  EncryptedPDFError,
  PDFDocument,
  PDFDict,
  PDFInvalidObject,
  PDFRawStream,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFArray,
  PDFRef,
  type PDFObject,
} from "pdf-lib";
import { inventory } from "./pdfAnalysis";
import { packOneBit } from "./pdfImages";
import type { Qpdf } from "./security";
import { JobFailure, jobError } from "@/core/contracts/job";

import type { EngineInput } from "./types";
import type { loadPdfScan } from "@/worker/rustPdf";

const N = PDFName.of;
const scanKeys = new Set([
  "Type", "Subtype", "Width", "Height", "BitsPerComponent", "ColorSpace", "Length", "Filter",
].map(PDFName.of));

// Only opaque, uninterpolated, eight-bit DeviceRGB XObjects reached from
// resource dictionaries. No predictors, colour transforms, masks or tags.
function scanSpec(stream: PDFRawStream) {
  const d = stream.dict;
  if (stream.contents.length < 2048 || stream.contents.length > 30_000_000 ||
      d.keys().some(k => !scanKeys.has(k)) || d.get(N("Type")) !== N("XObject") ||
      d.get(N("Subtype")) !== N("Image") || d.get(N("ColorSpace")) !== N("DeviceRGB"))
    return;
  const bits = d.get(N("BitsPerComponent")), filter = d.get(N("Filter"));
  if (!(bits instanceof PDFNumber) || bits.asNumber() !== 8 ||
      (filter && filter !== N("FlateDecode"))) return;
  const w = d.get(N("Width")), h = d.get(N("Height"));
  if (!(w instanceof PDFNumber) || !(h instanceof PDFNumber)) return;
  const width = w.asNumber(), height = h.asNumber(), pixels = width * height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 128 || height < 128 ||
      pixels < 300_000 || pixels > 10_000_000) return;
  return { width, height, pixels, flate: !!filter };
}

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

export function geometry(doc: PDFDocument) {
  return JSON.stringify(
    doc
      .getPages()
      .map((p) => [
        p.getMediaBox(),
        p.getCropBox(),
        p.getRotation().angle,
        p.node.Annots()?.size() ?? 0,
      ]),
  );
}
// The caller owns the selected mutable graph. Caching happens in openSession,
// which also coordinates exclusive access to that graph between trials.
export async function structural(bytes: Uint8Array, qpdf?: Qpdf,
  loadScan: typeof loadPdfScan = async () => (await import("@/worker/rustPdf")).loadPdfScan()) {
  const doc = await loadPdf({ name: "Input PDF", bytes });
  const info = inventory(doc, bytes);
  if (info.signed)
    throw new JobFailure(
      jobError(
        "INVALID_PARAMS",
        "Rewriting this PDF would invalidate a digital signature. Choose an unsigned copy.",
      ),
    );
  const shape = geometry(doc);
  let best = bytes,
    engine = "Original";
  let selected: PDFDocument | undefined;
  async function consider(data: Uint8Array, label: string, last: boolean) {
    const check = await PDFDocument.load(data, { updateMetadata: false });
    const next = inventory(check, data);
    if (
      geometry(check) !== shape ||
      info.forms !== next.forms ||
      info.attachments !== next.attachments ||
      info.maps > next.maps
    )
      return false;
    if (data.length < best.length) {
      best = data;
      engine = label;
      // Do not retain a second parsed candidate during qpdf's own allocation.
      if (last) selected = check;
    }
    return true;
  }
  // Repoint only resources with equivalent dictionaries and identical stream bytes.
  function replace(o: PDFObject) {
    if (o instanceof PDFRawStream) replace(o.dict);
    if (o instanceof PDFDict)
      for (const [k, v] of o.entries()) {
        if (v instanceof PDFRef) {
          const r = info.duplicates.get(v);
          if (r) o.set(k, r);
        } else replace(v);
      }
    if (o instanceof PDFArray)
      o.asArray().forEach((v, i) => {
        if (v instanceof PDFRef) {
          const r = info.duplicates.get(v);
          if (r) o.set(i, r);
        } else replace(v);
      });
  }
  if (info.duplicates.size) {
    const objects = doc.context.enumerateIndirectObjects();
    for (const [, o] of objects) replace(o);
    // pdf-lib serializes even unreachable objects. Retire redundant streams
    // after rewiring dictionaries and arrays, unless opaque or indirect
    // aliases could still contain references we didn't traverse.
    if (
      !objects.some(([, o]) => o instanceof PDFInvalidObject || o instanceof PDFRef) &&
      !Object.values(doc.context.trailerInfo).some(
        (o) => o instanceof PDFRef && info.duplicates.has(o),
      )
    )
      for (const ref of info.duplicates.keys()) doc.context.delete(ref);
  }
  let repacked = info.duplicates.size > 0;
  const mixed = new Map<PDFRef, PDFRawStream>();
  let encoder: Awaited<ReturnType<typeof loadPdfScan>>;
  let remaining = 40_000_000;
  for (const [ref, o] of doc.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream) || info.duplicates.has(ref)) continue;
    let small = packOneBit(o);
    if (!small && remaining && info.scanRefs.has(ref)) {
      const scan = scanSpec(o);
      if (scan && scan.pixels <= remaining) {
        remaining -= scan.pixels;
        try {
          encoder ??= await loadScan();
          if (!encoder) remaining = 0;
          const result = encoder?.(o.contents, scan.width, scan.height, scan.flate);
          if (result) {
            const d = o.dict.clone(doc.context);
            if (result.kind === "mixed") {
              d.set(N("DecodeParms"), doc.context.obj({
                Predictor: 15, Colors: 3, Columns: scan.width, BitsPerComponent: 8,
              }));
              d.set(N("Filter"), N("FlateDecode"));
              mixed.set(ref, PDFRawStream.of(d, result.data));
              continue;
            } else {
              d.set(N("ColorSpace"), doc.context.obj([
                "Indexed", "DeviceRGB", result.high, PDFHexString.of(result.lookup),
              ]));
              d.set(N("BitsPerComponent"), PDFNumber.of(result.bits));
            }
            d.set(N("Filter"), N("FlateDecode"));
            small = PDFRawStream.of(d, result.data);
          }
        } catch {
          // A failed worker allocation or unavailable chunk cannot invalidate the PDF.
          remaining = 0;
        }
      }
    }
    if (!small) continue;
    doc.context.assign(ref, small);
    repacked = true;
  }
  let failed = false;
  async function trial(layered: boolean) {
    let packed = bytes;
    try {
      const candidate = await doc.save({
        useObjectStreams: true,
        updateFieldAppearances: false,
      });
      if (await consider(candidate, layered ? "Mixed scan + object streams" : "Object streams", !qpdf))
        packed = candidate;
    } catch {
      /* qpdf can still rewrite the original */
    }
    if (!qpdf || (layered && packed === bytes)) return;
    try {
      const input = repacked || layered ? packed : bytes;
      const data = await qpdf(
        [
          "--object-streams=generate",
          "--compress-streams=y",
          "--recompress-flate",
          "--compression-level=9",
          "/in.pdf",
          "/out.pdf",
        ],
        input,
      );
      if (!(await consider(data, layered ? "Mixed scan + qpdf + Flate 9" : "qpdf + Flate 9", true)))
        failed = true;
    } catch {
      failed = true;
    }
  }
  // Recompressing the original at Flate 9 can beat a locally shorter
  // predicted stream. Compare both complete PDFs before choosing a graph.
  await trial(false);
  if (mixed.size) {
    for (const [ref, image] of mixed) doc.context.assign(ref, image);
    selected = undefined;
    await trial(true);
  }
  if (best === bytes && !repacked && !mixed.size) selected = doc;
  return { bytes: best, engine, shape, info, failed,
    document: info.sizes.images ? selected : undefined };
}
