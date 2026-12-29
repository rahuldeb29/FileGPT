import { PDFDict, PDFDocument, PDFName, PDFRawStream, StandardFonts, drawObject } from "pdf-lib";
import sharp from "sharp";
import { expect, test, vi } from "vitest";
import {
  compressOnce,
  deletePages,
  extractPages,
  imagesToPdf,
  organizePdf,
  rotatePages,
  splitPdf,
} from "@/engines/pdf";
import { inventory } from "@/engines/pdfAnalysis";
import { structural } from "@/engines/pdfStructure";
import { pageImages, plainJpeg } from "@/engines/pdfImages";
import { nodePlatform } from "./engines-helpers";

test("a small picture cannot downsample the soft mask of another larger picture", async () => {
  const doc = await PDFDocument.create();
  const props = {Type:"XObject", Subtype:"Image", Width:512, Height:512, BitsPerComponent:8};
  const alpha = Uint8Array.from({length:512*512},(_,i)=>i%2 ? 255 : 0);
  for (const size of [64,640]) {
    const mask = doc.context.register(doc.context.stream(alpha, {...props,ColorSpace:"DeviceGray"}));
    const ref = doc.context.register(doc.context.stream(new Uint8Array(512*512*3).fill(size/4),{...props,ColorSpace:"DeviceRGB", SMask:mask}));
    const page = doc.addPage([700,700]);
    page.node.setXObject(PDFName.of("Photo"),ref);
    page.node.addContentStream(doc.context.register(doc.context.stream(new TextEncoder().encode(`q ${size} 0 0 ${size} 0 0 cm /Photo Do Q`))));
  }
  const input = {name:"masks.pdf",bytes:await doc.save()};
  for(const parallel of [1,2]) {
    const result = await compressOnce(input,{quality:65,maxDim:480},nodePlatform.recodeJpeg,undefined,{parallel});
    expect(result.recoded).toBe(2);
    const reopened = await PDFDocument.load(result.bytes);
    const pictures = pageImages(reopened);
    expect(pictures.length).toBe(2);
    expect(pictures.map(([,p]) => Number(String(p.dict.lookup(PDFName.of("Width")))))).toEqual([144,475]);
    for(const [,picture] of pictures) {
      const mask = picture.dict.lookup(PDFName.of("SMask"));
      if (!(mask instanceof PDFRawStream)) throw Error("Missing alpha channel");
      expect(Number(String(mask.dict.lookup(PDFName.of("Width"))))).toBe(512);
      expect(Buffer.compare(mask.contents,alpha)).toBe(0);
    }
  }
},30000);

async function charts(values: readonly number[]) {
  const doc = await PDFDocument.create();
  for (const value of values) {
    const data = new Uint8Array(256 * 256).fill(128);
    data[800] = value;
    const ref = doc.context.register(doc.context.stream(data, {
      Type: "XObject", Subtype: "Image", Width: 256, Height: 256,
      BitsPerComponent: 8, ColorSpace: "DeviceGray",
    }));
    const page = doc.addPage([512,512]);
    page.node.setXObject(PDFName.of("Chart"), ref);
    page.pushOperators(drawObject("Chart"));
  }
  return { name: "charts.pdf", bytes: await doc.save() };
}

test("interleaved equal-length streams only share exact matches, even without qpdf", async () => {
  const values = [1,2,1,3,2];
  const input = await charts(values);
  const original = input.bytes.slice();
  const { bytes, info } = await structural(input.bytes);
  expect(info.duplicates.size).toBe(2);
  expect(bytes.length).toBeLessThan(input.bytes.length - 2 * 256 * 256);
  const doc = await PDFDocument.load(bytes);
  expect(pageImages(doc)).toHaveLength(3);
  expect(doc.getPages().map((page) => {
    const objects = page.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
    const stream = objects.lookup(PDFName.of("Chart"));
    if (!(stream instanceof PDFRawStream)) throw Error("Missing chart stream");
    return stream.contents[800];
  })).toEqual(values);
  expect(Buffer.compare(original,input.bytes)).toBe(0);
});

test("overlapping compression trials keep their own embedded JPEGs after a warm-up", async () => {
  const input = await charts([90]);
  const sources = pageImages(await PDFDocument.load(input.bytes));
  const raw = sources[0]![1].contents;
  const levels = [20,90];
  const encoded = await Promise.all(levels.map(quality =>
    sharp(raw, {raw:{width:256,height:256,channels:1}}).jpeg({quality}).toBuffer()
  ));
  const run = (i: number) => compressOnce(input, {quality:levels[i],maxDim:null}, async () =>
    ({bytes: encoded[i],width:256,height:256}));
  expect(Buffer.compare(encoded[0], encoded[1])).not.toBe(0);
  await run(0);
  for (const [i, result] of (await Promise.all([run(0), run(1)])).entries()) {
    const [[,image]] = pageImages(await PDFDocument.load(result.bytes));
    expect(Buffer.compare(image.contents, encoded[i])).toBe(0);
  }
});

