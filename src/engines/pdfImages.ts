/**
 * Reads the image XObjects of a PDF into something a JPEG encoder accepts: either a plain JPEG
 * file or tightly packed 8-bit gray/RGB samples. DOM-free and strictly bounded. Anything whose
 * meaning can't be carried over exactly (JPX, JBIG2, fax scans, colour-key masks, matte,
 * inverted JPEG samples, Lab and spot colours) is reported as skipped and stays as it is.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFInvalidObject,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  decodePDFRawStream,
  type PDFObject,
} from "pdf-lib";
import { unzlibSync, zlibSync } from "fflate";
import { encodeJbig2 } from "./jbig2";

export interface Raster {
  readonly width: number;
  readonly height: number;
  readonly channels: 1 | 3;
  /** JPEG file bytes, or packed samples when `raw`. */
  readonly data: Uint8Array;
  readonly raw: boolean;
  /** Colour space of a 3-channel re-encode. The samples stay in the space they were in. */
  readonly space: PDFObject;
  /** Converted to RGB from process colours. */
  readonly cmyk: boolean;
}
export type Skipped = { readonly skip: string };

const N = PDFName.of;
const DECODE_LIMIT = 260_000_000;
export const PIXEL_LIMIT = 60_000_000;

const FILTERS: Record<string, string> = {
  A85: "ASCII85Decode",
  AHx: "ASCIIHexDecode",
  Fl: "FlateDecode",
  LZW: "LZWDecode",
  RL: "RunLengthDecode",
  DCT: "DCTDecode",
};
const TEXT_FILTERS = [
  "ASCII85Decode",
  "ASCIIHexDecode",
  "LZWDecode",
  "RunLengthDecode",
];

function nameOf(o: PDFObject | undefined) {
  if (!(o instanceof PDFName)) return "";
  const n = o.decodeText();
  return FILTERS[n] ?? n;
}
const numberOf = (d: PDFDict | undefined, k: string, otherwise: number) => {
  const v = d?.lookup(N(k));
  return v instanceof PDFNumber ? v.asNumber() : otherwise;
};

function chain(dict: PDFDict) {
  const filter = dict.lookup(N("Filter"));
  const parms = dict.lookup(N("DecodeParms")) ?? dict.lookup(N("DP"));
  if (filter instanceof PDFArray)
    return filter.asArray().map((_, i) => {
      const p = parms instanceof PDFArray ? parms.lookup(i) : undefined;
      return {
        name: nameOf(filter.lookup(i)),
        parms: p instanceof PDFDict ? p : undefined,
      };
    });
  if (!filter) return [];
  return [
    {
      name: nameOf(filter),
      parms: parms instanceof PDFDict ? parms : undefined,
    },
  ];
}

/** Undo the TIFF and PNG row predictors. */
export function unpredict(
  data: Uint8Array,
  predictor: number,
  columns: number,
  colors: number,
  bits: number,
): Uint8Array {
  if (predictor < 2) return data;
  const stride = Math.ceil((columns * colors * bits) / 8);
  const bpp = Math.max(1, (colors * bits) >> 3);
  if (predictor === 2) {
    if (bits !== 8) throw Error("Unsupported predictor depth");
    const out = data.slice();
    for (let row = 0; row + stride <= out.length; row += stride)
      for (let x = bpp; x < stride; x++) out[row + x] += out[row + x - bpp]!;
    return out;
  }
  const rows = Math.floor(data.length / (stride + 1));
  const out = new Uint8Array(rows * stride);
  for (let y = 0; y < rows; y++) {
    const from = y * (stride + 1);
    const at = y * stride;
    const type = data[from];
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[at + x - bpp]! : 0;
      const b = y ? out[at + x - stride]! : 0;
      let add = 0;
      if (type === 1) add = a;
      else if (type === 2) add = b;
      else if (type === 3) add = (a + b) >> 1;
      else if (type === 4) {
        const c = y && x >= bpp ? out[at + x - stride - bpp]! : 0;
        const p = a + b - c;
        const pa = Math.abs(p - a),
          pb = Math.abs(p - b),
          pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[at + x] = data[from + 1 + x]! + add;
    }
  }
  return out;
}

