import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
} from "node:fs";
import ts from "typescript";
const dist = "node_modules/onnxruntime-web/dist/";
const target = "public/mask-core/";
const { hash } = JSON.parse(readFileSync("src/worker/rust-mask.json", "utf8"));
mkdirSync(target, { recursive: true });
for (const file of readdirSync(dist)) {
  if (
    file === "ort.wasm.min.mjs" ||
    /^ort-wasm-simd-threaded\.(wasm|mjs)$/.test(file)
  )
    copyFileSync(dist + file, target + file);
}
writeFileSync(
  target + "mask.js",
  ts.transpileModule(readFileSync("src/engines/mask.ts", "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  }).outputText + '\nexport const maskAsset = "/rust/mask-' + hash + '.wasm";\n',
);