test("a cancelled parallel trial drains encoders and restores resources before a retry", async () => {
  const input = await charts([1,2]);
  const originals = pageImages(await PDFDocument.load(input.bytes)).map(([,s]) => s.contents);
  const level = {quality: 65, maxDim: null};
  const encoded = await Promise.all(originals.map(raw =>
    sharp(raw, {raw: {width:256,height:256,channels:1}}).jpeg({quality:65}).toBuffer()
  ));
  let finished = 0;
  const first = compressOnce(input,level,async bytes => {
    if (bytes[800] === 2) await new Promise(resolve => setTimeout(resolve, 20));
    finished++;
    return {bytes: encoded[bytes[800] - 1],width:256,height:256};
  },undefined,{parallel:2, done: () => { throw Error("cancelled"); }});
  const observations: number[] = [];
  const retry = compressOnce(input,level,async bytes => {
    observations.push(finished);
    return bytes[800] === 1 ? {bytes:encoded[0],width:256,height:256} : null;
  });
  await expect(first).rejects.toThrow("cancelled");
  const recovered = await PDFDocument.load((await retry).bytes);
  expect(observations).toEqual([2,2]);
  const images = pageImages(recovered);
  expect(Buffer.compare(images[0][1].contents,encoded[0])).toBe(0);
  expect(Buffer.compare(images[1][1].contents,originals[1])).toBe(0);
});

test("native compression reuses its verified PDF graph for image trials", async () => {
  const input = await charts([1,2,1]);
  const load = vi.spyOn(PDFDocument, "load");
  try {
    const keep = async () => null;
    const first = await compressOnce(input, {quality:70,maxDim:null},keep);
    const second = await compressOnce(input, {quality:45,maxDim:null},keep);
    expect(first.images).toBe(2);
    expect(second.bytes).toEqual(first.bytes);
    // Parse the source and independently reopen the optimized candidate once.
    expect(load).toHaveBeenCalledTimes(2);
  } finally {
    load.mockRestore();
  }
});

test("images to PDF embeds exact duplicate bytes once and keeps page order", async () => {
  const make = (background:string) => sharp({
    create:{width:80,height:40,channels:3,background}
  });
  const red = new Uint8Array(await make("red").jpeg().toBuffer());
  const blue = new Uint8Array(await make("blue").jpeg().toBuffer());
  const webp = new Uint8Array(await make("green").webp().toBuffer());
  const inputs = [red,webp,blue,red.slice(),webp.slice()].map((bytes,i) => ({
    name: i === 3 ? "other.jpg" : "photo.jpg", bytes, kind: i === 1 || i === 4 ? "webp" : "jpeg"
  }));
  let conversions = 0;
  const {outputs} = await imagesToPdf(inputs,{paper:"fit",orientation:"auto",marginMm:0},async bytes => {
    conversions++;
    return new Uint8Array(await sharp(bytes).png().toBuffer());
  });
  const doc = await PDFDocument.load(outputs[0].bytes);
  expect(doc.getPageCount()).toBe(5);
  expect(conversions).toBe(1);
  expect(pageImages(doc)).toHaveLength(3);
  const images = doc.getPages().map(page => {
    expect(page.getSize()).toEqual({width:80,height:40});
    const objects = page.node.Resources()!.lookup(PDFName.of("XObject"),PDFDict);
    expect(objects.keys()).toHaveLength(1);
    const stream = objects.lookup(objects.keys()[0]);
    if (!(stream instanceof PDFRawStream)) throw Error("Missing picture stream");
    return stream;
  });
  expect(images[0].contents).toEqual(red);
  expect(images[2].contents).toEqual(blue);
  expect(images[3]).toBe(images[0]);
  expect(images[4]).toBe(images[1]);
});

async function report(name: string, count: number) {
  const doc = await PDFDocument.create();
  const jpeg = await sharp({
    create: { width: 12, height: 14, channels: 3, background: "#d83050" },
  }).jpeg().toBuffer();
  const logo = await doc.embedJpg(new Uint8Array(jpeg));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < count; i++) {
    const p = doc.addPage([320 + i, 500]);
    p.drawImage(logo, { x: 20, y: 30 });
    p.drawText(name + "-" + i, { font, x: 20, y: 160 });
  }
  return { name, bytes: await doc.save() };
}

