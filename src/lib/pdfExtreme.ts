import { PDFDocument } from "pdf-lib";
import { missesPicture, openPdf, renderPage } from "./pdfRender";
import { inventory, pdfSource } from "@/engines/pdfAnalysis";
import { validateOutputs, type RunInput } from "@/engines/run";
import type { Progress, ValidatedResult } from "@/engines/types";
export type Settings = {
  preset: string;
  rasterize: boolean;
  dpi: number;
  grayscale: boolean;
  targetKB?: number;
  preserveText?: boolean;
  preserveLinks?: boolean;
  preserveForms?: boolean;
  preserveVectors?: boolean;
};
export async function extreme(
  input: RunInput,
  s: Settings,
  original: ValidatedResult,
  progress: Progress,
  signal: AbortSignal,
) {
  const target =
    s.preset === "custom" ? Math.max(1, Math.floor(s.targetKB! * 1024)) : 0;
  if (target && original.outputBytes <= target) return original;
  const start = Date.now(),
    info = inventory(await pdfSource(input.bytes), input.bytes);
  if (info.attachments || info.signed || info.pages > 40)
    return {
      ...original,
      notes: [
        ...original.notes,
        "Rasterization skipped for attachments, signatures or more than 40 pages.",
      ],
    };
  signal.throwIfAborted();
  const { doc, close } = await openPdf(input.bytes);
  let best = original,
    smallest = Infinity;
  const levels = [
    ...new Set([
      s.dpi,
      Math.min(110, s.dpi),
      Math.min(84, s.dpi),
      Math.min(60, s.dpi),
    ]),
  ];
  try {
    for (const [j, dpi] of levels.entries()) {
      if (Date.now() - start > 90000) break;
      const output = await PDFDocument.create();
      const quality = [0.79, 0.61, 0.44, 0.32][j];
      let total = 0;
      for (let i = 0; i < doc.numPages; i++) {
        signal.throwIfAborted();
        progress(
          0.45 + (0.53 * (j + i / doc.numPages)) / levels.length,
          "Testing " + dpi + " DPI | page " + (i + 1),
        );
        const page = await doc.getPage(i + 1),
          v = page.getViewport({ scale: 1 });
        const canvas = await renderPage(
          doc,
          i,
          Math.min(dpi / 72, Math.sqrt(9000000 / (v.width * v.height))),
        );
        try {
          // A page image without its picture would lose content that the original still has.
          if (missesPicture(canvas))
            return {
              ...original,
              notes: [
                ...original.notes,
                "The pages were not turned into images, because a picture in this PDF can't be decoded here.",
              ],
            };
          if (s.grayscale) {
            const ctx = canvas.getContext("2d")!,
              image = ctx.getImageData(0, 0, canvas.width, canvas.height),
              data = image.data;
            for (let k = 0; k < data.length; k += 4)
              data[k] =
                data[k + 1] =
                data[k + 2] =
                  0.299 * data[k] + 0.587 * data[k + 1] + 0.114 * data[k + 2];
            ctx.putImageData(image, 0, 0);
          }
          const blob = await new Promise<Blob>((ok, no) =>
            canvas.toBlob(
              (b) => (b ? ok(b) : no(Error("JPEG encoding failed"))),
              "image/jpeg",
              quality,
            ),
          );
          if ((total += blob.size) > Math.min(80000000, best.outputBytes))
            break;
          const jpg = await output.embedJpg(await blob.arrayBuffer());
          output
            .addPage([v.width, v.height])
            .drawImage(jpg, { width: v.width, height: v.height });
        } finally {
          canvas.width = canvas.height = 1;
        }
      }
      if (output.getPageCount() !== doc.numPages) continue;
      const bytes = await output.save();
      if (bytes.length >= best.outputBytes) continue;
      const result = {
        ...original,
        outputs: [{ ...original.outputs[0], bytes }],
        outputBytes: bytes.length,
      };
      const validation = await validateOutputs("pdf-compress", result);
      const check = await openPdf(bytes);
      try {
        if (check.doc.numPages !== doc.numPages) continue;
        for (let i = 0; i < doc.numPages; i++) {
          signal.throwIfAborted();
          const v = (await doc.getPage(i + 1)).getViewport({ scale: 1 }),
            w = (await check.doc.getPage(i + 1)).getViewport({ scale: 1 });
          if (
            Math.abs(v.width - w.width) + Math.abs(v.height - w.height) >
            0.05
          )
            throw Error("Page dimensions changed");
          const test = await renderPage(check.doc, i, 0.4);
          test.width = 1;
        }
      } finally {
        check.close();
      }
      smallest = bytes.length;
      best = {
        ...result,
        validation,
        notes: [
          "Rasterized pages. Selectable text, links, forms, annotations, accessibility and vector detail are lost. Check readability before use.",
          ...(target && bytes.length > target
            ? ["Above target. Try a larger limit."]
            : []),
        ],
        facts: {
          ...original.facts,
          Strategy: "Page JPEG",
          DPI: dpi,
          Quality: Math.round(quality * 100),
          Color: s.grayscale ? "Gray" : "Color",
          "Output bytes": bytes.length,
          "Raster bytes": smallest,
          "Images re-encoded": doc.numPages,
          Reduction:
            ((1 - bytes.length / input.bytes.length) * 100).toFixed(1) + "%",
          ...(target
            ? {
                "Target bytes": target,
                "Target met": bytes.length <= target ? "Yes" : "No",
              }
            : {}),
        },
      };
      if (target && bytes.length <= target) break;
    }
    signal.throwIfAborted();
    if (best === original)
      return {
        ...original,
        notes: [
          ...original.notes,
          "No smaller raster candidate was found within the trial budget.",
        ],
        durationMs: original.durationMs + Date.now() - start,
      };
    return { ...best, durationMs: original.durationMs + Date.now() - start };
  } finally {
    close();
  }
}
