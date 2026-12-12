/**
 * Universal file kinds: everything the drop zone can recognise, beyond the three image
 * formats the image pipeline encodes. Detection is by content (signatures, ZIP package
 * structure, text parsing); the file name is only a tie-breaker for plain-text formats.
 */
import { unzipSync } from "fflate";
import { sniffKind } from "../detect/signatures";

export const UNIVERSAL_KINDS = [
  "jpeg",
  "png",
  "webp",
  "gif",
  "bmp",
  "avif",
  "heic",
  "tiff",
  "svg",
  "pdf",
  "docx",
  "pptx",
  "xlsx",
  "doc",
  "ppt",
  "xls",
  "zip",
  "gz",
  "tar",
  "7z",
  "rar",
  "csv",
  "tsv",
  "json",
  "xml",
  "yaml",
  "txt",
  "md",
  "html",
  "mp4",
  "mov",
  "webm",
  "mkv",
  "avi",
  "mp3",
  "wav",
  "ogg",
  "flac",
  "m4a",
  "aac",
  "unknown",
] as const;
export type UKind = (typeof UNIVERSAL_KINDS)[number];

export type UCategory =
  | "pdf"
  | "images"
  | "word"
  | "powerpoint"
  | "excel"
  | "video"
  | "audio"
  | "archives"
  | "data";

interface KindInfo {
  readonly label: string;
  readonly mime: string;
  readonly ext: string;
  readonly category: UCategory | null;
}

const K = (
  label: string,
  mime: string,
  ext: string,
  category: UCategory | null,
): KindInfo => ({ label, mime, ext, category });

export const KIND_INFO: Readonly<Record<UKind, KindInfo>> = {
  jpeg: K("JPEG", "image/jpeg", "jpg", "images"),
  png: K("PNG", "image/png", "png", "images"),
  webp: K("WebP", "image/webp", "webp", "images"),
  gif: K("GIF", "image/gif", "gif", "images"),
  bmp: K("BMP", "image/bmp", "bmp", "images"),
  avif: K("AVIF", "image/avif", "avif", "images"),
  heic: K("HEIC", "image/heic", "heic", "images"),
  tiff: K("TIFF", "image/tiff", "tiff", "images"),
  svg: K("SVG", "image/svg+xml", "svg", "images"),
  pdf: K("PDF", "application/pdf", "pdf", "pdf"),
  docx: K(
    "Word (DOCX)",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "docx",
    "word",
  ),
  pptx: K(
    "PowerPoint (PPTX)",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "pptx",
    "powerpoint",
  ),
  xlsx: K(
    "Excel (XLSX)",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "xlsx",
    "excel",
  ),
  doc: K("Word 97–2003 (DOC)", "application/msword", "doc", "word"),
  ppt: K(
    "PowerPoint 97–2003 (PPT)",
    "application/vnd.ms-powerpoint",
    "ppt",
    "powerpoint",
  ),
  xls: K("Excel 97–2003 (XLS)", "application/vnd.ms-excel", "xls", "excel"),
  zip: K("ZIP", "application/zip", "zip", "archives"),
  gz: K("GZIP", "application/gzip", "gz", "archives"),
  tar: K("TAR", "application/x-tar", "tar", "archives"),
  "7z": K("7z", "application/x-7z-compressed", "7z", "archives"),
  rar: K("RAR", "application/vnd.rar", "rar", "archives"),
  csv: K("CSV", "text/csv", "csv", "data"),
  tsv: K("TSV", "text/tab-separated-values", "tsv", "data"),
  json: K("JSON", "application/json", "json", "data"),
  xml: K("XML", "application/xml", "xml", "data"),
  yaml: K("YAML", "application/yaml", "yaml", "data"),
  txt: K("Text", "text/plain", "txt", "data"),
  md: K("Markdown", "text/markdown", "md", "data"),
  html: K("HTML", "text/html", "html", "data"),
  mp4: K("MP4 video", "video/mp4", "mp4", "video"),
  mov: K("QuickTime video", "video/quicktime", "mov", "video"),
  webm: K("WebM", "video/webm", "webm", "video"),
  mkv: K("Matroska video", "video/x-matroska", "mkv", "video"),
  avi: K("AVI video", "video/x-msvideo", "avi", "video"),
  mp3: K("MP3", "audio/mpeg", "mp3", "audio"),
  wav: K("WAV", "audio/wav", "wav", "audio"),
  ogg: K("Ogg audio", "audio/ogg", "ogg", "audio"),
  flac: K("FLAC", "audio/flac", "flac", "audio"),
  m4a: K("M4A audio", "audio/mp4", "m4a", "audio"),
  aac: K("AAC", "audio/aac", "aac", "audio"),
  unknown: K("Unknown", "application/octet-stream", "bin", null),
};

function ascii(b: Uint8Array, offset: number, length: number): string {
  if (b.length < offset + length) return "";
  let s = "";
  for (let i = 0; i < length; i++) s += String.fromCharCode(b[offset + i]!);
  return s;
}

export function extOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

