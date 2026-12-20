/**
 * Deterministic QA inputs for target-size and language journeys: photo-like images (a smooth
 * scene plus sensor noise, so they behave like photographs, not flat colour) and PDFs that
 * embed them the way real producers do. Generated in memory; nothing is committed.
 */
import {
  PDFDocument,
  PDFName,
  PDFRawStream,
  StandardFonts,
  rgb,
  type PDFRef,
} from "pdf-lib";
import sharp from "sharp";
import { deflateSync } from "node:zlib";

/** Mulberry32: the same bytes on every run. */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** RGB pixels of a tinted scene with `noise` levels of sensor noise. */
export function scene(
  width: number,
  height: number,
  tint: [number, number, number],
  noise = 18,
  seed = 7,
) {
  const next = random(seed);
  const out = Buffer.alloc(width * height * 3);
  for (let y = 0, i = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const light =
        0.55 +
        0.3 * Math.sin(x / 97 + seed) * Math.cos(y / 71) +
        0.15 * Math.sin((x + 2 * y) / 23);
      for (const c of tint)
        out[i++] = Math.max(
          0,
          Math.min(255, c * light + (next() - 0.5) * 2 * noise),
        );
    }
  return out;
}

export const BLUE: [number, number, number] = [40, 90, 235];
export const RED: [number, number, number] = [235, 50, 45];

export const photo = (
  width: number,
  height: number,
  tint: [number, number, number],
  opts: { quality?: number; noise?: number; seed?: number } = {},
) =>
  sharp(scene(width, height, tint, opts.noise, opts.seed), {
    raw: { width, height, channels: 3 },
  })
    .jpeg({ quality: opts.quality ?? 92 })
    .toBuffer();

/** About 1 MB each: photographs with sensor noise, so they compress like real ones. */
export const qaBlue = () => photo(1800, 1350, BLUE, { noise: 22, seed: 3 });
export const qaRed = () => photo(1800, 1350, RED, { noise: 22, seed: 4 });

function ascii85(data: Uint8Array) {
  let out = "";
  for (let i = 0; i < data.length; i += 4) {
    const n = Math.min(4, data.length - i);
    let v = 0;
    for (let j = 0; j < 4; j++) v = v * 256 + (j < n ? data[i + j]! : 0);
    if (v === 0 && n === 4) {
      out += "z";
      continue;
    }
    let group = "";
    for (let j = 0; j < 5; j++) {
      group = String.fromCharCode((v % 85) + 33) + group;
      v = Math.floor(v / 85);
    }
    out += group.slice(0, n + 1);
  }
  return Buffer.from(out + "~>", "latin1");
}

/** PNG "Up" predictor rows, as most PDF writers emit. */
function predicted(pixels: Buffer, columns: number, channels: number) {
  const stride = columns * channels;
  const rows = pixels.length / stride;
  const out = Buffer.alloc(rows * (stride + 1));
  for (let y = 0; y < rows; y++) {
    out[y * (stride + 1)] = 2;
    for (let x = 0; x < stride; x++)
      out[y * (stride + 1) + 1 + x] =
        pixels[y * stride + x]! - (y ? pixels[(y - 1) * stride + x]! : 0);
  }
  return out;
}

export const ENCODINGS = [
  "dct",
  "ascii85-dct",
  "ascii85-flate",
  "flate-predictor",
  "icc-dct",
  "icc-flate",
  "indexed",
  "cmyk-flate",
  "gray-smask",
  "rgb-smask",
] as const;
export type Encoding = (typeof ENCODINGS)[number];

