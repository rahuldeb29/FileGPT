import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import ExcelJS from "exceljs";
import { zipSync } from "fflate";
import { hash } from "@/worker/rust-compression.json";
import { readOfficePackage, readZipEntries } from "@/worker/rustCompression";
import { compressOfficeOnce } from "@/engines/officeCompress";
import {
  checkPackage,
  getXml,
  readPkg,
  readRels,
  resolveTarget,
  setXml,
  writePkg,
} from "@/engines/ooxml";
import { fixture, nodePlatform } from "./engines-helpers";

const wasm = new WebAssembly.Module(
  readFileSync("public/rust/compression-" + hash + ".wasm"),
);
function open(bytes: Uint8Array, mode: "download" | "package") {
  const { exports } = new WebAssembly.Instance(wasm);
  return readZipEntries(
    exports as unknown as Parameters<typeof readZipEntries>[0],
    bytes,
    mode,
  )!;
}

function session(bytes: Uint8Array) {
  const { exports } = new WebAssembly.Instance(wasm);
  return readOfficePackage(
    exports as unknown as Parameters<typeof readOfficePackage>[0],
    bytes,
  )!;
}

it("keeps a verified worksheet compressed, rejects hidden corruption and isolates edits", () => {
  const text = new TextEncoder().encode("<cell>Καλημέρα</cell>".repeat(25000));
  const sheet = "xl/worksheets/Δ.xml";
  const rels = "xl/_rels/workbook.xml.rels";
  const photo = "xl/media/picture.jpg";
  const data = zipSync({
    [sheet]: [text, { level: 1 }],
    [rels]: [text.slice(0, 6000), { level: 0 }],
    [photo]: [text.slice(0, 64), { level: 0 }],
  });
  const corrupt = data.slice();
  const start = 30 + new TextEncoder().encode(sheet).length;
  corrupt[start + 5] ^= 2;
  expect(() => session(corrupt)).toThrow();
  const source = session(data);
  expect([...source.parts.keys()]).toEqual([rels, photo]);
  const parts = new Map(source.parts);
  parts.set(rels, text.slice(0, 500));
  parts.delete(photo);
  const first = source.write(parts);
  const bytes = new DataView(data.buffer).getUint32(18, true);
  expect(
    Buffer.from(first.subarray(start, start + bytes)).equals(
      data.subarray(start, start + bytes),
    ),
  ).toBe(true);
  const second = source.write(new Map(source.parts));
  const before = open(data, "download");
  const after = open(second, "download");
  const edited = open(first, "download");
  expect(Object.keys(after)).toEqual(Object.keys(before));
  for (const name of Object.keys(before)) {
    expect(Buffer.from(after[name]).equals(before[name])).toBe(true);
  }
  expect(edited[photo]).toBeUndefined();
  expect(Buffer.from(edited[sheet]).equals(text)).toBe(true);
  expect(Buffer.from(edited[rels]).equals(text.subarray(0, 500))).toBe(true);
});

it.each(["deck-a.pptx", "report-a.docx", "sales.xlsx"])(
  "produces identical editable parts to the standard writer on %s",
  async (name) => {
    const input = fixture(name);
    const kind = name.split(".")[1] as "pptx" | "docx" | "xlsx";
    const original = Buffer.from(input.bytes);
    const trial = {
      ...nodePlatform,
      openOfficeZip: async (bytes: Uint8Array) => session(bytes),
    };
    for (const quality of [null, 70]) {
      const settings = { quality, maxDim: quality ? 360 : null };
      const baseline = await compressOfficeOnce(
        input,
        kind,
        settings,
        nodePlatform,
      );
      const result = await compressOfficeOnce(input, kind, settings, trial);
      const expected = readPkg(baseline.bytes, name);
      const actual = readPkg(result.bytes, name);
      expect(checkPackage(actual)).toEqual([]);
      expect([...actual.keys()].sort()).toEqual([...expected.keys()].sort());
      for (const [part, data] of expected)
        expect(Buffer.from(actual.get(part)!).equals(data)).toBe(true);
      expect(original.equals(input.bytes)).toBe(true);
    }
  },
  30000,
);