test("one source parse per split, extraction, deletion and rotation", async () => {
  const input = await report("report.pdf", 6);
  const original = input.bytes.slice();
  const load = vi.spyOn(PDFDocument, "load");
  try {
    const split = await splitPdf(input, "every", "", 2);
    const extract = await extractPages(input, "3-5");
    const removed = await deletePages(input, "2-5");
    const rotated = await rotatePages(input, 90, "3");
    expect(load.mock.calls.filter(([data]) => data === input.bytes)).toHaveLength(4);
    const outputs = [...split.outputs, ...extract.outputs, ...removed.outputs, ...rotated.outputs];
    const docs = await Promise.all(outputs.map((out) => PDFDocument.load(out.bytes)));
    expect(docs.map((doc) => doc.getPageCount())).toEqual([2, 2, 2, 3, 2, 6]);
    for (const doc of docs) expect(pageImages(doc)).toHaveLength(1);
    expect(docs[5].getPages().map((p) => p.getRotation().angle)).toEqual([0, 0, 90, 0, 0, 0]);
    expect(input.bytes).toEqual(original);
  } finally {
    load.mockRestore();
  }
});

test("shared resources stay scoped to each donor, including interleaving, blanks and duplicates", async () => {
  const a = await report("a.pdf", 3);
  const b = await report("b.pdf", 2);
  const plan = [
    {file: 0, page: 2, rotate: 90},
    {file: 1, page: 1, rotate: 0},
    {file: 0, page: 0, rotate: 180, blank: {width: 400, height: 600}},
    {file: 0, page: 2, rotate: 270},
    {file: 1, page: 0, rotate: 0},
  ];
  const { outputs } = await organizePdf([a, b], plan);
  const doc = await PDFDocument.load(outputs[0].bytes);
  expect(pageImages(doc)).toHaveLength(2);
  expect(doc.getPages().map((p) => [p.getWidth(), p.getRotation().angle])).toEqual([
    [322, 90], [321, 0], [400, 180], [322, 270], [320, 0],
  ]);
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: outputs[0].bytes.slice(), verbosity: 0 });
  try {
    const pdf = await task.promise;
    const labels = ["a.pdf-2", "b.pdf-1", "", "a.pdf-2", "b.pdf-0"];
    for (const [i, label] of labels.entries()) {
      const p = await pdf.getPage(i + 1);
      const text = await p.getTextContent();
      expect(text.items.map((t) => "str" in t ? t.str : "").join("")).toBe(label);
      expect((await p.getOperatorList()).fnArray.includes(OPS.paintImageXObject)).toBe(!!label);
    }
  } finally {
    await task.destroy();
  }
}, 15000);

test("PDF inventory counts revision markers without reading outside the input view", async () => {
  const doc = await PDFDocument.load((await report("r.pdf", 1)).bytes);
  const bytes = new TextEncoder().encode("startxrefstartstartxref!startxrefstartxref");
  expect(inventory(doc, bytes.subarray(9, -9)).revisions).toBe(2);
  expect(inventory(doc, new Uint8Array([115])).revisions).toBe(0);
});

test("copies of an annotated page have independent annotations", async () => {
  const input = await report("a.pdf", 1);
  const source = await PDFDocument.load(input.bytes);
  const note = source.context.register(source.context.obj({
    Type: "Annot", Subtype: "Text", Rect: [10,10,20,20],
  }));
  source.getPage(0).node.addAnnot(note);
  input.bytes = await source.save();
  const entry = { file: 0, page: 0, rotate: 0 };
  const { outputs } = await organizePdf([input], [entry, entry]);
  const doc = await PDFDocument.load(outputs[0].bytes);
  const [first, second] = doc.getPages().map(p => p.node.Annots()!);
  expect(first.size()).toBe(1);
  expect(second.size()).toBe(1);
  expect(first.get(0)).not.toBe(second.get(0));
});

test("organizing with no explicit plan retains input and page order", async () => {
  const a = await report("a.pdf", 3);
  const b = await report("b.pdf", 2);
  const { outputs } = await organizePdf([a, b], undefined);
  const doc = await PDFDocument.load(outputs[0].bytes);
  expect(doc.getPages().map(p => p.getWidth())).toEqual([320,321,322,320,321]);
  expect(pageImages(doc)).toHaveLength(2);
});

test("borrow a plain JPEG while still removing decoder-sensitive metadata", async () => {
  const doc = await PDFDocument.load((await report("r.pdf", 1)).bytes);
  const stream = pageImages(doc)[0][1];
  const bytes = stream.contents;
  expect(plainJpeg(bytes)?.bytes).toBe(bytes);
  const segment = [255, 225, 0, 4, 1, 2, 255, 226, 0, 4, 3, 4];
  const marked = Uint8Array.from([...bytes.subarray(0, 2), ...segment, ...bytes.subarray(2)]);
  const file = plainJpeg(marked)!;
  expect(file.bytes).toEqual(bytes);
  expect(marked.length).toBe(bytes.length + segment.length);
  expect(await sharp(file.bytes).metadata()).toMatchObject({width: 12, height: 14});
  expect(plainJpeg(marked.subarray(0, 7))).toBeNull();
});
