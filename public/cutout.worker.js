import * as ort from "./mask-core/ort.wasm.min.mjs";
import { segmenter, maskAsset, maskWorkspace } from "./mask-core/mask.js";
async function loadMaskPixels() {
  const response = await fetch(maskAsset);
  if (!response.ok) throw Error("Mask module unavailable");
  const { instance } = await WebAssembly.instantiateStreaming(response);
  return maskWorkspace(instance);
}
async function load() {
  ort.env.wasm.wasmPaths = location.origin + "/mask-core/";
  const response = await fetch("/models/u2netp");
  if (!response.ok)
    throw Error("Cannot load the model. Check the connection and try again.");
  const reader = response.body.getReader();
  const model = new Uint8Array(4574861);
  let offset = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    model.set(value, offset);
    offset += value.length;
    self.postMessage({
      progress: (offset / model.length) * 0.25,
      message:
        "Loading model · " + Math.round((100 * offset) / model.length) + "%",
    });
  }
  if (offset !== model.length) throw Error("Incomplete model.");
  return segmenter(ort, model);
}
let session, workspace;
self.onmessage = async ({ data: { inputs, settings, maskTrial } }) => {
  try {
    const engine = await (session ??= load());
    if (maskTrial && !workspace)
      workspace = await loadMaskPixels().catch(() => undefined);
    const outputs = [];
    // Batch totals exclude session/model startup and progress events.
    const timings = {
      decodeMs: 0,
      preprocessMs: 0,
      inferenceMs: 0,
      postprocessMs: 0,
      encodeMs: 0,
      validateMs: 0,
    };
    let total = 0;
    const small = new OffscreenCanvas(320, 320);
    const ctx = small.getContext("2d", { willReadFrequently: true });
    for (const [n, input] of inputs.entries()) {
      self.postMessage({
        progress: 0.25 + (0.7 * n) / inputs.length,
        message: "Separating image " + (n + 1) + " of " + inputs.length,
      });
      const start = performance.now();
      const image = await createImageBitmap(input);
      const decoded = performance.now();
      timings.decodeMs += decoded - start;
      let target;
      try {
        if (image.width * image.height > 40000000)
          throw Error("Choose images up to 40 MP.");
        // A transparent pixel in the next input must replace the previous one.
        ctx.globalCompositeOperation = "copy";
        ctx.drawImage(image, 0, 0, 320, 320);
        const pixels = ctx.getImageData(0, 0, 320, 320);
        let predicted;
        await engine.paint(
          pixels,
          Number(settings.edge),
          ctx,
          maskTrial ? workspace : undefined,
          (before, after) => {
            timings.preprocessMs += before - decoded;
            timings.inferenceMs += after - before;
            predicted = after;
          },
        );
        const factor = Math.min(
          1,
          (Number(settings.resolution) || 16384) /
            Math.max(image.width, image.height),
        );
        target = new OffscreenCanvas(
          Math.max(1, Math.round(image.width * factor)),
          Math.max(1, Math.round(image.height * factor)),
        );
        const out = target.getContext("2d");
        out.drawImage(image, 0, 0, target.width, target.height);
        image.close();
        out.globalCompositeOperation = "destination-in";
        out.drawImage(small, 0, 0, target.width, target.height);
        if (settings.backdrop) {
          const bg = await createImageBitmap(settings.backdrop);
          try {
            const s = Math.max(
              target.width / bg.width,
              target.height / bg.height,
            );
            out.globalCompositeOperation = "destination-over";
            out.drawImage(
              bg,
              (target.width - bg.width * s) / 2,
              (target.height - bg.height * s) / 2,
              bg.width * s,
              bg.height * s,
            );
          } finally {
            bg.close();
          }
        } else if (settings.background !== "transparent") {
          out.globalCompositeOperation = "destination-over";
          out.fillStyle = settings.background;
          out.fillRect(0, 0, target.width, target.height);
        }
        const painted = performance.now();
        timings.postprocessMs += painted - predicted;
        const blob = await target.convertToBlob({ type: "image/png" });
        const encoded = performance.now();
        timings.encodeMs += encoded - painted;
        if ((total += blob.size) > 100000000)
          throw Error("Use a smaller batch or resolution.");
        const { width, height } = target;
        // Release the full output surface before independently decoding PNG.
        target.width = 0;
        const check = await createImageBitmap(blob);
        const valid = check.width === width && check.height === height;
        check.close();
        if (!valid) throw Error("Invalid PNG.");
        outputs.push(new Uint8Array(await blob.arrayBuffer()));
        timings.validateMs += performance.now() - encoded;
      } finally {
        image.close();
        if (target?.width) target.width = 0;
      }
    }
    small.width = 0;
    self.postMessage(
      { outputs, rustMask: !!(maskTrial && workspace), timings },
      outputs.map((b) => b.buffer),
    );
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