it.each(["override", "utf16"])(
  "preserves media names when %s prevents safe relationship rewriting",
  async (caseName) => {
    const input = fixture("deck-a.pptx");
    const pkg = readPkg(input.bytes, input.name);
    const duplicate = "ppt/media/duplicate.jpg";
    pkg.set(duplicate, pkg.get("ppt/media/image1.jpg")!.slice());
    const rels = "ppt/slides/_rels/slide2.xml.rels";
    const xml = getXml(pkg, rels)!.replace("../media/image1.jpg", "../media/duplicate.jpg");
    expect(xml).toContain("../media/duplicate.jpg");
    if (caseName === "override") {
      const types = "[Content_Types].xml";
      setXml(pkg, types, getXml(pkg, types)!.replace("</Types>",
        "<Override PartName='/ppt/media/duplicate.jpg' ContentType='image/jpeg'/></Types>"));
      setXml(pkg, rels, xml);
    } else {
      pkg.set(rels, Buffer.from("\uFEFF" + xml.replace(/utf-8/i, "UTF-16"), "utf16le"));
    }
    const result = await compressOfficeOnce(
      { name: input.name, bytes: writePkg(pkg) },
      "pptx",
      { quality: null, maxDim: null },
      { ...nodePlatform, openOfficeZip: async (bytes) => session(bytes) },
    );
    const after = readPkg(result.bytes, input.name);
    expect(result.deduped).toBe(0);
    for (const part of [duplicate, rels, "[Content_Types].xml"])
      expect(Buffer.from(after.get(part)!).equals(pkg.get(part)!)).toBe(true);
  },
  30000,
);

it("only lends stored bytes to immutable package readers, including subarray inputs", () => {
  const png = new Uint8Array(65536).fill(120);
  const archive = zipSync({ "a.png": [png, { level: 0 }], "b.xml": png });
  const backing = new Uint8Array(archive.length + 40);
  backing.set(archive, 17);
  const input = backing.subarray(17, 17 + archive.length);
  const pkg = open(input, "package");
  expect(pkg["a.png"].buffer).toBe(backing.buffer);
  expect(pkg["b.xml"].buffer).not.toBe(backing.buffer);
  const output = open(input, "download");
  const moved = structuredClone(output, {
    transfer: Object.values(output).map((b) => b.buffer),
  });
  for (const part of [...Object.values(pkg), ...Object.values(moved)])
    expect(Buffer.from(part).equals(png)).toBe(true);
  expect(Buffer.from(input).equals(archive)).toBe(true);
});

it("does not cache failed package opens or silently accept bad stored data", async () => {
  const bad = zipSync({ a: [new Uint8Array([48, 49]), { level: 0 }] });
  bad[31] ^= 1;
  const input = { name: "bad.docx", bytes: bad };
  let opens = 0;
  const codec = {
    ...nodePlatform,
    openOfficeZip: async (b: Uint8Array) => {
      opens++;
      return open(b, "package");
    },
  };
  for (let i = 0; i < 2; i++)
    await expect(
      compressOfficeOnce(input, "docx", { quality: null, maxDim: null }, codec),
    ).rejects.toMatchObject({ error: { code: "CORRUPT_FILE" } });
  expect(opens).toBe(2);
});

