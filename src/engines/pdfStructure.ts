import {
  PDFDocument,
  PDFDict,
  PDFRawStream,
  PDFArray,
  PDFRef,
  type PDFObject,
} from "pdf-lib";
import { inventory } from "./pdfAnalysis";
import type { Qpdf } from "./security";
import { JobFailure, jobError } from "@/core/contracts/job";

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
async function optimize(bytes: Uint8Array, qpdf?: Qpdf) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  if (!doc.getPageCount())
    throw new JobFailure(
      jobError("CORRUPT_FILE", "This PDF contains no pages."),
    );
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
  async function consider(data: Uint8Array, label: string) {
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
    }
    return true;
  }
  // Repoint only byte-identical image/font streams with identical dictionaries.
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
  if (info.duplicates.size)
    for (const [, o] of doc.context.enumerateIndirectObjects()) replace(o);
  let packed = bytes;
  try {
    const candidate = await doc.save({
      useObjectStreams: true,
      updateFieldAppearances: false,
    });
    if (await consider(candidate, "Object streams")) packed = candidate;
  } catch {
    /* qpdf can still rewrite the original */
  }
  let failed = false;
  if (qpdf)
    try {
      const input = info.duplicates.size ? packed : bytes;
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
      failed = !(await consider(data, "qpdf + Flate 9"));
    } catch {
      failed = true;
    }
  return { bytes: best, engine, shape, info, failed };
}
const saved = new WeakMap<Uint8Array, ReturnType<typeof optimize>>();
export function structural(bytes: Uint8Array, qpdf?: Qpdf) {
  if (!qpdf) return optimize(bytes);
  if (!saved.has(bytes)) saved.set(bytes, optimize(bytes, qpdf));
  return saved.get(bytes)!;
}
