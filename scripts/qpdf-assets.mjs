import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const resolve = createRequire(import.meta.url).resolve;
mkdirSync("public/qpdf", { recursive: true });
for (const file of ["qpdf.js", "qpdf.wasm"])
  copyFileSync(
    resolve("@neslinesli93/qpdf-wasm/dist/" + file),
    "public/qpdf/" + file,
  );