it("shares a package open between levels, with independently placed Word drawings", async () => {
  const original = fixture("report-a.docx");
  const pkg = readPkg(original.bytes, original.name);
  const body = "word/document.xml",
    relationships = "word/_rels/document.xml.rels";
  const drawing = getXml(pkg, body)!.match(
    /<w:drawing>[\s\S]*?<\/w:drawing>/,
  )![0];
  const copy = drawing
    .replace('id="1"', 'id="77"')
    .replace("rId10", "rId77")
    .replaceAll("2743200", "1371600");
  setXml(pkg, body, getXml(pkg, body)!.replace(drawing, drawing + copy));
  const rel = getXml(pkg, relationships)!.match(
    /<Relationship [^>]*Id="rId10"[^>]*\/>/,
  )![0];
  setXml(
    pkg,
    relationships,
    getXml(pkg, relationships)!.replace(
      rel,
      rel + rel.replace("rId10", "rId77").replace("image1", "image77"),
    ),
  );
  pkg.set("word/media/image77.png", pkg.get("word/media/image1.png")!.slice());
  const input = { name: original.name, bytes: writePkg(pkg) };
  const before = Buffer.from(input.bytes);
  let opens = 0,
    encodes = 0;
  const codec = {
    ...nodePlatform,
    openOfficeZip: async (b: Uint8Array) => {
      opens++;
      return open(b, "package");
    },
    optimisePng: async (b: Uint8Array, side: number | null) => {
      encodes++;
      return nodePlatform.optimisePng(b, side);
    },
  };
  const trials = await Promise.all(
    [null, 160].map((maxDim) =>
      compressOfficeOnce(input, "docx", { quality: 70, maxDim }, codec),
    ),
  );
  expect(opens).toBe(1);
  expect(encodes).toBe(2);
  for (const r of trials) {
    expect(r.deduped).toBe(1);
    const result = readPkg(r.bytes, input.name);
    expect(checkPackage(result)).toEqual([]);
    expect(getXml(result, body)).toBe(getXml(pkg, body));
    const images = readRels(result, body).filter((x) =>
      x.type.endsWith("/image"),
    );
    expect(images.map((x) => resolveTarget(body, x.target))).toEqual([
      "word/media/image1.png",
      "word/media/image1.png",
    ]);
    expect(result.has("word/media/image77.png")).toBe(false);
  }
  expect(before.equals(input.bytes)).toBe(true);
}, 30000);

it("reopens an editable workbook with two image placements, a formula and a hidden sheet", async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Summary");
  sheet.getCell("A1").value = { formula: "2+3", result: 5 };
  sheet.getCell("A1").font = { bold: true };
  book.addWorksheet("Data").state = "hidden";
  const photo = fixture("photo.jpg").bytes;
  for (const range of ["B2:E9", "F8:L12"]) {
    const id = book.addImage({ buffer: new Uint8Array(photo).buffer, extension: "jpeg" });
    sheet.addImage(id, range);
  }
  const input = {
    name: "chart.xlsx",
    bytes: new Uint8Array(await book.xlsx.writeBuffer()),
  };
  let encodes = 0;
  const compressed = await compressOfficeOnce(
    input,
    "xlsx",
    { quality: 65, maxDim: 320 },
    {
      ...nodePlatform,
      openOfficeZip: async (b) => open(b, "package"),
      recodeJpeg: (...args) => {
        encodes++;
        return nodePlatform.recodeJpeg(...args);
      },
    },
  );
  expect(compressed.deduped).toBe(1);
  expect(encodes).toBe(1);
  const parts = readPkg(compressed.bytes, input.name);
  expect(checkPackage(parts)).toEqual([]);
  expect(getXml(parts, "xl/drawings/drawing1.xml")).toBe(
    getXml(readPkg(input.bytes, input.name), "xl/drawings/drawing1.xml"),
  );
  const after = new ExcelJS.Workbook();
  await after.xlsx.load(new Uint8Array(compressed.bytes).buffer);
  expect(after.getWorksheet("Data")!.state).toBe("hidden");
  const summary = after.getWorksheet("Summary")!;
  expect(summary.getCell("A1").value).toEqual({ formula: "2+3", result: 5 });
  expect(summary.getCell("A1").font.bold).toBe(true);
  const placed = summary.getImages();
  expect(placed).toHaveLength(2);
  expect(placed[0].imageId).toBe(placed[1].imageId);
  expect(placed.map((p) => p.range.tl.nativeCol)).toEqual([1, 5]);
}, 30000);
