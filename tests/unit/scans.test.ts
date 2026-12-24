import { describe, expect, it } from "vitest";
import {
  PDFDocument,
  PDFName,
  PDFRawStream,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from "pdf-lib";
import { zlibSync } from "fflate";
import sharp from "sharp";
import { runDocOp } from "@/engines/run";
import { shownSizes } from "@/engines/pdfPlacement";
import { separate } from "@/engines/scanLayers";
import { pdfFiles } from "../../mcp/pdf";
import { nodePlatform } from "./engines-helpers";

/** Lines of small marks with speckle, one bit per pixel, 0 = black. */
function page(width: number, height: number) {
  const stride = (width + 7) >> 3;
  const rows = new Uint8Array(stride * height).fill(255);
  // Blocks that are inked or not at random, with uneven edges, like handwriting.
  const chance = (x: number, y: number) =>
    ((Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663)) >>> 7) % 100;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const wobble = chance(x >> 1, y >> 3) % 3;
      const mark = y % 40 > 12 && chance((x + wobble) >> 3, y >> 3) < 45;
      if (mark) rows[y * stride + (x >> 3)]! &= ~(128 >> (x & 7));
    }
  return rows;
}
async function scan(
  width: number,
  height: number,
  extra: Record<string, unknown> = {},
) {
  const doc = await PDFDocument.create();
  const rows = page(width, height);
  const image = doc.context.stream(zlibSync(rows), {
    Type: "XObject",
    Subtype: "Image",
    Width: width,
    Height: height,
    BitsPerComponent: 1,
    ColorSpace: "DeviceGray",
    Filter: "FlateDecode",
    ...extra,
  });
  const p = doc.addPage([288, 360]);
  p.node.setXObject(PDFName.of("Scan"), doc.context.register(image));
  p.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(144, 0, 0, 180, 20, 30),
    drawObject("Scan"),
    popGraphicsState(),
  );
  return { bytes: await doc.save(), rows };
}
const pictures = (doc: PDFDocument) =>
  doc.context
    .enumerateIndirectObjects()
    .map(([, o]) => o)
    .filter(
      (o): o is PDFRawStream =>
        o instanceof PDFRawStream &&
        o.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Image"),
    );
async function ink(bytes: Uint8Array, width: number, height: number) {
  const api = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = api.getDocument({
    data: bytes.slice(),
    verbosity: 0,
    ...pdfFiles(),
  });
  try {
    const p = await (await task.promise).getPage(1);
    const ops = await p.getOperatorList();
    const id = ops.argsArray[ops.fnArray.indexOf(api.OPS.paintImageXObject)][0];
    const image = await new Promise<{ data: Uint8Array; kind: number } | null>(
      (ok) => p.objs.get(id, ok),
    );
    expect(image).not.toBeNull();
    const { data, kind } = image!;
    if (kind === api.ImageKind.GRAYSCALE_1BPP) return data;
    const size = data.length / (width * height);
    const stride = (width + 7) >> 3;
    const rows = new Uint8Array(stride * height).fill(255);
    for (let i = 0; i < width * height; i++)
      if (data[i * size]! < 128)
        rows[Math.floor(i / width) * stride + ((i % width) >> 3)]! &= ~(
          128 >>
          ((i % width) & 7)
        );
    return rows;
  } finally {
    await task.destroy();
  }
}

describe("scanned pages", () => {
  it("packs a one-bit scan without changing a pixel", async () => {
    const { bytes, rows } = await scan(803, 1000);
    const { outputs } = await runDocOp(
      "pdf-compress",
      [{ name: "scan.pdf", kind: "pdf", bytes }],
      { preset: "lossless" },
      nodePlatform,
    );
    const out = outputs[0]!.bytes;
    expect(out.length).toBeLessThan(bytes.length);
    const [image] = pictures(await PDFDocument.load(out));
    expect(image!.dict.get(PDFName.of("Filter"))).toBe(
      PDFName.of("JBIG2Decode"),
    );
    expect(
      Buffer.from(await ink(out, 803, 1000)).equals(Buffer.from(rows)),
    ).toBe(true);
  }, 30_000);

  it("leaves one-bit pictures with several colour components alone", async () => {
    const { bytes } = await scan(800, 1000, { ColorSpace: "DeviceRGB" });
    const { outputs } = await runDocOp(
      "pdf-compress",
      [{ name: "scan.pdf", kind: "pdf", bytes }],
      { preset: "lossless" },
      nodePlatform,
    );
    const [image] = pictures(await PDFDocument.load(outputs[0]!.bytes));
    expect(image!.dict.get(PDFName.of("Filter"))).toBe(
      PDFName.of("FlateDecode"),
    );
  }, 30_000);
});