/** Run every filter except a final DCT, which is returned as a JPEG file. */
function unfilter(stream: PDFRawStream, size: number) {
  let data = stream.contents;
  const filters = chain(stream.dict);
  for (const [i, { name, parms }] of filters.entries()) {
    if (name === "DCTDecode") {
      if (i !== filters.length - 1) throw Error("filter order");
      if (parms?.has(N("ColorTransform"))) throw Error("JPEG colours");
      return { data, jpeg: true };
    }
    if (name === "FlateDecode")
      // A size hint avoids repeated growth. Predictor rows add one byte each.
      data = unzlibSync(
        data,
        i === filters.length - 1 && size <= DECODE_LIMIT
          ? { out: new Uint8Array(size) }
          : undefined,
      );
    else if (TEXT_FILTERS.includes(name)) {
      const dict = stream.dict.context.obj({
        Filter: name,
        ...(parms ? { DecodeParms: parms } : {}),
      });
      data = decodePDFRawStream(PDFRawStream.of(dict, data)).decode();
    } else throw Error("filter " + name);
    if (data.length > DECODE_LIMIT) throw Error("very large");
    if (name === "FlateDecode" || name === "LZWDecode")
      data = unpredict(
        data,
        numberOf(parms, "Predictor", 1),
        numberOf(parms, "Columns", 1),
        numberOf(parms, "Colors", 1),
        numberOf(parms, "BitsPerComponent", 8),
      );
  }
  return { data, jpeg: false };
}

/**
 * The encoded frame of a JPEG without its EXIF and ICC segments. PDF viewers ignore both, while
 * image decoders apply them, which would rotate or recolour the picture.
 * The result may borrow the original stream. Callers must not mutate or transfer it.
 */
export function plainJpeg(bytes: Uint8Array) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const keep: Uint8Array[] = [bytes.subarray(0, 2)];
  let at = 2;
  let frame: { width: number; height: number; components: number } | undefined;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === 0xda) {
      keep.push(bytes.subarray(at));
      break;
    }
    const end = at + 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!);
    if (end > bytes.length) return null;
    // Every start-of-frame marker. C4, C8 and CC are tables.
    if (
      marker === 0xc0 ||
      (marker > 0xc0 && marker <= 0xcf && marker % 4 !== 0)
    )
      frame = {
        height: (bytes[at + 5]! << 8) | bytes[at + 6]!,
        width: (bytes[at + 7]! << 8) | bytes[at + 8]!,
        components: bytes[at + 9]!,
      };
    if (marker !== 0xe1 && marker !== 0xe2) keep.push(bytes.subarray(at, end));
    at = end;
  }
  if (!frame) return null;
  const length = keep.reduce((n, p) => n + p.length, 0);
  if (length === bytes.length) return { bytes, ...frame };
  const out = new Uint8Array(length);
  let to = 0;
  for (const part of keep) {
    out.set(part, to);
    to += part.length;
  }
  return { bytes: out, ...frame };
}

