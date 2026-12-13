// Trusted local input only. No server, network, or system font installation.
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { createWorker, PSM, OEM } from "tesseract.js";
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import { pdfWord } from "../src/engines/pdfWord";
import {
  recognizeLayout,
  type Factory,
  type Scan,
} from "../src/engines/wordScan";
import { optimizeWord } from "./word-score";
import { paintResource } from "../src/engines/wordImage";
import type { LayoutDocument } from "../src/engines/wordLayout";

async function main() {
  const [file, dir, ...flags] = process.argv.slice(2);
  if (!file || !dir)
    throw Error("Provide a trusted local PDF and a new output folder.");
  const folder = resolve(dir);
  if (existsSync(folder)) throw Error("Choose a new output directory.");
  mkdirSync(folder, { recursive: true });
  const bytes = new Uint8Array(readFileSync(file));
  if (bytes.length > 80000000) throw Error("Maximum 80 MB.");
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdf.getDocument({ data: bytes.slice(), verbosity: 0 })
    .promise;
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  try {
    if (doc.numPages > 40) throw Error("Maximum 40 pages.");
    const pages = Array.from({ length: doc.numPages }, (_, i) => i);
    const signal = AbortSignal.timeout(1200000);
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
    const generate = async (
      corrections?: { dy: number; reserve: number }[],
    ) => {
      const notes: string[] = [];
      let model: LayoutDocument = { pages: [] };
      const output = await pdfWord(
        { name: basename(file), bytes },
        doc,
        pages,
        () => {},
        signal,
        {
          notes,
          corrections,
          diagnostics: (m) => {
            model = m;
          },
          decodeImage: async (i, op) => {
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
          scan: async (i, page) => {
            const saved = scans.get(i);
            if (saved) return saved;
            worker ??= await createWorker(
              flags.includes("--spa") ? "spa" : "eng",
              OEM.LSTM_ONLY,
              { langPath: resolve("public/ocr"), cacheMethod: "none" },
            );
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
                new Uint8Array(
                  (c as unknown as Canvas).toBuffer("image/jpeg", 95),
                ),
              signal,
            );
            scans.set(i, result);
            console.log(
              "Read",
              i + 1,
              result.runs.length,
              "words",
              result.grids.length,
              "grids",
            );
            return result;
          },
        },
      );
      return { model, bytes: output.bytes, notes };
    };
    for (const i of pages) {
      const c = await render(i, 2);
      writeFileSync(
        join(folder, "source-" + (i + 1) + ".png"),
        c.toBuffer("image/png"),
      );
    }
    const first = await generate();
    await worker?.terminate();
    worker = undefined;
    await optimizeWord(folder, first, generate, flags);
  } finally {
    await worker?.terminate();
    await doc.loadingTask.destroy();
  }
}
void main();
