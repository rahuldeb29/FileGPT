import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";
mkdirSync("public/media-core", { recursive: true });
for (const file of ["ffmpeg-core.js", "ffmpeg-core.wasm"])
  copyFileSync(
    "node_modules/@ffmpeg/core/dist/esm/" + file,
    "public/media-core/" + file,
  );
const source = readFileSync("src/engines/transcode.ts", "utf8");
const result = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
  },
});
writeFileSync("public/media-core/transcode.js", result.outputText);
