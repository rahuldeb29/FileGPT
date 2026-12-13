import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Worker as OcrWorker } from "tesseract.js";
import type { Progress } from "@/engines/types";
import { recognizeLayout, type Scan, type ScanInput } from "@/engines/wordScan";
import { paintResource } from "@/engines/wordImage";
import { renderPage } from "./pdfRender";

const cache = new WeakMap<Uint8Array, Map<string, Scan>>();
function create(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
async function jpeg(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob>((ok, fail) =>
    canvas.toBlob(
      (b) => (b ? ok(b) : fail(Error("Cannot encode picture."))),
      "image/jpeg",
      0.94,
    ),
  );
  return new Uint8Array(await blob.arrayBuffer());
}
export function wordRecognition(
  source: Uint8Array,
  doc: PDFDocumentProxy,
  pages: number[],
  language: string,
  signal: AbortSignal,
  progress: Progress,
) {
  let worker: OcrWorker | undefined;
  const saved = cache.get(source) ?? new Map<string, Scan>();
  cache.set(source, saved);
  const stop = () => {
    void worker?.terminate();
    worker = undefined;
  };
  signal.addEventListener("abort", stop, { once: true });
  async function visual(i: number) {
    const p = await doc.getPage(i + 1),
      v = p.getViewport({ scale: 1 });
    const c = await renderPage(
      doc,
      i,
      Math.min(3, Math.sqrt(8500000 / (v.width * v.height))),
    );
    try {
      return {
        x: 0,
        y: 0,
        width: v.width,
        height: v.height,
        bytes: await jpeg(c),
      };
    } finally {
      c.width = 1;
    }
  }
  async function scan(i: number, page: ScanInput) {
    const key = JSON.stringify([i, language, page.regions]);
    if (saved.has(key)) return saved.get(key)!;
    const { createWorker, OEM, PSM } = await import("tesseract.js");
    const base = location.origin + "/ocr";
    const report = (s: string) =>
      progress(
        (pages.indexOf(i) + 0.2) / pages.length,
        "Page " + (i + 1) + " | " + s,
      );
    signal.throwIfAborted();
    if (!worker) {
      report("Loading local OCR");
      worker = await createWorker(language, OEM.LSTM_ONLY, {
        workerPath: base + "/worker.min.js",
        corePath: base,
        langPath: base,
        workerBlobURL: false,
      });
    }
    signal.throwIfAborted();
    const c = await renderPage(
      doc,
      i,
      Math.min(3.5, Math.sqrt(7800000 / (page.width * page.height))),
    );
    try {
      report("Detecting lines and table cells");
      const result = await recognizeLayout(
        c,
        page,
        create,
        async (tile, cell, digits) => {
          signal.throwIfAborted();
          report(cell ? "Reading table cells" : "Recognizing paragraphs");
          await worker!.setParameters({
            tessedit_pageseg_mode: digits
              ? PSM.SINGLE_WORD
              : cell
                ? PSM.SINGLE_BLOCK
                : PSM.AUTO,
            tessedit_char_whitelist: digits ? "0123456789" : "",
          });
          let data = (
            await worker!.recognize(tile, {}, { blocks: true, text: true })
          ).data;
          if (!data.text.trim() && !cell) {
            await worker!.setParameters({
              tessedit_pageseg_mode: PSM.SPARSE_TEXT,
            });
            data = (
              await worker!.recognize(tile, {}, { blocks: true, text: true })
            ).data;
          }
          return data;
        },
        jpeg,
        signal,
      );
      if (saved.size >= 40) saved.clear();
      saved.set(key, result);
      return result;
    } finally {
      c.width = 1;
    }
  }
  return {
    scan,
    visual,
    async decodeImage(i: number, operator: number) {
      const c = await paintResource(doc, i, operator, create);
      if (!c) return;
      try {
        const blob = await new Promise<Blob | null>((ok) =>
          c.toBlob(ok, "image/png"),
        );
        if (blob) return new Uint8Array(await blob.arrayBuffer());
      } finally {
        c.width = 1;
      }
    },
    close() {
      signal.removeEventListener("abort", stop);
      stop();
    },
  };
}