/** Entry names of a ZIP, read from its central directory. Null when it isn't a readable ZIP. */
export function zipEntryNames(bytes: Uint8Array): string[] | null {
  const names: string[] = [];
  try {
    unzipSync(bytes, {
      filter: (f) => {
        names.push(f.name);
        return false;
      },
    });
    return names;
  } catch {
    return null;
  }
}

/** Distinguish DOCX, PPTX, XLSX and plain ZIP by the package's part names. */
export function classifyZip(
  names: readonly string[],
): "docx" | "pptx" | "xlsx" | "zip" {
  const hasCT = names.includes("[Content_Types].xml");
  // Macro-enabled packages (.docm, .pptm, .xlsm) carry a VBA project. They're treated as plain
  // ZIP files so no Office tool processes, or re-emits, the macros.
  if (hasCT && names.some((n) => /(^|\/)vbaProject\.bin$/i.test(n)))
    return "zip";
  if (hasCT && names.includes("word/document.xml")) return "docx";
  if (hasCT && names.includes("ppt/presentation.xml")) return "pptx";
  if (hasCT && names.includes("xl/workbook.xml")) return "xlsx";
  return "zip";
}

const ISO_IMAGE_BRANDS = [
  "avif",
  "avis",
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "mif1",
  "msf1",
];

function sniffMedia(b: Uint8Array): UKind | null {
  if (ascii(b, 4, 4) === "ftyp") {
    const brand = ascii(b, 8, 4);
    if (brand === "qt  ") return "mov";
    if (brand.startsWith("M4A") || brand === "M4B ") return "m4a";
    if (!ISO_IMAGE_BRANDS.includes(brand)) return "mp4";
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    return ascii(b, 0, Math.min(b.length, 64)).includes("webm")
      ? "webm"
      : "mkv";
  }
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WAVE") return "wav";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "AVI ") return "avi";
  if (ascii(b, 0, 4) === "OggS") return "ogg";
  if (ascii(b, 0, 4) === "fLaC") return "flac";
  if (ascii(b, 0, 3) === "ID3") return "mp3";
  if (b.length > 1 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) {
    // Frame sync. Layer bits 00 mean ADTS AAC; anything else is MPEG audio.
    return (b[1]! & 0x06) === 0 ? "aac" : "mp3";
  }
  return null;
}

/** Text formats: decided by parsing, with the extension as a tie-breaker. */
function sniffText(b: Uint8Array, ext: string): UKind | null {
  const sample = b.subarray(0, Math.min(b.length, 64 * 1024));
  if (sample.includes(0)) return null;
  const whole = b.length === sample.length;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(sample);
  } catch {
    if (whole) return null; // a sample cut mid-character is fine; invalid UTF-8 in a whole file is binary
    text = new TextDecoder("utf-8").decode(sample);
  }
  const t = text.replace(/^﻿/, "").trimStart();
  if (ext === "csv") return "csv";
  if (ext === "tsv" || ext === "tab") return "tsv";
  if (ext === "yaml" || ext === "yml") return "yaml";
  if (ext === "md" || ext === "markdown") return "md";
  if (ext === "json") return "json";
  if (ext === "xml") return "xml";
  if (
    ext === "html" ||
    ext === "htm" ||
    /^<!doctype html/i.test(t) ||
    /^<html[\s>]/i.test(t)
  )
    return "html";
  if ((t.startsWith("{") || t.startsWith("[")) && whole) {
    try {
      JSON.parse(t);
      return "json";
    } catch {
      /* not JSON */
    }
  }
  if (t.startsWith("<?xml")) return "xml";
  const lines = t.split(/\r?\n/, 6).filter((l) => l.length > 0);
  if (lines.length >= 2 && ext !== "txt") {
    const tabs = lines.map((l) => l.split("\t").length);
    if (tabs[0]! > 1 && tabs.every((n) => n === tabs[0])) return "tsv";
    const commas = lines.map((l) => l.split(",").length);
    if (commas[0]! > 1 && commas.every((n) => n === commas[0])) return "csv";
  }
  return "txt";
}

/**
 * Identify a file from its full bytes (the ZIP check needs the central directory at the end).
 * Never trusts the extension for binary formats.
 */
export function sniffUniversal(bytes: Uint8Array, name: string): UKind {
  if (bytes.length === 0) return "unknown";
  const ext = extOf(name);
  const image = sniffKind(bytes.subarray(0, 4096));
  if (image !== "unknown") return image;
  if (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05)
  ) {
    const names = zipEntryNames(bytes);
    return names ? classifyZip(names) : "unknown";
  }
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return "gz";
  if (
    bytes[0] === 0x37 &&
    bytes[1] === 0x7a &&
    bytes[2] === 0xbc &&
    bytes[3] === 0xaf
  )
    return "7z";
  if (ascii(bytes, 0, 4) === "Rar!") return "rar";
  if (ascii(bytes, 257, 5) === "ustar") return "tar";
  if (
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  ) {
    // Legacy OLE2 Office: the extension is the only practical hint without parsing the container.
    if (ext === "ppt") return "ppt";
    if (ext === "xls") return "xls";
    return "doc";
  }
  return sniffMedia(bytes) ?? sniffText(bytes, ext) ?? "unknown";
}
