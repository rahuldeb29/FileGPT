import { readFileSync } from "node:fs";
import { transcode, type FFCore } from "@/engines/transcode";
import type { MediaSettings } from "@/core/docs/media";
export async function media(bytes: Uint8Array, settings: MediaSettings) {
  // The upstream single-thread WASM loader expects a worker location even when
  // handed the complete local binary. This runs only in the job process.
  if (!("self" in globalThis))
    Object.defineProperty(globalThis, "self", {
      value: { location: { href: "file:///ffmpeg-core.js" } },
    });
  const create = (await import("@ffmpeg/core")).default as (opts: {
    wasmBinary: Uint8Array;
  }) => Promise<FFCore>;
  const path = require.resolve("@ffmpeg/core").replace(/\.js$/, ".wasm");
  const wasmBinary = readFileSync(path);
  const core = () => create({ wasmBinary });
  return transcode(core, bytes, settings, () => {});
}
