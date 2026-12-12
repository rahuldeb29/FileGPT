import { PDFDocument } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Progress, EngineInput } from "@/engines/types";
import { stem } from "@/engines/types";
import { layerWriter } from "@/engines/ocrLayer";
import { renderPage } from "./pdfRender";
export async function recognize(
  input: EngineInput,
  reader: PDFDocumentProxy,
  pages: number[],
  language: string,
  progress: Progress,
  signal: AbortSignal,
) {
  if (pages.length > 40) throw Error("Choose up to 40 pages per OCR job.");
  const doc = await PDFDocument.load(input.bytes, { updateMetadata: false });
  const add = layerWriter(doc);
  const { createWorker, OEM } = await import("tesseract.js");
  let position = 0;
  let count = 0;
  const parts: string[] = [];
  signal.throwIfAborted();
  progress(0.02, "Loading local recognition engine");
  const base = location.origin + "/ocr";
  const worker = await createWorker(language, OEM.LSTM_ONLY, {
    workerPath: base + "/worker.min.js",
    corePath: base,
    langPath: base,
    workerBlobURL: false,
    logger: (m) => {
      if (m.status === "recognizing text")
        progress(
          0.05 + (0.9 * (position + m.progress)) / pages.length,
          "Recognizing page " + (pages[position] + 1),
        );
    },
  });
  const stop = () => void worker.terminate();
  signal.addEventListener("abort", stop, { once: true });
  try {
    for (const [n, i] of pages.entries()) {
      position = n;
      signal.throwIfAborted();
      const page = await reader.getPage(i + 1);
      const content = await page.getTextContent();
      const native = content.items
        .map((t) => ("str" in t ? t.str : ""))
        .join(" ")
        .trim();
      if (native) {
        parts.push(native);
        continue;
      }
      const viewport = page.getViewport({ scale: 1 });
      const canvas = await renderPage(
        reader,
        i,
        Math.min(3, Math.sqrt(9000000 / (viewport.width * viewport.height))),
      );
      try {
        signal.throwIfAborted();
        const { data } = await worker.recognize(
          canvas,
          {},
          { blocks: true, text: true },
        );
        const words = (data.blocks ?? []).flatMap((b) =>
          b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)),
        );
        count += add(i, canvas.width, canvas.height, words);
        parts.push(data.text);
      } finally {
        canvas.width = canvas.height = 0;
      }
    }
    if (!count)
      throw Error(
        "No new words were detected. Pages with an existing text layer are skipped.",
      );
    const baseName = stem(input.name);
    return [
      {
        name: baseName + "-searchable.pdf",
        mime: "application/pdf",
        bytes: await doc.save(),
      },
      {
        name: baseName + "-ocr.txt",
        mime: "text/plain",
        bytes: new TextEncoder().encode(parts.join("\n\n")),
      },
    ];
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
}