type Space = {
  n: 1 | 3 | 4;
  /** Space of the samples after expansion to 3 channels. */
  out: PDFObject;
  palette?: Uint8Array;
};
function space(value: PDFObject | undefined, ref?: PDFObject): Space | null {
  const rgb = N("DeviceRGB");
  if (value instanceof PDFName) {
    const name = value.decodeText();
    if (name === "DeviceRGB" || name === "RGB") return { n: 3, out: rgb };
    if (name === "DeviceGray" || name === "G") return { n: 1, out: rgb };
    if (name === "DeviceCMYK" || name === "CMYK") return { n: 4, out: rgb };
    return null;
  }
  if (!(value instanceof PDFArray)) return null;
  const family = nameOf(value.lookup(0));
  if (family === "CalGray") return { n: 1, out: rgb };
  if (family === "CalRGB") return { n: 3, out: ref ?? value };
  if (family === "ICCBased") {
    const profile = value.lookup(1);
    if (!(profile instanceof PDFStream)) return null;
    const n = numberOf(profile.dict, "N", 0);
    if (n === 3) return { n, out: ref ?? value };
    return n === 1 || n === 4 ? { n, out: rgb } : null;
  }
  if (family === "Indexed" || family === "I") {
    const base = space(value.lookup(1), value.get(1));
    const table = value.lookup(3);
    const last = value.lookup(2);
    if (!base || base.palette || !(last instanceof PDFNumber)) return null;
    const bytes =
      table instanceof PDFRawStream
        ? unfilter(table, (last.asNumber() + 1) * base.n).data
        : table instanceof PDFString || table instanceof PDFHexString
          ? table.asBytes()
          : null;
    if (!bytes) return null;
    const palette = new Uint8Array(256 * 3);
    for (let i = 0; i < 256; i++)
      toRgb(
        bytes,
        Math.min(i, last.asNumber()) * base.n,
        base.n,
        palette,
        i * 3,
      );
    return { n: 1, out: base.out, palette };
  }
  return null;
}

function toRgb(
  from: Uint8Array,
  at: number,
  n: number,
  to: Uint8Array,
  j: number,
) {
  if (n === 4) {
    const k = 255 - from[at + 3]!;
    for (let c = 0; c < 3; c++)
      to[j + c] = Math.round(((255 - from[at + c]!) * k) / 255);
  } else
    for (let c = 0; c < 3; c++) to[j + c] = from[at + (n === 3 ? c : 0)] ?? 0;
}

export function readImage(stream: PDFRawStream): Raster | Skipped {
  const d = stream.dict;
  const width = numberOf(d, "Width", 0),
    height = numberOf(d, "Height", 0);
  if (!(width > 0 && height > 0)) return { skip: "damaged" };
  if (width * height > PIXEL_LIMIT) return { skip: "very large" };
  if (d.lookup(N("ImageMask"))?.toString() === "true")
    return { skip: "stencil" };
  if (d.lookup(N("Mask")) instanceof PDFArray) return { skip: "colour key" };
  const mask = d.lookup(N("SMask"));
  if (mask instanceof PDFStream && mask.dict.has(N("Matte")))
    return { skip: "matte" };
  const last = chain(d).at(-1)?.name ?? "";
  if (
    ["JPXDecode", "JBIG2Decode", "CCITTFaxDecode", "CCF"].includes(last) ||
    d.has(N("SMaskInData"))
  )
    return { skip: last.replace("Decode", "") || "JPX" };
  const bits = last === "DCTDecode" ? 8 : numberOf(d, "BitsPerComponent", 8);
  // One-bit pages are text scans. JPEG makes them larger and softer.
  if (bits === 1) return { skip: "1-bit" };
  try {
    const colors = space(d.lookup(N("ColorSpace")), d.get(N("ColorSpace")));
    if (!colors) return { skip: "colour space" };
    const decode = d.lookup(N("Decode"));
    let invert = false;
    if (decode instanceof PDFArray) {
      const list = decode.asArray().map((v) => Number(v.toString()));
      const top = colors.palette ? 2 ** bits - 1 : 1;
      const straight = list.every((v, i) => v === (i % 2 ? top : 0));
      invert = !straight && list.every((v, i) => v === (i % 2 ? 0 : top));
      if (!straight && (!invert || colors.palette)) return { skip: "decode" };
    }
    const stride = Math.ceil((width * colors.n * bits) / 8);
    const { data, jpeg } = unfilter(stream, (stride + 1) * height);
    if (jpeg) {
      const file = plainJpeg(data);
      if (!file) return { skip: "damaged" };
      if (
        file.components === 4 ||
        file.components !== colors.n ||
        invert ||
        colors.palette
      )
        return { skip: "JPEG colours" };
      return {
        width: file.width,
        height: file.height,
        channels: colors.n === 3 ? 3 : 1,
        data: file.bytes,
        raw: false,
        space: colors.out,
        cmyk: false,
      };
    }
    if (data.length < stride * height) return { skip: "damaged" };
    const count = width * height;
    let samples = data;
    if (bits !== 8) {
      if (![2, 4, 16].includes(bits)) return { skip: "depth" };
      samples = new Uint8Array(count * colors.n);
      const top = 2 ** Math.min(bits, 8) - 1;
      const scale = colors.palette ? 1 : 255 / top;
      for (let y = 0, o = 0; y < height; y++) {
        const row = y * stride;
        for (let x = 0; x < width * colors.n; x++)
          samples[o++] =
            bits === 16
              ? data[row + x * 2]!
              : ((data[row + ((x * bits) >> 3)]! >>
                  (8 - bits - ((x * bits) & 7))) &
                  top) *
                scale;
      }
    }
    if (invert) samples = samples.map((v) => 255 - v);
    let out: Uint8Array;
    if (colors.palette) {
      out = new Uint8Array(count * 3);
      for (let i = 0, j = 0; i < count; i++) {
        const p = samples[i]! * 3;
        out[j++] = colors.palette[p]!;
        out[j++] = colors.palette[p + 1]!;
        out[j++] = colors.palette[p + 2]!;
      }
    } else if (colors.n === 4) {
      out = new Uint8Array(count * 3);
      for (let i = 0; i < count; i++) toRgb(samples, i * 4, 4, out, i * 3);
    } else out = samples.subarray(0, count * colors.n);
    return {
      width,
      height,
      channels: colors.palette || colors.n !== 1 ? 3 : 1,
      data: out,
      raw: true,
      space: colors.out,
      cmyk: colors.n === 4,
    };
  } catch (e) {
    return { skip: e instanceof Error ? e.message : "damaged" };
  }
}

