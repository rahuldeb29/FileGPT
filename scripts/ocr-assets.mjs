import { mkdirSync, copyFileSync, readdirSync } from "node:fs";
const dest = "public/ocr/";
mkdirSync(dest, { recursive: true });
copyFileSync(
  "node_modules/tesseract.js/dist/worker.min.js",
  dest + "worker.min.js",
);
for (const file of readdirSync("node_modules/tesseract.js-core")) {
  if (file.endsWith("-lstm.wasm.js"))
    copyFileSync("node_modules/tesseract.js-core/" + file, dest + file);
}
for (const lang of ["eng", "spa"]) {
  const file = lang + ".traineddata.gz";
  copyFileSync(
    "node_modules/@tesseract.js-data/" + lang + "/4.0.0_best_int/" + file,
    dest + file,
  );
}
