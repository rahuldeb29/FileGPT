import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, PDFName, StandardFonts, drawObject } from "pdf-lib";
import { scanEncoder } from "@/worker/rustPdf";
import { hash } from "@/worker/rust-pdf.json";

const N = PDFName.of;
const ascii = (text: string) => new TextEncoder().encode(text);
async function newFixture() {
  const doc = await PDFDocument.create();
  const time = new Date("2026-12-29T00:00:00Z");
  doc.setCreationDate(time);
  doc.setModificationDate(time);
  return doc;
}

export function wasmScan() {
  const wasm = readFileSync("public/rust/pdf-" + hash + ".wasm");
  const instance = new WebAssembly.Instance(new WebAssembly.Module(wasm));
  return {
    encode: scanEncoder(instance),
    memory: instance.exports.memory as WebAssembly.Memory,
  };
}

export async function receipt(mixed: boolean | "photo" = false, flate = true) {
  const width = 1013,
    height = 1427;
  const canvas = createCanvas(width, height);
  const c = canvas.getContext("2d");
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, width, height);
  c.fillStyle = "#000000";
  c.font = "15px Arial";
  for (let y = 44; y < 1090; y += 21) {
    c.fillText(
      "Item 01845    Invoice " +
        y +
        "    109.90     68.55     0.01     8.90     00123    Balance 18.25",
      30,
      y,
    );
    c.fillRect(28, y + 3, 875, 1);
  }
  c.strokeStyle = "#2460bc";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(90, 1180);
  c.bezierCurveTo(340, 1010, 30, 1320, 530, 1150);
  c.stroke();
  c.strokeStyle = c.fillStyle = "#bf1220";
  c.strokeRect(765, 1160, 142, 85);
  c.font = "32px Arial";
  c.fillText("PAID", 795, 1210);
  const raw = c.getImageData(0, 0, width, height).data;
  // Simulate a scanner's limited palette before writing the source PDF.
  const rgb = new Uint8Array(width * height * 3);
  for (let p = 0; p < width * height; p++)
    for (let ch = 0; ch < 3; ch++)
      rgb[p * 3 + ch] = Math.round(raw[p * 4 + ch] / 85) * 85;
  if (mixed === "photo") {
    const { default: sharp } = await import("sharp");
    const patch = await sharp("tests/fixtures/docs/photo.jpg")
      .resize(360, 294)
      .removeAlpha()
      .toColourspace("srgb")
      .raw()
      .toBuffer();
    for (let row = 0; row < 294; row++)
      rgb.set(
        patch.subarray(row * 1080, (row + 1) * 1080),
        ((690 + row) * width + 631) * 3,
      );
  } else if (mixed)
    for (let i = 0; i < 512; i++) {
      rgb[i * 3] = i & 255;
      rgb[i * 3 + 1] = i >> 8;
    }
  const doc = await newFixture(),
    page = doc.addPage([width, height]);
  const properties = {
    Type: "XObject",
    Subtype: "Image",
    Width: width,
    Height: height,
    BitsPerComponent: 8,
    ColorSpace: "DeviceRGB",
  };
  const image = flate
    ? doc.context.flateStream(rgb, properties)
    : doc.context.stream(rgb, properties);
  page.node.setXObject(N("Scan"), doc.context.register(image));
  page.node.addContentStream(
    doc.context.register(
      doc.context.stream(
        ascii("q " + width + " 0 0 " + height + " 0 0 cm /Scan Do Q"),
      ),
    ),
  );
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("Invoice 01845 109.90 68.55 0.01", {
    font,
    x: 30,
    y: 1383,
    opacity: 0,
    size: 15,
  });
  return { bytes: await doc.save(), rgb };
}

export async function stationery(pages: number) {
  const doc = await newFixture();
  const commands = ascii(
    Array.from(
      { length: 180 },
      (_, i) =>
        (i % 3 ? "0.2 0.4 0.9" : "1 0.4 0.1") +
        " rg 10 " +
        (i + 10) +
        " " +
        (10 + (i % 60)) +
        " 0.7 re f",
    ).join("\n"),
  );
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([272, 210]);
    const form = doc.context.register(
      doc.context.stream(commands, {
        Type: "XObject",
        Subtype: "Form",
        BBox: [0, 0, 272, 210],
        Resources: {},
        Group: { S: "Transparency", CS: "DeviceRGB", I: true },
      }),
    );
    page.node.setXObject(N("Lines"), form);
    page.pushOperators(drawObject("Lines"));
    page.drawText("Order " + i, { size: 13, x: 90, y: 150 });
  }
  return doc.save();
}

export async function renderPdf(bytes: Uint8Array, scale = 1) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: bytes.slice(),
    verbosity: 0,
    standardFontDataUrl:
      resolve("node_modules/pdfjs-dist/standard_fonts") + "/",
  });
  try {
    const reader = await task.promise;
    const frames = [];
    for (let i = 1; i <= reader.numPages; i++) {
      const page = await reader.getPage(i);
      const text = (await page.getTextContent()).items
        .map((item) => ("str" in item ? item.str : ""))
        .join("");
      const viewport = page.getViewport({ scale });
      const canvas = createCanvas(
        Math.ceil(viewport.width),
        Math.ceil(viewport.height),
      );
      await page.render({
        viewport,
        canvas: canvas as unknown as HTMLCanvasElement,
      }).promise;
      const data = canvas
        .getContext("2d")
        .getImageData(0, 0, canvas.width, canvas.height).data;
      frames.push({ text, data: Buffer.from(data) });
      page.cleanup();
    }
    return frames;
  } finally {
    await task.destroy();
  }
}
