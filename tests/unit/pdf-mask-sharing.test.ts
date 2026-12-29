import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  StandardFonts,
  rgb,
} from "pdf-lib";
import { expect, test } from "vitest";
import { compressOnce } from "@/engines/pdf";
import { nodePlatform } from "./engines-helpers";

const side = 256;
const N = PDFName.of;
const stripes = Uint8Array.from({ length: side ** 2 }, (_, i) => (i % 4) * 85);
type Usage = "visible" | "deduplicated" | "soft";

async function fixture(usage: Usage) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const gray = () =>
    doc.context.register(
      doc.context.stream(stripes, {
        Type: "XObject",
        Subtype: "Image",
        Width: side,
        Height: side,
        BitsPerComponent: 8,
        ColorSpace: "DeviceGray",
      }),
    );
  const mask = gray();
  // A flat black subject makes the partial alpha stripes the only variation
  // in rendered colour. JPEG recompression cannot hide their loss as noise.
  const subject = (width: number) =>
    doc.context.register(
      doc.context.stream(new Uint8Array(width * width * 3), {
        Type: "XObject",
        Subtype: "Image",
        Width: width,
        Height: width,
        BitsPerComponent: 8,
        ColorSpace: "DeviceRGB",
        SMask: mask,
      }),
    );
  const draw = (ref: PDFRef, size: number, label: string) => {
    const page = doc.addPage([side, side + 32]);
    page.node.setXObject(N("Chart"), ref);
    page.node.addContentStream(
      doc.context.register(
        doc.context.stream(
          new TextEncoder().encode(`q ${size} 0 0 ${size} 0 0 cm /Chart Do Q`),
        ),
      ),
    );
    page.drawRectangle({
      x: 0,
      y: side,
      width: side,
      height: 4,
      color: rgb(1, 0, 0),
    });
    page.drawText(label, { x: 8, y: side + 10, size: 12, font });
  };
  draw(subject(side), 48, "Small");
  // A gray XObject is legal both as a visible image and as a soft mask.
  // Equal streams may also acquire this dual role after the structural pass.
  const large =
    usage === "visible"
      ? mask
      : usage === "deduplicated"
        ? gray()
        : subject(512);
  draw(large, side, "Large");
  draw(large, side / 2, "Repeat");
  return { name: usage + ".pdf", bytes: await doc.save() };
}

async function render(bytes: Uint8Array, label: string) {
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: bytes.slice(),
    standardFontDataUrl:
      resolve("node_modules/pdfjs-dist/standard_fonts") + "/",
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    expect(doc.numPages).toBe(3);
    const frames = [];
    for (const [i, title] of ["Small", "Large", "Repeat"].entries()) {
      const page = await doc.getPage(i + 1);
      const text = await page.getTextContent();
      expect(text.items.map((t) => ("str" in t ? t.str : "")).join("")).toBe(
        title,
      );
      const ops = await page.getOperatorList();
      expect(ops.fnArray).toContain(OPS.constructPath);
      const viewport = page.getViewport({ scale: 1 });
      const canvas = createCanvas(viewport.width, viewport.height);
      await page.render({
        viewport,
        canvas: canvas as unknown as HTMLCanvasElement,
      }).promise;
      const context = canvas.getContext("2d");
      const pixels = context.getImageData(
        0,
        0,
        canvas.width,
        canvas.height,
      ).data;
      frames.push(
        Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength),
      );
      if (process.env.FILEGPT_MASK_EVIDENCE === "1") {
        const dir = "test-results/pdf-mask";
        mkdirSync(dir, { recursive: true });
        writeFileSync(
          `${dir}/${label}-${title}.png`,
          canvas.toBuffer("image/png"),
        );
      }
      page.cleanup();
    }
    return frames;
  } finally {
    await task.destroy();
  }
}

test.each(["visible", "deduplicated", "soft"] as const)(
  "compression preserves every consumer of a %s shared mask",
  async (usage) => {
    const input = await fixture(usage);
    const before = await render(input.bytes, usage + "-source");
    // Confirm that PDF.js actually showed both extremes and partial alpha.
    const start = 40 * side * 4;
    const row = Array.from({ length: 4 }, (_, x) => before[1][start + 4 * x]);
    expect(row).toEqual(
      usage === "soft" ? [255, 170, 85, 0] : [0, 85, 170, 255],
    );
    for (const [quality, parallel] of [
      [65, 2],
      [91, 1],
    ]) {
      const result = await compressOnce(
        input,
        { quality, maxDim: 360 },
        nodePlatform.recodeJpeg,
        undefined,
        { parallel },
      );
      expect(result.recoded).toBe(usage === "soft" ? 2 : 1);
      expect(result.resized).toBe(result.recoded);
      const after = await render(result.bytes, usage + "-" + quality);
      const changed = before.map((pixels, page) => {
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4)
          if (pixels.readUInt32LE(i) !== after[page].readUInt32LE(i)) count++;
        return count;
      });
      expect(changed).toEqual([0, 0, 0]);
      const doc = await PDFDocument.load(result.bytes);
      const images = doc.getPages().map((page) => {
        const resources = page.node.Resources()!.lookup(N("XObject"), PDFDict);
        const image = resources.lookup(N("Chart"));
        if (!(image instanceof PDFRawStream)) throw Error("Missing image");
        return image;
      });
      const mask = images[0].dict.lookup(N("SMask"));
      if (!(mask instanceof PDFRawStream)) throw Error("Missing mask");
      expect(images[2]).toBe(images[1]);
      expect(
        usage === "soft" ? images[1].dict.lookup(N("SMask")) : images[1],
      ).toBe(mask);
      expect(Number(String(mask.dict.lookup(N("Width"))))).toBe(side);
      expect(Number(String(mask.dict.lookup(N("Height"))))).toBe(side);
      expect(Buffer.compare(mask.contents, stripes)).toBe(0);
    }
  },
  30000,
);
