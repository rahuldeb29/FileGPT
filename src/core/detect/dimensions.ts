import type { Dimensions, ImageFormat } from "../contracts/file";

/**
 * Read image dimensions straight from file headers, without decoding pixels.
 * Each parser returns null when the header is truncated or malformed — that is how
 * corrupt files are caught before they reach a decoder.
 */

const u16be = (b: Uint8Array, o: number) => (b[o]! << 8) | b[o + 1]!;
const u32be = (b: Uint8Array, o: number) =>
  ((b[o]! << 24) >>> 0) + (b[o + 1]! << 16) + (b[o + 2]! << 8) + b[o + 3]!;
const u16le = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const u24le = (b: Uint8Array, o: number) =>
  b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);

export function pngDimensions(b: Uint8Array): Dimensions | null {
  if (b.length < 24) return null;
  // Chunk type at 12..16 must be IHDR.
  if (b[12] !== 0x49 || b[13] !== 0x48 || b[14] !== 0x44 || b[15] !== 0x52)
    return null;
  const width = u32be(b, 16);
  const height = u32be(b, 20);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** SOFn markers that carry frame dimensions (excludes DHT C4, JPG C8, DAC CC). */
const SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

export function jpegDimensions(b: Uint8Array): Dimensions | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let o = 2;
  while (o < b.length) {
    if (b[o] !== 0xff) return null; // lost sync: corrupt
    while (o < b.length && b[o] === 0xff) o++; // fill bytes
    if (o >= b.length) return null;
    const marker = b[o]!;
    o++;
    // Standalone markers without a length field.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9 || marker === 0xda) return null; // EOI / SOS before any SOF
    if (o + 2 > b.length) return null;
    const len = u16be(b, o);
    if (len < 2) return null;
    if (SOF_MARKERS.has(marker)) {
      if (o + 7 > b.length) return null;
      const height = u16be(b, o + 3);
      const width = u16be(b, o + 5);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    o += len;
  }
  return null;
}

export function webpDimensions(b: Uint8Array): Dimensions | null {
  if (b.length < 30) return null;
  const chunk = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
  if (chunk === "VP8 ") {
    // Lossy: frame tag (3) + start code 9d 01 2a, then 14-bit dims.
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    const width = u16le(b, 26) & 0x3fff;
    const height = u16le(b, 28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === "VP8L") {
    if (b[20] !== 0x2f) return null;
    const b0 = b[21]!,
      b1 = b[22]!,
      b2 = b[23]!,
      b3 = b[24]!;
    const width = 1 + (b0 | ((b1 & 0x3f) << 8));
    const height = 1 + ((b1 >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10));
    return { width, height };
  }
  if (chunk === "VP8X") {
    return { width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) };
  }
  return null;
}

export function readDimensions(
  format: ImageFormat,
  bytes: Uint8Array,
): Dimensions | null {
  switch (format) {
    case "png":
      return pngDimensions(bytes);
    case "jpeg":
      return jpegDimensions(bytes);
    case "webp":
      return webpDimensions(bytes);
  }
}