async function image(
  doc: PDFDocument,
  encoding: Encoding,
  width: number,
  height: number,
  tint: [number, number, number],
  seed: number,
): Promise<PDFRef> {
  const name = PDFName.of;
  const ctx = doc.context;
  const pixels = scene(width, height, tint, 14, seed);
  const raw = { width, height, channels: 3 as const };
  const jpeg = () => sharp(pixels, { raw }).jpeg({ quality: 93 }).toBuffer();
  const add = (contents: Uint8Array, entries: Record<string, unknown>) => {
    const dict = ctx.obj({
      Type: "XObject",
      Subtype: "Image",
      Width: width,
      Height: height,
      BitsPerComponent: 8,
      ...entries,
    } as never);
    return ctx.register(
      PDFRawStream.of(dict as never, new Uint8Array(contents)),
    );
  };
  const icc = async () => {
    const tagged = await sharp(pixels, { raw })
      .withIccProfile("srgb")
      .jpeg()
      .toBuffer();
    const profile = (await sharp(tagged).metadata()).icc!;
    const stream = PDFRawStream.of(
      ctx.obj({ N: 3, Alternate: "DeviceRGB", Filter: "FlateDecode" }) as never,
      new Uint8Array(deflateSync(profile)),
    );
    return [name("ICCBased"), ctx.register(stream)];
  };
  switch (encoding) {
    case "dct":
      return add(await jpeg(), {
        ColorSpace: "DeviceRGB",
        Filter: "DCTDecode",
      });
    case "ascii85-dct":
      return add(ascii85(await jpeg()), {
        ColorSpace: "DeviceRGB",
        Filter: ["ASCII85Decode", "DCTDecode"],
      });
    case "ascii85-flate":
      return add(ascii85(deflateSync(pixels)), {
        ColorSpace: "DeviceRGB",
        Filter: ["ASCII85Decode", "FlateDecode"],
      });
    case "flate-predictor":
      return add(deflateSync(predicted(pixels, width, 3), { level: 9 }), {
        ColorSpace: "DeviceRGB",
        Filter: "FlateDecode",
        DecodeParms: { Predictor: 15, Colors: 3, Columns: width },
      });
    case "icc-dct":
      return add(await jpeg(), {
        ColorSpace: await icc(),
        Filter: "DCTDecode",
        Interpolate: true,
      });
    case "icc-flate":
      return add(deflateSync(pixels), {
        ColorSpace: await icc(),
        Filter: "FlateDecode",
      });
    case "indexed": {
      const palette = Buffer.alloc(768);
      for (let i = 0; i < 256; i++)
        for (let c = 0; c < 3; c++)
          palette[i * 3 + c] = Math.min(255, (tint[c]! * i) / 200);
      const index = Buffer.alloc(width * height);
      const next = random(seed);
      for (let i = 0; i < index.length; i++)
        index[i] = Math.max(
          0,
          Math.min(
            255,
            (pixels[i * 3 + 2]! / Math.max(1, tint[2])) * 200 + next() * 20,
          ),
        );
      const lookup = ctx.register(
        PDFRawStream.of(ctx.obj({}) as never, new Uint8Array(palette)),
      );
      return add(deflateSync(index), {
        ColorSpace: [name("Indexed"), name("DeviceRGB"), 255, lookup],
        Filter: "FlateDecode",
      });
    }
    case "cmyk-flate": {
      const cmyk = Buffer.alloc(width * height * 4);
      for (let i = 0; i < width * height; i++)
        for (let c = 0; c < 3; c++) cmyk[i * 4 + c] = 255 - pixels[i * 3 + c]!;
      return add(deflateSync(cmyk), {
        ColorSpace: "DeviceCMYK",
        Filter: "FlateDecode",
      });
    }
    case "gray-smask":
    case "rgb-smask": {
      const gray = encoding === "gray-smask";
      const alpha = Buffer.alloc(width * height);
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          alpha[y * width + x] = Math.round((255 * x) / width);
      const mask = add(deflateSync(alpha), {
        ColorSpace: "DeviceGray",
        Filter: "FlateDecode",
      });
      let data: Buffer = pixels;
      if (gray) {
        data = Buffer.alloc(width * height);
        for (let i = 0; i < data.length; i++) data[i] = pixels[i * 3]!;
      }
      return add(deflateSync(data), {
        ColorSpace: gray ? "DeviceGray" : "DeviceRGB",
        Filter: "FlateDecode",
        SMask: mask,
      });
    }
  }
}

/** A native-text PDF with one photo per page, embedded with the given encoding. */
export async function photoPdf(
  encoding: Encoding,
  {
    pages = 4,
    width = 900,
    height = 600,
  }: { pages?: number; width?: number; height?: number } = {},
) {
  const doc = await PDFDocument.create();
  doc.setTitle("QA report");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= pages; n++) {
    const page = doc.addPage([595, 842]);
    page.drawText("Quarterly report page " + n, {
      x: 50,
      y: 780,
      size: 22,
      font,
    });
    page.drawText("Marker QA-" + n + " native selectable text.", {
      x: 50,
      y: 750,
      size: 12,
      font,
    });
    page.drawLine({
      start: { x: 50, y: 740 },
      end: { x: 545, y: 740 },
      thickness: 1,
      color: rgb(0.2, 0.2, 0.2),
    });
    const ref = await image(
      doc,
      encoding,
      width,
      height,
      [90 + 35 * n, 170 - 20 * n, 60 + 30 * n],
      10 + n,
    );
    const key = page.node.newXObject("Photo", ref);
    const h = (495 * height) / width;
    page.node.addContentStream(
      doc.context.register(
        doc.context.stream(`q 495 0 0 ${h} 50 ${720 - h} cm ${key} Do Q`),
      ),
    );
  }
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}
