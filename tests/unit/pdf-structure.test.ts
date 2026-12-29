import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
} from "pdf-lib";
import { expect, test } from "vitest";
import { pageImages, readImage } from "@/engines/pdfImages";
import { structural } from "@/engines/pdfStructure";
import { inventory } from "@/engines/pdfAnalysis";
import { receipt, renderPdf, stationery, wasmScan } from "../pdfStructureCases";

const N = PDFName.of;
const encoder = async () => wasmScan().encode;

test("image reuse respects page-local colours, default overrides and non-paint consumers", async () => {
  const doc = await PDFDocument.create(),
    ctx = doc.context;
  const props = {
    Type: "XObject",
    Subtype: "Image",
    Width: 1,
    Height: 1,
    BitsPerComponent: 8,
  };
  for (const swatch of ["ff0000", "0000ff"]) {
    const page = doc.addPage([32, 32]);
    page.node.Resources()!.set(
      N("ColorSpace"),
      ctx.obj({
        Ink: ["Indexed", "DeviceRGB", 0, PDFHexString.of(swatch)],
      }),
    );
    const img = (name: string, data: number[]) =>
      ctx.register(
        ctx.stream(Uint8Array.from(data), { ...props, ColorSpace: name }),
      );
    page.node.setXObject(N("Tint"), img("Ink", [0]));
    const stamp = img("DeviceGray", [45]);
    page.node.setXObject(N("Stamp"), stamp);
    page.node.addAnnot(
      ctx.register(
        ctx.obj({
          Type: "Annot",
          Subtype: "Widget",
          Rect: [0, 0, 2, 2],
          MK: { I: stamp },
        }),
      ),
    );
    const calibrated = doc.addPage([32, 32]);
    calibrated.node.Resources()!.set(
      N("ColorSpace"),
      ctx.obj({
        DefaultRGB: ["CalRGB", { WhitePoint: [0.95, 1, 1.09] }],
      }),
    );
    calibrated.node.setXObject(N("RGB"), img("DeviceRGB", [1, 2, 3]));
  }
  const bytes = await doc.save();
  const info = inventory(await PDFDocument.load(bytes), bytes);
  expect(info.duplicates.size).toBe(0);
  expect(info.scanRefs.size).toBe(0);
});

test("image identity requires exact pixels, geometry, decode settings and mask references", async () => {
  const doc = await PDFDocument.create(),
    ctx = doc.context;
  const page = doc.addPage([32, 32]);
  const props = {
    Type: "XObject",
    Subtype: "Image",
    Width: 3,
    Height: 2,
    BitsPerComponent: 8,
    ColorSpace: "DeviceGray",
  };
  const image = (value: number, overrides = {}) =>
    ctx.register(
      ctx.stream(new Uint8Array(6).fill(value), { ...props, ...overrides }),
    );
  const mask = image(128),
    alternative = image(129);
  const original = image(43),
    match = image(43);
  const masked = image(43, { SMask: mask }),
    different = image(43, { SMask: alternative });
  page.node.Resources()!.set(
    N("XObject"),
    ctx.obj({
      original,
      match,
      masked,
      different,
      rotated: image(43, { Width: 2, Height: 3 }),
      inverted: image(43, { Decode: [1, 0] }),
      smooth: image(43, { Interpolate: true }),
      other: image(42),
    }),
  );
  const bytes = await doc.save();
  const { duplicates } = inventory(await PDFDocument.load(bytes), bytes);
  expect([...duplicates]).toEqual([[match, original]]);
});

test("lossless Rust selectors preserve fine strokes, coloured marks and OCR at two zooms", async () => {
  const { bytes, rgb } = await receipt();
  const source = bytes.slice();
  const result = await structural(bytes, undefined, encoder);
  expect(Buffer.compare(source, bytes)).toBe(0);
  expect(result.bytes.length).toBeLessThan(bytes.length);
  const [[, image]] = pageImages(await PDFDocument.load(result.bytes));
  expect(String(image.dict.get(N("ColorSpace")))).toContain("/Indexed");
  const read = readImage(image);
  if ("skip" in read) throw Error(read.skip);
  expect(Buffer.compare(read.data, rgb)).toBe(0);
  for (const scale of [1, 0.43]) {
    const [before] = await renderPdf(bytes, scale);
    const [after] = await renderPdf(result.bytes, scale);
    expect(before.text).toContain("01845 109.90 68.55 0.01");
    expect(after.text).toBe(before.text);
    expect(Buffer.compare(before.data, after.data)).toBe(0);
  }
}, 60_000);

