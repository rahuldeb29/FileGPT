import sharp from "sharp";
import type { Platform } from "@/engines/run";
import { qpdf } from "./qpdf";
export const nodePlatform: Platform = {
  qpdf,
  toPng: async (bytes) =>
    new Uint8Array(
      await sharp(bytes, { limitInputPixels: 40000000 }).png().toBuffer(),
    ),
  recodeJpeg: async (bytes, quality, maxDim, raw) => {
    let img = sharp(bytes, { raw, limitInputPixels: 40000000 });
    if (maxDim)
      img = img.resize({
        width: maxDim,
        height: maxDim,
        fit: "inside",
        withoutEnlargement: true,
      });
    const { data, info } = await img
      .jpeg({ quality, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return {
      bytes: new Uint8Array(data),
      width: info.width,
      height: info.height,
    };
  },
  optimisePng: async (bytes, maxDim) => {
    let img = sharp(bytes, { limitInputPixels: 40000000 });
    if (maxDim)
      img = img.resize({
        width: maxDim,
        height: maxDim,
        fit: "inside",
        withoutEnlargement: true,
      });
    const { data, info } = await img
      .png({ compressionLevel: 9, adaptiveFiltering: true })
      .toBuffer({ resolveWithObject: true });
    return {
      bytes: new Uint8Array(data),
      width: info.width,
      height: info.height,
    };
  },
  transformImage: async (bytes, kind, rotate, flip, crop) => {
    if (crop) {
      const oriented = await sharp(bytes, { limitInputPixels: 40000000 })
        .autoOrient()
        .png()
        .toBuffer();
      return new Uint8Array(
        await sharp(oriented)
          .rotate(rotate)
          .extract(crop)
          .toFormat(kind)
          .toBuffer(),
      );
    }
    let img = sharp(bytes, { limitInputPixels: 40000000 }).rotate(rotate);
    if (flip === "horizontal") img = img.flop();
    if (flip === "vertical") img = img.flip();
    return new Uint8Array(
      await img.toFormat(kind === "jpeg" ? "jpeg" : kind).toBuffer(),
    );
  },
};