describe("how large a picture is shown", () => {
  it("follows the drawing instructions", async () => {
    const { bytes } = await scan(80, 100);
    const [size] = shownSizes(await PDFDocument.load(bytes)).values();
    expect(size!.width).toBeCloseTo(2, 3);
    expect(size!.height).toBeCloseTo(2.5, 3);
  });

  it("claims nothing for a picture that is also used elsewhere", async () => {
    const { bytes } = await scan(80, 100);
    const doc = await PDFDocument.load(bytes);
    const [ref] = shownSizes(doc).keys();
    doc.context.register(
      doc.context.obj({ Resources: { XObject: { Stamp: ref! } } }),
    );
    expect(shownSizes(doc).size).toBe(0);
  });
});

/** A page at 200 dots per inch: cream paper, lines of black marks and one line in red. */
function colourPage(width = 1200, height = 1600) {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const line = Math.floor(y / 40);
      const noise = ((x * 31 + y * 17) % 7) - 3;
      const ink =
        x > 100 &&
        x < 1100 &&
        line > 2 &&
        line < 24 &&
        y % 40 > 12 &&
        y % 40 < 34 &&
        ((x >> 2) * 7 + (y >> 2) * 5 + line * 3) % 11 < 4;
      const colour = ink
        ? line === 10
          ? [190, 25, 30]
          : [25, 25, 28]
        : [248, 244, 232];
      for (let c = 0; c < 3; c++) data[i + c] = colour[c]! + noise;
    }
  return { width, height, channels: 3 as const, data };
}
describe("scan layers", () => {
  it("keeps marks in the ink, their colours, and the colour of the paper", () => {
    const page = colourPage();
    const layers = separate(page, 200)!;
    const k = layers.width / page.width,
      stride = (layers.width + 7) >> 3;
    let wrong = 0,
      seen = 0;
    for (let y = 150; y < 900; y += 3)
      for (let x = 110; x < 1090; x += 3) {
        const dark = page.data[(y * page.width + x) * 3 + 1]! < 120;
        const mx = Math.floor((x + 0.25) * k),
          my = Math.floor((y + 0.25) * k);
        const ink =
          (layers.mask[my * stride + (mx >> 3)]! >> (7 - (mx & 7))) & 1;
        seen++;
        if (dark !== !!ink) wrong++;
      }
    expect(wrong / seen).toBeLessThan(0.02);
    expect(layers.solid).toBeNull();
    const red =
      (Math.floor((420 / page.height) * layers.ink.height) * layers.ink.width +
        (layers.ink.width >> 1)) *
      3;
    expect(layers.ink.data[red]!).toBeGreaterThan(130);
    expect(layers.ink.data[red + 1]!).toBeLessThan(90);
    [248, 244, 232].forEach((v, c) =>
      expect(Math.abs(layers.paper.data[c]! - v)).toBeLessThan(5),
    );
  });

  it("leaves a photo without writing in one piece", () => {
    const { width, height, data } = colourPage(900, 900);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        for (let c = 0; c < 3; c++)
          data[(y * width + x) * 3 + c] =
            128 + 60 * Math.sin(x / 37 + c) + 50 * Math.cos(y / 23 + x / 61);
    expect(separate({ width, height, channels: 3, data }, 200)).toBeNull();
  });

  it("puts a scanned page back together in the same place", async () => {
    const page = colourPage();
    const jpeg = await sharp(page.data, { raw: page })
      .jpeg({ quality: 92 })
      .toBuffer();
    const doc = await PDFDocument.create();
    const p = doc.addPage([432, 576]);
    p.drawImage(await doc.embedJpg(jpeg), { width: 432, height: 576 });
    const bytes = await doc.save();
    const { outputs, notes } = await runDocOp(
      "pdf-compress",
      [{ name: "scan.pdf", kind: "pdf", bytes }],
      { preset: "balanced" },
      nodePlatform,
    );
    expect(outputs[0]!.bytes.length).toBeLessThan(bytes.length * 0.5);
    expect(notes.join(" ")).toMatch(/1 scanned page split into sharp writing/);
    const sizes = [
      ...shownSizes(await PDFDocument.load(outputs[0]!.bytes)).values(),
    ];
    expect(sizes).toHaveLength(2);
    for (const size of sizes) {
      expect(size.width).toBeCloseTo(6, 3);
      expect(size.height).toBeCloseTo(8, 3);
    }
  }, 30_000);
});
