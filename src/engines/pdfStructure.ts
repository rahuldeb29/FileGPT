import {
  EncryptedPDFError,
  PDFDocument,
  PDFDict,
  PDFInvalidObject,
  PDFRawStream,
  PDFArray,
  PDFRef,
  type PDFObject,
} from "pdf-lib";
import { inventory } from "./pdfAnalysis";
import { packOneBit } from "./pdfImages";
import type { Qpdf } from "./security";
import { JobFailure, jobError } from "@/core/contracts/job";

import type { EngineInput } from "./types";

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
export async function structural(bytes: Uint8Array, qpdf?: Qpdf) {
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
  for (const [ref, o] of doc.context.enumerateIndirectObjects()) {
    const small =
      o instanceof PDFRawStream && !info.duplicates.has(ref)
        ? packOneBit(o)
        : null;
    if (!small) continue;
    doc.context.assign(ref, small);
    repacked = true;
  }
  let packed = bytes;
  try {
    const candidate = await doc.save({
      useObjectStreams: true,
      updateFieldAppearances: false,
    });
    if (await consider(candidate, "Object streams", !qpdf)) packed = candidate;
  } catch {
    /* qpdf can still rewrite the original */
  }
  let failed = false;
  if (qpdf)
    try {
      const input = repacked ? packed : bytes;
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
      failed = !(await consider(data, "qpdf + Flate 9", true));
    } catch {
      failed = true;
    }
  if (best === bytes && !repacked) selected = doc;
  return { bytes: best, engine, shape, info, failed,
    document: info.sizes.images ? selected : undefined };
}
