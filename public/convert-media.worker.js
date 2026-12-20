import createFFmpegCore from "./media-core/ffmpeg-core.js";
import { transcode } from "./media-core/transcode.js";

// FFmpeg keeps state between runs, so every step gets a fresh instance. The 32 MB module behind
// them is fetched and compiled once, and this worker stays warm for the next file.
let compiled;
async function compile() {
  const response = await fetch("/media-core/ffmpeg-core.wasm");
  if (!response.ok) throw Error("Could not load the local media engine.");
  if (
    WebAssembly.compileStreaming &&
    response.headers.get("content-type") === "application/wasm"
  )
    return WebAssembly.compileStreaming(response);
  return WebAssembly.compile(await response.arrayBuffer());
}
function load() {
  compiled ??= compile().catch((e) => {
    compiled = undefined;
    throw e;
  });
  return compiled;
}
async function core() {
  const module = await load();
  return new Promise((resolve, reject) => {
    createFFmpegCore({
      instantiateWasm(imports, receive) {
        WebAssembly.instantiate(module, imports).then(receive).catch(reject);
        return {};
      },
    }).then(resolve, reject);
  });
}

self.onmessage = async ({ data }) => {
  try {
    await load();
    self.postMessage({ fraction: 0 });
    const bytes = await transcode(core, data.bytes, data.settings, (fraction) =>
      self.postMessage({ fraction }),
    );
    self.postMessage({ bytes }, [bytes.buffer]);
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
