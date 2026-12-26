import sharp, { type JpegOptions } from "sharp";
import type { Platform } from "@/engines/run";
import {
  extrapolateFromTiles,
  mosaic,
  SAMPLE_SIDE,
  sampleCell,
  trimSquares,
} from "@/core/compress/estimate";
import { qpdf } from "./qpdf";

/** Measured size of an empty JPEG from the same encoder: headers and tables. */
const JPEG_OVERHEAD = 620;
/** MozJPEG, with or without its slow search for the best progressive scans. */
const jpeg = (quality: number, sequential = false): JpegOptions =>
  sequential
    ? {
        quality,
        progressive: false,
        trellisQuantisation: true,
        overshootDeringing: true,
        quantisationTable: 3,
      }
    : { quality, mozjpeg: true };

type Pixels = {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
};
type Sampled = {
  image: Omit<Pixels, "data">;
  part: Pixels;
  /** The part is made of squares, not the whole picture. */
  squares: boolean;
};
/** Parts of the pictures in use, so another quality doesn't decode them again. Freed with them. */
const samples = new WeakMap<Uint8Array, Promise<Sampled>>();
function opened(
  bytes: Uint8Array,
  raw: { width: number; height: number; channels: 1 | 3 } | undefined,
  budget: number,
): Promise<Sampled> {
  let entry = samples.get(bytes);
  if (!entry) {
    entry = sharp(bytes, { raw, limitInputPixels: 40000000 })
      .toColourspace("srgb")
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
      .then(({ data, info: { width, height } }) => {
        const image = { data, width, height };
        const part = mosaic(image, budget, SAMPLE_SIDE);
        return {
          image: { width, height },
          part: part ?? image,
          squares: !!part,
        };
      });
    samples.set(bytes, entry);
    entry.catch(() => samples.delete(bytes));
  }
  return entry;
}

export const nodePlatform: Platform = {
  qpdf,
  toPng: async (bytes) =>
    new Uint8Array(
      await sharp(bytes, { limitInputPixels: 40000000 }).png().toBuffer(),
    ),
  recodeJpeg: async (bytes, quality, maxDim, raw, sequential) => {
    let img = sharp(bytes, { raw, limitInputPixels: 40000000 });
    if (maxDim)
      img = img.resize({
        width: maxDim,
        height: maxDim,
        fit: "inside",
        withoutEnlargement: true,
      });
    const { data, info } = await img
      .jpeg(jpeg(quality, sequential))
      .toBuffer({ resolveWithObject: true });
    return {
      bytes: new Uint8Array(data),
      width: info.width,
      height: info.height,
    };
  },
  sampleJpeg: async (bytes, quality, maxDim, raw, budget) => {
    const { image, part: whole, squares } = await opened(bytes, raw, budget);
    const longest = Math.max(image.width, image.height);
    const scale = maxDim ? Math.min(1, maxDim / longest) : 1;
    // Squares have to end on whole codec blocks after resizing too.
    const cell = squares && scale < 1 ? sampleCell(scale) : null;
    const part = cell ? trimSquares(whole, cell.from) : whole;
    const ratio = cell ? cell.to / cell.from : scale;
    const width = Math.max(1, Math.round(part.width * ratio)),
      height = Math.max(1, Math.round(part.height * ratio));
    let img = sharp(part.data, {
      raw: { width: part.width, height: part.height, channels: 4 },
    });
    if (scale < 1) img = img.resize({ width, height, fit: "fill" });
    const encoded = await img.jpeg(jpeg(quality, true)).toBuffer();
    return extrapolateFromTiles(
      encoded.length,
      width * height,
      image.width * scale * image.height * scale,
      JPEG_OVERHEAD,
    );
  },
  readPixels: async (bytes) => {
    const { data, info } = await sharp(bytes, { limitInputPixels: 40000000 })
      .toColourspace("srgb")
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return {
      width: info.width,
      height: info.height,
      channels: info.channels === 1 ? 1 : 3,
      data,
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
