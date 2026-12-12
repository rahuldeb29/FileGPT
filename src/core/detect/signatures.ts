import type { FileKind, FormatInfo } from "../contracts/file";

export const FORMATS: Readonly<Record<FileKind, FormatInfo>> = {
  jpeg: {
    kind: "jpeg",
    label: "JPEG",
    mime: "image/jpeg",
    extensions: ["jpg", "jpeg", "jpe", "jfif"],
  },
  png: { kind: "png", label: "PNG", mime: "image/png", extensions: ["png"] },
  webp: {
    kind: "webp",
    label: "WebP",
    mime: "image/webp",
    extensions: ["webp"],
  },
  gif: { kind: "gif", label: "GIF", mime: "image/gif", extensions: ["gif"] },
  bmp: {
    kind: "bmp",
    label: "BMP",
    mime: "image/bmp",
    extensions: ["bmp", "dib"],
  },
  avif: {
    kind: "avif",
    label: "AVIF",
    mime: "image/avif",
    extensions: ["avif"],
  },
  heic: {
    kind: "heic",
    label: "HEIC",
    mime: "image/heic",
    extensions: ["heic", "heif"],
  },
  tiff: {
    kind: "tiff",
    label: "TIFF",
    mime: "image/tiff",
    extensions: ["tif", "tiff"],
  },
  pdf: {
    kind: "pdf",
    label: "PDF",
    mime: "application/pdf",
    extensions: ["pdf"],
  },
  svg: {
    kind: "svg",
    label: "SVG",
    mime: "image/svg+xml",
    extensions: ["svg"],
  },
  unknown: {
    kind: "unknown",
    label: "Unknown",
    mime: "application/octet-stream",
    extensions: [],
  },
};

function startsWith(
  bytes: Uint8Array,
  sig: readonly number[],
  offset = 0,
): boolean {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++)
    if (bytes[offset + i] !== sig[i]) return false;
  return true;
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  if (bytes.length < offset + length) return "";
  let s = "";
  for (let i = 0; i < length; i++) s += String.fromCharCode(bytes[offset + i]!);
  return s;
}

const AVIF_BRANDS = new Set(["avif", "avis"]);
const HEIC_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "mif1",
  "msf1",
]);

/** Identify a file purely from its leading bytes. Never trusts the file name. */
export function sniffKind(bytes: Uint8Array): FileKind {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return "png";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP")
    return "webp";
  const gif = ascii(bytes, 0, 6);
  if (gif === "GIF87a" || gif === "GIF89a") return "gif";
  if (
    startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) ||
    startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])
  )
    return "tiff";
  if (ascii(bytes, 0, 5) === "%PDF-") return "pdf";
  if (ascii(bytes, 4, 4) === "ftyp") {
    const brand = ascii(bytes, 8, 4);
    if (AVIF_BRANDS.has(brand)) return "avif";
    if (HEIC_BRANDS.has(brand)) return "heic";
  }
  // BMP: "BM" + plausible DIB header size; checked after the stricter signatures.
  if (ascii(bytes, 0, 2) === "BM" && bytes.length >= 26) {
    const dibHeaderSize =
      bytes[14]! | (bytes[15]! << 8) | (bytes[16]! << 16) | (bytes[17]! << 24);
    if ([12, 40, 52, 56, 64, 108, 124].includes(dibHeaderSize)) return "bmp";
  }
  if (looksLikeSvg(bytes)) return "svg";
  return "unknown";
}

function looksLikeSvg(bytes: Uint8Array): boolean {
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, 1024))
    .replace(/^﻿/, "")
    .trimStart();
  if (!head.startsWith("<")) return false;
  return /<svg[\s>]/i.test(head);
}
