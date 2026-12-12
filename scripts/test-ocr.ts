import { PDFDocument } from "pdf-lib";
import { createWorker, OEM } from "tesseract.js";
import { layerWriter } from "@/engines/ocrLayer";
import { resolve } from "node:path";
import sharp from "sharp";
import assert from "node:assert/strict";
async function test() {
  const image = await sharp(
    Buffer.from(
      '<svg width="900" height="280" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/><text x="60" y="130" font-family="Arial" font-size="65" fill="black">Sample report 2026</text></svg>',
    ),
  )
    .png()
    .toBuffer();
  const doc = await PDFDocument.create();
  const page = doc.addPage([450, 140]);
  page.drawImage(await doc.embedPng(image), { width: 450, height: 140 });
  const worker = await createWorker("eng", OEM.LSTM_ONLY, {
    langPath: resolve("public/ocr"),
    cacheMethod: "none",
  });
  try {
    const { data } = await worker.recognize(
      image,
      {},
      { blocks: true, text: true },
    );
    const words = (data.blocks ?? []).flatMap((b) =>
      b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)),
    );
    assert.ok(layerWriter(doc)(0, 900, 280, words) >= 3);
    const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const result = await pdf.getDocument({ data: await doc.save() }).promise;
    const content = await (await result.getPage(1)).getTextContent();
    assert.ok(
      content.items.some(
        (t) =>
          "str" in t &&
          t.str.includes("Sample") &&
          Math.abs(t.transform[4] - 30) < 6,
      ),
    );
    await result.loadingTask.destroy();
    console.log("Searchable OCR words verified");
  } finally {
    await worker.terminate();
  }
}
void test();
