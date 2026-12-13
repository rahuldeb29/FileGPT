import type { Edit } from "@/engines/pdfEdit";
import { StandardFonts } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { renderPage } from "./pdfRender";

const cache = new WeakMap<Uint8Array, Map<string, Edit[]>>();
export async function scanPage(
  source: Uint8Array,
  page: number,

  signal: AbortSignal,
  doc?: PDFDocumentProxy,
  language = "eng",
  boxes: import("@/engines/pdfAnalysis").Box[] = [],
  progress?: (s: string) => void,
) {
  const saved = cache.get(source) ?? new Map<string, Edit[]>();
  cache.set(source, saved);
  const key = JSON.stringify([page, language, boxes]);
  if (saved.has(key)) return saved.get(key)!;
  const reader = doc
    ? undefined
    : await (await import("./pdfRender")).openPdf(source);
  try {
    const results = await recognize(
      doc ?? reader!.doc,
      page,
      signal,
      language,
      boxes,
      progress,
    );
    if (saved.size >= 40) saved.clear();
    saved.set(key, results);
    return results;
  } finally {
    reader?.close();
  }
}
async function recognize(
  doc: PDFDocumentProxy,
  page: number,
  signal: AbortSignal,
  language: string,
  boxes: import("@/engines/pdfAnalysis").Box[],
  progress?: (s: string) => void,
) {
  const p = await doc.getPage(page + 1),
    v = p.getViewport({ scale: 1 });
  const canvas = await renderPage(
    doc,
    page,
    Math.min(3, Math.sqrt(6500000 / (v.width * v.height))),
  );
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

  if (boxes.length) {
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const out = copy.getContext("2d")!;
    out.fillStyle = "white";
    out.fillRect(0, 0, copy.width, copy.height);
    for (const b of boxes) {
      const x = (b.x * canvas.width) / v.width,
        y = (b.y * canvas.height) / v.height,
        w = (b.width * canvas.width) / v.width,
        h = (b.height * canvas.height) / v.height;
      out.drawImage(canvas, x, y, w, h, x, y, w, h);
    }
    ctx.drawImage(copy, 0, 0);
    copy.width = 1;
  }
  progress?.("Loading local OCR engine and language data");
  const { createWorker, OEM, PSM } = await import("tesseract.js");
  signal.throwIfAborted();
  const base = location.origin + "/ocr";
  const worker = await createWorker(language, OEM.LSTM_ONLY, {
    logger: (m) =>
      progress?.(m.status + " " + Math.round(m.progress * 100) + "%"),
    workerPath: base + "/worker.min.js",
    corePath: base,
    langPath: base,
    workerBlobURL: false,
  });
  const stop = () => void worker.terminate();
  signal.addEventListener("abort", stop, { once: true });
  try {
    signal.throwIfAborted();
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    let abort: () => void = () => {};
    const cancelled = new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
    });
    const { data } = await Promise.race([
      worker.recognize(canvas, {}, { blocks: true, text: true }),
      cancelled,
    ]).finally(() => signal.removeEventListener("abort", abort));
    const sx = v.width / canvas.width,
      sy = v.height / canvas.height;
    const results: Edit[] = [];
    for (const block of data.blocks ?? [])
      for (const para of block.paragraphs)
        for (const line of para.lines)
          for (const word of line.words) {
            const { x0, x1, y0, y1 } = word.bbox;
            if (
              !word.text.trim() ||
              x1 <= x0 ||
              y1 <= y0 ||
              word.confidence < 20
            )
              continue;
            const w = x1 - x0 + 4,
              h = y1 - y0 + 4;
            const pixels = ctx.getImageData(x0 - 2, y0 - 2, w, h).data;
            const colors = new Map<number, number>();
            for (let i = 0; i < pixels.length; i += 4) {
              const color =
                pixels[i] * 65536 + pixels[i + 1] * 256 + pixels[i + 2];
              colors.set(color, (colors.get(color) ?? 0) + 1);
            }
            const ranked = [...colors].sort((a, b) => b[1] - a[1]);
            const bg = ranked[0][0],
              hex = (n: number) => "#" + n.toString(16).padStart(6, "0");
            const diff = (c: number) =>
              [0, 8, 16].reduce(
                (a, r) => a + Math.abs(((c >> r) & 255) - ((bg >> r) & 255)),
                0,
              );
            const ink = ranked.find(([n]) => diff(n) > 200)?.[0] ?? 0;
            const bold =
              ranked
                .filter(([n]) => diff(n) > 200)
                .reduce((a, b) => a + b[1], 0) /
                (w * h) >
              0.39;
            // Compare the observed ink width to local faces. OCR does not
            // identify the original font. Use style metadata only as a hint.
            const hints = word as typeof word & {
              is_italic?: boolean;
              is_serif?: boolean;
              font_name?: string;
            };
            const italic =
              hints.is_italic || /italic|oblique/i.test(hints.font_name ?? "");
            function difference(family: string) {
              ctx.font =
                (italic ? "italic " : "") +
                (bold ? "bold " : "") +
                Math.round((y1 - y0) * 1.15) +
                "px " +
                family;
              return Math.abs(ctx.measureText(word.text).width - (x1 - x0));
            }
            const serif =
              hints.is_serif ||
              difference("serif") + 1 < difference("sans-serif");
            const box = {
              x: (x0 - 1) * sx,
              y: v.height - (y1 + 1) * sy,
              width: (w - 2) * sx,
              size: (h - 2) * sy,
            };
            const size = Math.max(1, (y1 - y0) * sy * 1.15);
            results.push({
              key: "new-scan-" + results.length,
              page,
              x: x0 * sx,
              y: v.height - y1 * sy,
              width: (x1 - x0 + 1) * sx,
              size,
              font: serif
                ? italic
                  ? bold
                    ? StandardFonts.TimesRomanBoldItalic
                    : StandardFonts.TimesRomanItalic
                  : bold
                    ? StandardFonts.TimesRomanBold
                    : StandardFonts.TimesRoman
                : italic
                  ? bold
                    ? StandardFonts.HelveticaBoldOblique
                    : StandardFonts.HelveticaOblique
                  : bold
                    ? StandardFonts.HelveticaBold
                    : StandardFonts.Helvetica,
              text: word.text.trim(),
              color: hex(ink),
              cover: box,
              paper: hex(bg),
              confidence: word.confidence,
            });
          }
    return results;
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
    canvas.width = canvas.height = 1;
  }
}
