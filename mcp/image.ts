import sharp from "sharp";
import { registry } from "@/core/registry/registry";
import { searchTargetSize } from "@/core/compress/targetSize";
import type { RunInput } from "@/engines/run";
import { stem } from "@/engines/types";

export async function image(id: string, input: RunInput, raw: unknown) {
  const { kind, name, bytes } = input;
  if (kind !== "jpeg" && kind !== "png" && kind !== "webp")
    throw Error("UNSUPPORTED_FORMAT");
  const result = registry.parseParams(id, kind, raw);
  if (!result.ok) throw Error(result.error.code);
  const format = result.output;
  const p = result.params as {
    quality?: number;
    lossless?: boolean;
    optimise?: boolean;
    background?: string;
    mode?: string;
    width?: number;
    height?: number;
    scale?: number;
    targetKB?: number;
    allowResize?: boolean;
    minQuality?: number;
  };
  const img = sharp(bytes, { limitInputPixels: 40000000 }).autoOrient();
  const meta = await img.metadata();
  if (meta.format !== kind || (meta.pages ?? 1) > 1)
    throw Error("UNSUPPORTED_FORMAT");
  const { width, height } = meta.autoOrient;
  async function encode(quality: number, scale: number) {
    let out = img.clone();
    if (id === "resize") {
      const factor = Math.min(
        p.width ? p.width / width : Infinity,
        p.height ? p.height / height : Infinity,
      );
      if (
        (p.mode === "exact"
          ? p.width! * p.height!
          : width * height * factor * factor) > 40000000
      )
        throw Error("IMAGE_TOO_LARGE");
      out = out.resize(p.width, p.height, {
        fit: p.mode === "exact" ? "fill" : "inside",
      });
    } else if (scale < 1)
      out = out.resize(Math.max(1, Math.round(width * scale)));
    if (format === "jpeg")
      out = out
        .flatten({ background: p.background ?? "#ffffff" })
        .jpeg({ quality, mozjpeg: true });
    else if (format === "png")
      out = out.png({ compressionLevel: p.optimise === false ? 3 : 9 });
    else out = out.webp({ quality, lossless: p.lossless });
    const data = await out.toBuffer();
    return { bytes: Uint8Array.from(data).buffer, size: data.length };
  }
  const factor = (p.scale ?? 100) / 100;
  const encoded =
    p.mode === "target"
      ? await searchTargetSize((q, s) => encode(q, s * factor), {
          targetBytes: Math.floor(p.targetKB! * 1024),
          allowResize: !!p.allowResize,
          lossy: format !== "png",
          minQuality: p.minQuality,
        })
      : await encode(p.quality ?? 85, factor);
  if ("ok" in encoded && !encoded.ok) throw Error("TARGET_UNREACHABLE");
  const data = new Uint8Array(encoded.bytes);
  const check = sharp(data, { limitInputPixels: 40000000 });
  if ((await check.metadata()).format !== format)
    throw Error("VALIDATION_FAILED");
  await check.stats();
  return { name: stem(name) + "." + format, bytes: data };
}
