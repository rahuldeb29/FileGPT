import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { detectFile, extensionOf, detectBlob } from "@/core/detect/detect";
import {
  jpegDimensions,
  pngDimensions,
  readDimensions,
  webpDimensions,
} from "@/core/detect/dimensions";
import { sniffKind } from "@/core/detect/signatures";
import { LIMITS } from "@/core/limits";
import { bytes, makeImage } from "./helpers";

describe("sniffKind", () => {
  it.each([
    ["jpeg", bytes([0xff, 0xd8, 0xff, 0xe0])],
    ["png", bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    ["webp", bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 ")],
    ["gif", bytes("GIF89a")],
    ["gif", bytes("GIF87a")],
    ["tiff", bytes([0x49, 0x49, 0x2a, 0x00])],
    ["tiff", bytes([0x4d, 0x4d, 0x00, 0x2a])],
    ["pdf", bytes("%PDF-1.7")],
    ["avif", bytes([0, 0, 0, 0x20], "ftypavif")],
    ["heic", bytes([0, 0, 0, 0x18], "ftypheic")],
    ["bmp", bytes("BM", Array(12).fill(0), [40, 0, 0, 0], Array(10).fill(0))],
    [
      "svg",
      bytes(
        '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      ),
    ],
    ["svg", bytes([0xef, 0xbb, 0xbf], "  <svg width='1'></svg>")],
    ["unknown", bytes("hello world")],
    ["unknown", bytes([])],
    ["unknown", bytes("<html><body></body></html>")],
  ])("detects %s", (kind, data) => {
    expect(sniffKind(data)).toBe(kind);
  });

  it("does not mistake RIFF/WAVE for WebP", () => {
    expect(sniffKind(bytes("RIFF", [0, 0, 0, 0], "WAVEfmt "))).toBe("unknown");
  });

  it("does not treat BM with an implausible header size as BMP", () => {
    expect(
      sniffKind(
        bytes("BM", Array(12).fill(0), [99, 0, 0, 0], Array(10).fill(0)),
      ),
    ).toBe("unknown");
  });
});

describe("dimension parsers on real encoder output", () => {
  it.each([
    ["jpeg", 641, 359],
    ["png", 300, 200],
    ["webp", 333, 111],
  ] as const)("%s %dx%d", async (format, w, h) => {
    const data = await makeImage(format, w, h);
    expect(readDimensions(format, data)).toEqual({ width: w, height: h });
  });

  it("reads lossless WebP (VP8L)", async () => {
    const data = await makeImage("webp", 257, 129, { lossless: true });
    expect(webpDimensions(data)).toEqual({ width: 257, height: 129 });
  });

  it("reads extended WebP (VP8X, with alpha)", async () => {
    const data = await makeImage("webp", 120, 80, { alpha: true });
    expect(String.fromCharCode(...data.subarray(12, 16))).toBe("VP8X");
    expect(webpDimensions(data)).toEqual({ width: 120, height: 80 });
  });

  it("reads progressive JPEG and skips large EXIF/APP segments", async () => {
    const buf = await sharp({
      create: { width: 90, height: 60, channels: 3, background: "#123456" },
    })
      .withMetadata({
        exif: { IFD0: { ImageDescription: "x".repeat(20_000) } },
      })
      .jpeg({ progressive: true })
      .toBuffer();
    expect(jpegDimensions(new Uint8Array(buf))).toEqual({
      width: 90,
      height: 60,
    });
  });

  it("returns null for truncated or malformed headers", async () => {
    const png = await makeImage("png", 10, 10);
    expect(pngDimensions(png.subarray(0, 20))).toBeNull();
    expect(jpegDimensions(bytes([0xff, 0xd8, 0xff]))).toBeNull();
    expect(jpegDimensions(bytes([0xff, 0xd8, 0x00, 0x00]))).toBeNull();
    expect(jpegDimensions(bytes([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBeNull();
    expect(
      webpDimensions(
        bytes("RIFF", [0, 0, 0, 0], "WEBPXXXX", Array(20).fill(0)),
      ),
    ).toBeNull();
    const badIhdr = png.slice();
    badIhdr[12] = 0;
    expect(pngDimensions(badIhdr)).toBeNull();
  });
});

describe("detectFile", () => {
  it("accepts a JPEG and reports format, mime and dimensions", async () => {
    const data = await makeImage("jpeg", 400, 300);
    const r = detectFile(data, "photo.jpg", data.length);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file).toMatchObject({
      format: "jpeg",
      mime: "image/jpeg",
      width: 400,
      height: 300,
      warnings: [],
    });
  });

  it("detects by content and warns on a spoofed extension", async () => {
    const data = await makeImage("png", 50, 40);
    const r = detectFile(data, "actually-png.jpg", data.length);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file.format).toBe("png");
    expect(r.file.warnings.map((w) => w.code)).toEqual(["EXTENSION_MISMATCH"]);
  });

  it("warns when there is no extension", async () => {
    const data = await makeImage("webp", 20, 20);
    const r = detectFile(data, "noext", data.length);
    expect(r.ok && r.file.warnings[0]?.code).toBe("NO_EXTENSION");
  });

  it("accepts all JPEG extension variants without warnings", async () => {
    const data = await makeImage("jpeg", 8, 8);
    for (const name of ["a.jpeg", "a.JPG", "a.jfif", "a.jpe"]) {
      const r = detectFile(data, name, data.length);
      expect(r.ok && r.file.warnings).toEqual([]);
    }
  });

  it.each([
    ["EMPTY_FILE", new Uint8Array(), "e.png", 0],
    [
      "FILE_TOO_LARGE",
      bytes([0xff, 0xd8, 0xff]),
      "big.jpg",
      LIMITS.maxInputBytes + 1,
    ],
    ["UNSUPPORTED_FORMAT", bytes("GIF89a", Array(10).fill(0)), "anim.gif", 16],
    ["UNSUPPORTED_FORMAT", bytes("%PDF-1.4"), "doc.pdf", 8],
    ["UNSUPPORTED_FORMAT", bytes("just text"), "notes.txt", 9],
    ["CORRUPT_FILE", bytes([0xff, 0xd8, 0xff, 0xe0, 0x00]), "broken.jpg", 5],
  ] as const)("rejects with %s", (code, data, name, size) => {
    const r = detectFile(data, name, size);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe(code);
    expect(r.error.message.length).toBeGreaterThan(10);
  });

  it("names the detected kind for unsupported formats", () => {
    const r = detectFile(bytes("GIF89a", Array(10).fill(0)), "x.gif", 16);
    expect(!r.ok && r.error.message).toMatch(/GIF/);
  });

  it("rejects images beyond the pixel limit from the header alone", () => {
    // PNG header claiming 10000×10000.
    const head = bytes(
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      [0, 0, 0, 13],
      "IHDR",
      [0, 0, 0x27, 0x10],
      [0, 0, 0x27, 0x10],
    );
    const r = detectFile(head, "huge.png", 1000);
    expect(!r.ok && r.error.code).toBe("IMAGE_TOO_LARGE");
  });

  it("detectBlob reads only the head of a Blob", async () => {
    const data = await makeImage("png", 31, 17);
    const r = await detectBlob(new Blob([data as BlobPart]), "x.png");
    expect(r.ok && r.file.width).toBe(31);
  });
});

describe("extensionOf", () => {
  it.each([
    ["a.PNG", "png"],
    ["dir/a.b.webp", "webp"],
    ["C:\\x\\y.jpeg", "jpeg"],
    [".hidden", null],
    ["trailing.", null],
    ["none", null],
  ])("%s → %s", (name, ext) => expect(extensionOf(name)).toBe(ext));
});
