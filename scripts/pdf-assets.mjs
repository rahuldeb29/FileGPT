// PDF.js fetches these from this site only when a document needs them: decoders for scanned
// pages, character maps for Asian text, and fonts that a PDF names without including.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
for (const folder of ["wasm", "cmaps", "standard_fonts", "iccs"]) {
  const from = `node_modules/pdfjs-dist/${folder}/`;
  const to = `public/pdf-core/${folder}/`;
  mkdirSync(to, { recursive: true });
  for (const file of readdirSync(from))
    // QuickJS runs scripts inside a PDF, which this site never does.
    if (!/quickjs/i.test(file)) copyFileSync(from + file, to + file);
}
