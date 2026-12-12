/**
 * Lossless metadata removal for JPEG, PNG and WebP: segments and chunks are dropped from the
 * byte stream; pixel data is never decoded or re-encoded.
 *  - JPEG: APP1 (EXIF/XMP, including GPS), APP12, APP13 (IPTC/Photoshop), COM are removed.
 *          APP0 (JFIF), APP2 (ICC colour profile) and APP14 (Adobe colour transform) are kept,
 *          because removing them changes how colours display. A non-default EXIF orientation is
 *          re-written as a minimal EXIF block holding only that tag, so the photo isn't rotated.
 *  - PNG:  tEXt, zTXt, iTXt, eXIf and tIME chunks are removed.
 *  - WebP: EXIF and XMP chunks are removed and the VP8X flags updated.
 */
import { JobFailure, jobError } from "@/core/contracts/job";
import { stem, type EngineInput, type EngineResult } from "./types";

const u16be = (b: Uint8Array, o: number) => (b[o]! << 8) | b[o + 1]!;

function readExifOrientation(seg: Uint8Array): number {
  // seg starts at "Exif\0\0"
  const t = 6;
  const le = seg[t] === 0x49;
  const r16 = (o: number) =>
    le
      ? seg[t + o]! | (seg[t + o + 1]! << 8)
      : (seg[t + o]! << 8) | seg[t + o + 1]!;
  const r32 = (o: number) =>
    (le ? r16(o) | (r16(o + 2) << 16) : (r16(o) << 16) | r16(o + 2)) >>> 0;
  if (seg.length < t + 8) return 1;
  const ifd = r32(4);
  if (t + ifd + 2 > seg.length) return 1;
  const n = r16(ifd);
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (t + e + 12 > seg.length) break;
    if (r16(e) === 0x0112) return r16(e + 8);
  }
  return 1;
}

function minimalExif(orientation: number): Uint8Array {
  const body = [
    0x45,
    0x78,
    0x69,
    0x66,
    0,
    0,
    0x4d,
    0x4d,
    0,
    0x2a,
    0,
    0,
    0,
    8,
    0,
    1,
    0x01,
    0x12,
    0,
    3,
    0,
    0,
    0,
    1,
    0,
    orientation,
    0,
    0,
    0,
    0,
    0,
    0,
  ];
  const len = body.length + 2;
  return new Uint8Array([0xff, 0xe1, len >> 8, len & 0xff, ...body]);
}

function stripJpeg(b: Uint8Array): { bytes: Uint8Array; removed: string[] } {
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  const removed: string[] = [];
  let orientation = 1;
  let o = 2;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff)
      throw new JobFailure(
        jobError("CORRUPT_FILE", "This JPEG's structure is damaged."),
      );
    const marker = b[o + 1]!;
    if (marker === 0xda) break; // start of scan: the rest is image data
    if (marker === 0xff) {
      o++;
      continue;
    }
    const len = u16be(b, o + 2);
    const seg = b.subarray(o, o + 2 + len);
    const payload = b.subarray(o + 4, o + 2 + len);
    const sig = String.fromCharCode(...payload.subarray(0, 12));
    let drop = false;
    if (marker === 0xe1) {
      drop = true;
      if (sig.startsWith("Exif")) {
        orientation = readExifOrientation(payload);
        removed.push(
          /\x88\x25|\x25\x88/.test(
            String.fromCharCode(...payload.subarray(0, 4096)),
          )
            ? "EXIF (including GPS location)"
            : "EXIF (camera, dates, settings)",
        );
      } else
        removed.push(sig.startsWith("http://ns.adobe") ? "XMP" : "APP1 data");
    } else if (marker === 0xed) {
      drop = true;
      removed.push("IPTC / Photoshop");
    } else if (marker === 0xec) {
      drop = true;
      removed.push("Ducky (APP12)");
    } else if (marker === 0xfe) {
      drop = true;
      removed.push("Comment");
    } else if (marker >= 0xe3 && marker <= 0xef && marker !== 0xee) {
      drop = true;
      removed.push(`APP${marker - 0xe0}`);
    }
    if (!drop) parts.push(seg);
    o += 2 + len;
  }
  if (orientation > 1 && orientation <= 8)
    parts.splice(1, 0, minimalExif(orientation));
  parts.push(b.subarray(o));
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  if (orientation > 1)
    removed.push(
      `(orientation ${orientation} kept so the photo displays upright)`,
    );
  return { bytes: out, removed: [...new Set(removed)] };
}

function stripPng(b: Uint8Array): { bytes: Uint8Array; removed: string[] } {
  const drop = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  const removed: string[] = [];
  let o = 8;
  while (o + 12 <= b.length) {
    const len =
      ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
    const type = String.fromCharCode(...b.subarray(o + 4, o + 8));
    const end = o + 12 + len;
    if (end > b.length)
      throw new JobFailure(jobError("CORRUPT_FILE", "This PNG is truncated."));
    if (drop.has(type))
      removed.push(
        type === "eXIf"
          ? "EXIF"
          : type === "tIME"
            ? "Modification time"
            : "Text chunks",
      );
    else parts.push(b.subarray(o, end));
    o = end;
    if (type === "IEND") break;
  }
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return { bytes: out, removed: [...new Set(removed)] };
}

function stripWebp(b: Uint8Array): { bytes: Uint8Array; removed: string[] } {
  const parts: Uint8Array[] = [];
  const removed: string[] = [];
  let o = 12;
  while (o + 8 <= b.length) {
    const type = String.fromCharCode(...b.subarray(o, o + 4));
    const len =
      (b[o + 4]! | (b[o + 5]! << 8) | (b[o + 6]! << 16) | (b[o + 7]! << 24)) >>>
      0;
    const end = o + 8 + len + (len & 1);
    if (type === "EXIF" || type === "XMP ") removed.push(type.trim());
    else parts.push(b.slice(o, Math.min(end, b.length)));
    o = end;
  }
  const vp8x = parts.find(
    (p) => String.fromCharCode(...p.subarray(0, 4)) === "VP8X",
  );
  if (vp8x) vp8x[8] = vp8x[8]! & ~0x0c; // clear EXIF (0x08) and XMP (0x04) flags
  const size = 4 + parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(8 + size);
  out.set([
    0x52,
    0x49,
    0x46,
    0x46,
    size & 0xff,
    (size >> 8) & 0xff,
    (size >> 16) & 0xff,
    (size >>> 24) & 0xff,
    0x57,
    0x45,
    0x42,
    0x50,
  ]);
  let at = 12;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return { bytes: out, removed };
}

export function stripImageMetadata(
  input: EngineInput,
  kind: "jpeg" | "png" | "webp",
): EngineResult {
  const r =
    kind === "jpeg"
      ? stripJpeg(input.bytes)
      : kind === "png"
        ? stripPng(input.bytes)
        : stripWebp(input.bytes);
  const ext = kind === "jpeg" ? "jpg" : kind;
  return {
    outputs: [
      {
        name: `${stem(input.name)}-clean.${ext}`,
        mime: `image/${kind}`,
        bytes: r.bytes,
      },
    ],
    notes: [
      r.removed.length
        ? `Removed: ${r.removed.join(", ")}.`
        : "No EXIF, GPS, XMP or text metadata was found.",
      "Pixels are untouched: the image was not decoded or re-encoded. Colour profiles are kept.",
    ],
    facts: { "Bytes removed": input.bytes.length - r.bytes.length },
  };
}
