import { PDFDocument } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Progress, EngineInput } from "@/engines/types";
import { stem } from "@/engines/types";
import { layerWriter } from "@/engines/ocrLayer";
import { scanPage } from "./editOcr";
import { analyzePage } from "@/engines/pdfAnalysis";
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

  let count = 0;
  const parts: string[] = [];
  for (const [n, i] of pages.entries()) {
    signal.throwIfAborted();
    const a = await analyzePage(input.bytes, reader, i);
    if (a.runs.length) parts.push(a.runs.map((r) => r.text).join(" "));
    if (a.kind === "native" || a.kind === "mixed") continue;
    const words = await scanPage(
      input.bytes,
      i,
      signal,
      reader,
      language,
      [],
      (s) => progress(n / pages.length, s),
    );
    count += add(
      i,
      a.width,
      a.height,
      words.map((w) => ({
        text: w.text,
        bbox: {
          x0: w.x,
          x1: w.x + w.width,
          y0: a.height - w.y - w.size,
          y1: a.height - w.y,
        },
      })),
    );
    parts.push(words.map((w) => w.text).join(" "));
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
}
