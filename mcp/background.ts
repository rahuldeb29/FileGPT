import sharp from "sharp";
import { model } from "@/engines/model";
import { segmenter } from "@/engines/mask";
import type { RunInput } from "@/engines/run";
import { stem } from "@/engines/types";
export async function cutout(
  inputs: RunInput[],
  settings: { edge: string; resolution: string; background: string },
) {
  const ort = await import("onnxruntime-web");
  const engine = await segmenter(ort, await model());
  const outputs = [];
  try {
    for (const input of inputs) {
      const src = sharp(input.bytes, {
        limitInputPixels: 40000000,
      }).autoOrient();
      const rgba = await src
        .clone()
        .resize(320, 320, { fit: "fill" })
        .toColourspace("srgb")
        .ensureAlpha()
        .raw()
        .toBuffer();
      const alpha = await engine.mask(rgba, Number(settings.edge));
      const limit = Number(settings.resolution) || 16384;
      const original = await src
        .resize(limit, limit, { fit: "inside", withoutEnlargement: true })
        .png()
        .toBuffer({ resolveWithObject: true });
      const { width, height } = original.info;
      const mask = await sharp(alpha, {
        raw: { width: 320, height: 320, channels: 1 },
      })
        .resize(width, height, { fit: "fill" })
        .greyscale()
        .raw()
        .toBuffer();
      const data = await sharp(original.data).ensureAlpha().raw().toBuffer();
      for (let i = 0; i < mask.length; i++)
        data[4 * i + 3] = Math.round((data[4 * i + 3] * mask[i]) / 255);
      const result = sharp(data, { raw: { width, height, channels: 4 } });
      if (settings.background !== "transparent")
        result.flatten({ background: settings.background });
      const bytes = await result.png().toBuffer();
      if ((await sharp(bytes).metadata()).width !== width)
        throw Error("VALIDATION_FAILED");
      outputs.push({
        name: stem(input.name) + "-cutout.png",
        bytes: new Uint8Array(bytes),
      });
    }
    return outputs;
  } finally {
    await engine.release();
  }
}
