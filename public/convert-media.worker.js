import createFFmpegCore from "./media-core/ffmpeg-core.js";
import { transcode } from "./media-core/transcode.js";
self.onmessage = async ({ data }) => {
  try {
    const core = () =>
      createFFmpegCore({
        mainScriptUrlOrBlob:
          "core#" +
          btoa(
            JSON.stringify({
              wasmURL: location.origin + "/media-core/ffmpeg-core.wasm",
            }),
          ),
      });
    const bytes = await transcode(core, data.bytes, data.settings, (fraction) =>
      self.postMessage({ fraction }),
    );
    self.postMessage({ bytes }, [bytes.buffer]);
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
