// Page rendering, OCR and picture decoding for the Word scripts, run in Node.
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createWorker, OEM, PSM } from "tesseract.js";
import { paintResource } from "../src/engines/wordImage";
import {
  recognizeLayout,
  type Factory,
  type Scan,
  type ScanInput,
} from "../src/engines/wordScan";

export const loadAsset = async (path: string) =>
  new Uint8Array(readFileSync(join("public", path)));

export function nodeReader(
  doc: PDFDocumentProxy,
  language: string,
  signal: AbortSignal,
) {
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  const scans = new Map<number, Scan>();
  const render = async (i: number, scale: number) => {
    const p = await doc.getPage(i + 1),
      v = p.getViewport({ scale });
    if (v.width * v.height > 10000000 || Math.max(v.width, v.height) > 12000)
      throw Error("Page too large for local review.");
    const c = createCanvas(Math.floor(v.width), Math.floor(v.height));
    await p.render({ canvas: c as unknown as HTMLCanvasElement, viewport: v })
      .promise;
    return c;
  };
  return {
    render,
    async decodeImage(i: number, op: number) {
      const tile = await paintResource(
        doc,
        i,
        op,
        createCanvas as unknown as Factory,
      );
      if (tile)
        return new Uint8Array(
          (tile as unknown as Canvas).toBuffer("image/png"),
        );
    },
    async scan(i: number, page: ScanInput) {
      const saved = scans.get(i);
      if (saved) return saved;
      worker ??= await createWorker(language, OEM.LSTM_ONLY, {
        langPath: resolve("public/ocr"),
        cacheMethod: "none",
      });
      const canvas = await render(
        i,
        Math.min(3.5, Math.sqrt(7800000 / (page.width * page.height))),
      );
      const result = await recognizeLayout(
        canvas as unknown as HTMLCanvasElement,
        page,
        createCanvas as unknown as Factory,
        async (tile, cell, digits) => {
          await worker!.setParameters({
            tessedit_pageseg_mode: digits
              ? PSM.SINGLE_WORD
              : cell
                ? PSM.SINGLE_BLOCK
                : PSM.AUTO,
            tessedit_char_whitelist: digits ? "0123456789" : "",
          });
          const data = (tile as unknown as Canvas).toBuffer("image/png");
          let output = await worker!.recognize(
            data,
            {},
            { blocks: true, text: true },
          );
          if (!cell && !output.data.text.trim()) {
            await worker!.setParameters({
              tessedit_pageseg_mode: PSM.SPARSE_TEXT,
            });
            output = await worker!.recognize(
              data,
              {},
              { blocks: true, text: true },
            );
          }
          return output.data;
        },
        async (c) =>
          new Uint8Array((c as unknown as Canvas).toBuffer("image/jpeg", 95)),
        signal,
      );
      scans.set(i, result);
      console.log("Read page", i + 1, result.runs.length, "words");
      return result;
    },
    async close() {
      await worker?.terminate();
      worker = undefined;
    },
  };
}
