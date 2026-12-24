// Trusted local input only. No server, network, or system font installation.
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import { pdfWord } from "../src/engines/pdfWord";
import { loadAsset, nodeReader } from "./word-reader";
import { optimizeWord } from "./word-score";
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
  const doc = await pdf.getDocument({
    data: bytes.slice(),
    verbosity: 0,
    fontExtraProperties: true,
  }).promise;
  const signal = AbortSignal.timeout(1200000);
  const reader = nodeReader(
    doc,
    flags.includes("--spa") ? "spa" : "eng",
    signal,
  );
  try {
    if (doc.numPages > 40) throw Error("Maximum 40 pages.");
    const pages = Array.from({ length: doc.numPages }, (_, i) => i);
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
          loadAsset,
          decodeImage: reader.decodeImage,
          scan: reader.scan,
        },
      );
      return { model, bytes: output.bytes, notes };
    };
    for (const i of pages) {
      const c = await reader.render(i, 2);
      writeFileSync(
        join(folder, "source-" + (i + 1) + ".png"),
        c.toBuffer("image/png"),
      );
    }
    const first = await generate();
    await reader.close();
    await optimizeWord(folder, first, generate, flags);
  } finally {
    await reader.close();
    await doc.loadingTask.destroy();
  }
}
void main();
