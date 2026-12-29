import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync, brotliCompressSync } from "node:zlib";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const crates = {
  image: "filegpt-wasm",
  compression: "filegpt-compression",
  mask: "filegpt-mask",
  pdf: "filegpt-pdf",
  structure: "filegpt-structure",
  history: "filegpt-history",
};
if (process.argv.includes("--build")) {
  execFileSync(
    "cargo",
    [
      "build",
      "--locked",
      "--release",
      "--target",
      "wasm32-unknown-unknown",
      ...Object.values(crates).flatMap((name) => ["-p", name]),
    ],
    { stdio: "inherit" },
  );
}
for (const [engine, crate] of Object.entries(crates)) {
  const manifest = "src/worker/rust-" + engine + ".json";
  const path = (hash) => "public/rust/" + engine + "-" + hash + ".wasm";
  if (process.argv.includes("--build")) {
    const bytes = readFileSync(
      "target/wasm32-unknown-unknown/release/" +
        crate.replaceAll("-", "_") +
        ".wasm",
    );
    const hash = digest(bytes);
    mkdirSync("public/rust", { recursive: true });
    writeFileSync(path(hash), bytes);
    writeFileSync(manifest, JSON.stringify({ hash }, null, 2) + "\n");
  }
  const { hash } = JSON.parse(readFileSync(manifest, "utf8"));
  if (!/^[a-f0-9]{64}$/.test(hash))
    throw Error("Invalid manifest for " + engine);
  const bytes = readFileSync(path(hash));
  if (digest(bytes) !== hash) throw Error("WASM hash mismatch for " + engine);
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
  if (
    api.abi_version() !== 1 ||
    (engine === "history"
      ? api.prepare(0xffffffff) === 0 ||
        api.replay() === 0 ||
        api.output_len() !== 0
      : engine === "structure"
        ? api.prepare(16384, 16384) === 0 ||
          api.execute(1, 256, 0) !== -1 ||
          api.prepare(2, 2) !== 0 ||
          api.execute(1, 256, 0) !== 1 ||
          api.output_len() === 0
        : engine === "pdf"
          ? api.prepare(0xffffffff) === 0 ||
            api.encode(0, 0, 0) === 0 ||
            api.output_len() !== 0
          : engine === "image"
            ? api.preflight(3, 2, 2, 1) !== 0 || api.preflight(0, 1, 1, 1) === 0
            : engine === "mask"
              ? !api.rgba_ptr() ||
                !api.tensor_ptr() ||
                api.matte(1) === 0 ||
                api.matte_rgba(1) === 0 ||
                api.prepare_rgb() !== 0
              : api.prepare(0xffffffff) === 0 ||
                api.execute(2, 0, 6) === 0 ||
                api.zip_open() >= 0 ||
                api.office_start() === 0 ||
                api.zip_extract(0) === 0 ||
                api.output_len() !== 0)
  )
    throw Error("ABI mismatch for " + engine);
  console.log({
    engine,
    bytes: bytes.length,
    gzip: gzipSync(bytes).length,
    brotli: brotliCompressSync(bytes).length,
  });
}