/**
 * The same one-bit picture as JBIG2, or null when that isn't smaller. Every pixel stays as it is,
 * so this also suits stencils and masks.
 */
export function packOneBit(stream: PDFRawStream): PDFRawStream | null {
  const d = stream.dict;
  const width = numberOf(d, "Width", 0),
    height = numberOf(d, "Height", 0);
  const stencil = d.lookup(N("ImageMask"))?.toString() === "true";
  if (
    d.lookup(N("Subtype")) !== N("Image") ||
    numberOf(d, "BitsPerComponent", stencil ? 1 : 8) !== 1 ||
    !(width > 0 && height > 0) ||
    width * height > PIXEL_LIMIT ||
    stream.contents.length < 400
  )
    return null;
  const last = chain(d).at(-1)?.name ?? "";
  if (last && last !== "FlateDecode" && !TEXT_FILTERS.includes(last))
    return null;
  try {
    const stride = (width + 7) >> 3;
    // More than one colour component means the bits are not one row of pixels.
    if (!stencil && space(d.lookup(N("ColorSpace")))?.n !== 1) return null;
    const { data } = unfilter(stream, (stride + 1) * height);
    if (data.length < stride * height) return null;
    // PDF reads a black JBIG2 pixel, which is 1, as the sample 0.
    const rows = new Uint8Array(stride * height);
    for (let i = 0; i < rows.length; i++) rows[i] = ~data[i]!;
    const bytes = encodeJbig2(rows, width, height);
    if (bytes.length >= stream.contents.length * 0.97) return null;
    const dict = d.clone(d.context);
    for (const k of ["DecodeParms", "DP"]) dict.delete(N(k));
    dict.set(N("Filter"), N("JBIG2Decode"));
    return PDFRawStream.of(dict, bytes);
  } catch {
    return null;
  }
}