test("an extra rare colour, a mask or an unavailable module never permits a synthesized scan", async () => {
  const { bytes } = await receipt(true);
  let count = 0;
  const result = await structural(bytes, undefined, async () => {
    count++;
    return wasmScan().encode;
  });
  expect(count).toBe(1);
  const [[, original]] = pageImages(await PDFDocument.load(bytes));
  const [[, after]] = pageImages(await PDFDocument.load(result.bytes));
  expect(Buffer.compare(original.contents, after.contents)).toBe(0);
  const protectedDoc = await PDFDocument.load(bytes);
  const [[, image]] = pageImages(protectedDoc);
  image.dict.set(N("Mask"), protectedDoc.context.obj([0, 0, 0, 0, 0, 0]));
  const protectedBytes = await protectedDoc.save();
  await structural(protectedBytes, undefined, async () => {
    count++;
    return undefined;
  });
  expect(count).toBe(1);
  const simple = await receipt();
  const plain = await structural(simple.bytes, undefined, async () => {
    throw Error("unavailable");
  });
  expect(
    pageImages(await PDFDocument.load(plain.bytes))[0][1].dict.get(
      N("ColorSpace"),
    ),
  ).toBe(N("DeviceRGB"));
}, 60_000);

test("repeated vector Forms with transparency share a stream while every page keeps its text", async () => {
  const bytes = await stationery(4);
  const result = await structural(bytes);
  expect(result.bytes.length).toBeLessThan(bytes.length / 2);
  const doc = await PDFDocument.load(result.bytes);
  const forms = doc
    .getPages()
    .map((page) =>
      page.node.Resources()!.lookup(N("XObject"), PDFDict).lookup(N("Lines")),
    );
  expect(forms[0]).toBeInstanceOf(PDFRawStream);
  expect(new Set(forms).size).toBe(1);
  const before = await renderPdf(bytes),
    after = await renderPdf(result.bytes);
  expect(after.length).toBe(4);
  for (const [i, frame] of after.entries()) {
    expect(frame.text).toBe("Order " + i);
    expect(Buffer.compare(frame.data, before[i].data)).toBe(0);
  }
}, 60_000);

test("resource order is immaterial, while forms, font encoding, alpha and outside consumers are distinct", async () => {
  const doc = await PDFDocument.create(),
    ctx = doc.context;
  const page = doc.addPage([20, 20]);
  const resources = page.node.Resources()!;
  const commands = new TextEncoder().encode("0 0 12 12 re f");
  const form = {
    Type: "XObject",
    Subtype: "Form",
    BBox: [0, 0, 12, 12],
    Resources: {},
  };
  const origin = ctx.register(ctx.stream(commands, form));
  const reordered = ctx.register(
    ctx.stream(commands, {
      Resources: {},
      BBox: form.BBox,
      Type: "XObject",
      Subtype: "Form",
    }),
  );
  const shifted = ctx.register(
    ctx.stream(commands, { ...form, Matrix: [1, 0, 0, 1, 2, 0] }),
  );
  const tagged = ctx.register(
    ctx.stream(commands, { ...form, StructParents: 0 }),
  );
  const appearance = ctx.register(ctx.stream(commands, form));
  resources.set(
    N("XObject"),
    ctx.obj({ origin, reordered, shifted, tagged, appearance }),
  );
  const annotation = ctx.register(
    ctx.obj({
      Type: "Annot",
      Subtype: "Stamp",
      Rect: [0, 0, 2, 2],
      AP: { N: appearance },
    }),
  );
  page.node.addAnnot(annotation);
  const state = (alpha: number) =>
    ctx.register(ctx.obj({ Type: "ExtGState", ca: alpha }));
  const alpha = state(0.3),
    same = state(0.3),
    other = state(0.8);
  resources.set(N("ExtGState"), ctx.obj({ alpha, same, other }));
  const ff = (Encoding: string) =>
    ctx.register(
      ctx.obj({
        Type: "Font",
        Subtype: "Type1",
        BaseFont: "Helvetica",
        Encoding,
      }),
    );
  const a = ff("WinAnsiEncoding"),
    b = ff("WinAnsiEncoding"),
    c = ff("MacRomanEncoding");
  resources.set(N("Font"), ctx.obj({ a, b, c }));
  const source = await doc.save();
  const { duplicates } = inventory(await PDFDocument.load(source), source);
  expect(duplicates.size).toBe(3);
  expect(duplicates.get(reordered)).toBe(origin);
  expect(duplicates.get(same)).toBe(alpha);
  expect(duplicates.get(b)).toBe(a);
  for (const ref of [shifted, tagged, appearance, other, c])
    expect(duplicates.has(ref)).toBe(false);
});