/** Area-average downscale of single-channel samples. */
function shrink(
  data: Uint8Array,
  width: number,
  height: number,
  w: number,
  h: number,
) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * height) / h),
      y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * width) / w),
        x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / w));
      let sum = 0;
      for (let j = y0; j < y1; j++)
        for (let i = x0; i < x1; i++) sum += data[j * width + i]!;
      out[y * w + x] = Math.round(sum / ((y1 - y0) * (x1 - x0)));
    }
  }
  return out;
}

/**
 * A smaller soft mask at no more than `maxDim` pixels per side. The mask stays lossless
 * DeviceGray: JPEG ringing shows up as halos around cut-outs.
 */
export function shrinkMask(
  doc: PDFDocument,
  mask: PDFRawStream,
  maxDim: number,
): PDFRawStream | null {
  const read = readImage(mask);
  if ("skip" in read || !read.raw || read.channels !== 1) return null;
  const scale = Math.min(1, maxDim / Math.max(read.width, read.height));
  const w = Math.max(1, Math.round(read.width * scale)),
    h = Math.max(1, Math.round(read.height * scale));
  const data =
    scale < 1 ? shrink(read.data, read.width, read.height, w, h) : read.data;
  const rows = new Uint8Array(h * (w + 1));
  for (let y = 0; y < h; y++) {
    rows[y * (w + 1)] = 2;
    for (let x = 0; x < w; x++)
      rows[y * (w + 1) + 1 + x] =
        data[y * w + x]! - (y ? data[(y - 1) * w + x]! : 0);
  }
  const contents = zlibSync(rows, { level: 9 });
  if (contents.length >= mask.contents.length * 0.95) return null;
  const dict = mask.dict.clone(doc.context);
  dict.set(N("Width"), PDFNumber.of(w));
  dict.set(N("Height"), PDFNumber.of(h));
  dict.set(N("BitsPerComponent"), PDFNumber.of(8));
  dict.set(N("ColorSpace"), N("DeviceGray"));
  dict.set(N("Filter"), N("FlateDecode"));
  dict.set(
    N("DecodeParms"),
    doc.context.obj({ Predictor: 15, Colors: 1, Columns: w }),
  );
  dict.delete(N("Decode"));
  return PDFRawStream.of(dict, contents);
}

/** Pictures drawn on pages, without the masks that belong to other pictures. */
export function pageImages(doc: PDFDocument, sharedMasks?: Set<PDFRef>) {
  const masks = new Set<PDFRef>();
  const found: [PDFRef, PDFRawStream][] = [];
  const objects = doc.context.enumerateIndirectObjects();
  for (const [ref, o] of objects) {
    if (!(o instanceof PDFRawStream)) continue;
    if (o.dict.lookup(N("Subtype")) !== N("Image")) continue;
    for (const k of ["SMask", "Mask"]) {
      const m = o.dict.get(N(k));
      if (m instanceof PDFRef) masks.add(m);
    }
    found.push([ref, o]);
  }
  if (sharedMasks && masks.size) {
    // Count edges in the selected graph, after structural deduplication.
    // A gray mask can also be drawn directly, even through a nested Form.
    // Never follow refs here. Each indirect object is visited once below.
    const seen = new Set<PDFRef>();
    const pending: (PDFObject | undefined)[] = Object.values(doc.context.trailerInfo);
    for (const [, object] of objects) {
      if (object instanceof PDFInvalidObject) {
        // Opaque objects can hide consumers. Leave all masks untouched.
        for (const ref of masks) sharedMasks.add(ref);
        break;
      }
      pending.push(object);
      while (pending.length) {
        const value = pending.pop();
        if (value instanceof PDFRef) {
          if (!masks.has(value)) continue;
          if (seen.has(value)) sharedMasks.add(value);
          else seen.add(value);
        } else if (value instanceof PDFArray) {
          for (let i = 0; i < value.size(); i++) pending.push(value.get(i));
        } else {
          const dict = value instanceof PDFStream ? value.dict : value;
          if (dict instanceof PDFDict)
            for (const child of dict.values()) pending.push(child);
        }
      }
    }
  }
  return found.filter(([ref]) => !masks.has(ref));
}
