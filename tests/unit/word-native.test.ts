import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { markPageFields } from "@/lib/wordPreview";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import sharp from "sharp";
import { expect, test } from "vitest";
import { checkPackage, getXml, readPkg, readRels, resolveTarget } from "@/engines/ooxml";
import { analyzePage } from "@/engines/pdfAnalysis";
import { pdfWord } from "@/engines/pdfWord";
import { readableFont } from "@/engines/word/cff";
import { texFont } from "@/engines/word/fonts";
import { readContent } from "@/engines/word/page";

type Draw = (doc: PDFDocument) => Promise<void>;
async function open(draw: Draw) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  await draw(doc);
  const bytes = await doc.save();
  const api = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const reader = await api.getDocument({
    data: bytes.slice(),
    verbosity: 0,
    fontExtraProperties: true,
  }).promise;
  return { bytes, reader };
}
async function convert(draw: Draw, mode?: string) {
  const { bytes, reader } = await open(draw);
  try {
    const file = await pdfWord(
      { name: "sample.pdf", bytes },
      reader,
      Array.from({ length: reader.numPages }, (_, i) => i),
      () => {},
      new AbortController().signal,
      {
        mode,
        loadAsset: async (path) =>
          new Uint8Array(readFileSync(join("public", path))),
      },
    );
    return readPkg(file.bytes, file.name);
  } finally {
    await reader.loadingTask.destroy();
  }
}
const visible = (xml: string) =>
  [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)]
    .map((m) => m[1])
    .join("");

test("repeated pictures share bytes while similar JPEGs retain their own pixels", async () => {
  const first = readFileSync(join("tests", "fixtures", "docs", "photo.jpg"));
  const second = Buffer.from(first);
  // Change the first quantization table outside the fingerprint's sampled bytes.
  const table = first.indexOf(Buffer.from([0xff, 0xdb]));
  expect(table).toBeGreaterThan(0);
  second[table + 5] = 32;
  const pixels = (photo: Buffer) => sharp(photo).raw().toBuffer();
  expect((await pixels(first)).equals(await pixels(second))).toBe(false);
  const photos = [first, second, first];
  const pkg = await convert(async (doc) => {
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const [i, photo] of photos.entries()) {
      const page = doc.addPage([595, 842]);
      page.drawText("Photo page " + (i + 1), { x: 40, y: 800, size: 16, font });
      page.drawImage(await doc.embedJpg(photo), { x: 20, y: 200, width: 555, height: 370 });
    }
  });
  expect(checkPackage(pkg)).toEqual([]);
  const part = "word/document.xml";
  const rels = readRels(pkg, part).filter((r) => r.type.endsWith("/image"));
  expect(rels).toHaveLength(2);
  const embeds = [...getXml(pkg, part)!.matchAll(/r:embed="([^"]+)"/g)].map((m) => m[1]);
  expect(embeds).toHaveLength(3);
  expect(embeds[0]).toEqual(embeds[2]);
  expect(embeds[0]).not.toEqual(embeds[1]);
  for (const [i, id] of embeds.entries()) {
    const photo = rels.find((r) => r.id === id)!;
    expect(photos[i].equals(pkg.get(resolveTarget(part, photo.target))!)).toBe(true);
  }
}, 30000);

test("narrow justified gaps still separate words, and kerning does not", async () => {
  const { bytes, reader } = await open(async (doc) => {
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([400, 200]);
    let x = 40;
    for (const word of ["proven", "in", "scaling", "teams"]) {
      page.drawText(word, { x, y: 120, size: 10, font });
      x += font.widthOfTextAtSize(word, 10) + 1.55;
    }
    // Kerned halves of one word.
    page.drawText("A", { x: 40, y: 80, size: 10, font });
    page.drawText("V", {
      x: 40 + font.widthOfTextAtSize("A", 10) - 0.7,
      y: 80,
      size: 10,
      font,
    });
  });
  try {
    const { faces } = await analyzePage(bytes, reader, 0);
    const { words } = await readContent(reader, 0, faces);
    expect(words.map((w) => w.text)).toEqual([
      "proven",
      "in",
      "scaling",
      "teams",
      "AV",
    ]);
  } finally {
    await reader.loadingTask.destroy();
  }
}, 30000);

test("side-by-side columns become Word columns in reading order", async () => {
  const pkg = await convert(async (doc) => {
    const font = await doc.embedFont(StandardFonts.TimesRoman);
    const page = doc.addPage([612, 792]);
    page.drawText("Water networks", { x: 220, y: 730, size: 20, font });
    for (const [side, x] of [
      ["left", 60],
      ["right", 320],
    ] as const)
      for (let i = 0; i < 24; i++)
        page.drawText(`${side} line ${i + 1} speaks about pumps and valves`, {
          x,
          y: 690 - i * 14,
          size: 11,
          font,
        });
  });
  const xml = getXml(pkg, "word/document.xml")!;
  expect(xml).toMatch(/<w:cols [^>]*w:num="2"/);
  const text = visible(xml);
  expect(text.indexOf("Water networks")).toBeLessThan(
    text.indexOf("left line 1"),
  );
  expect(text.indexOf("left line 24")).toBeLessThan(
    text.indexOf("right line 1"),
  );
  expect(xml).not.toContain("<pic:pic>");
}, 30000);

test("repeated page numbers move to a live footer", async () => {
  const pkg = await convert(async (doc) => {
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let i = 0; i < 3; i++) {
      const page = doc.addPage([612, 792]);
      page.drawText("Annual report", { x: 60, y: 750, size: 9, font });
      page.drawText(`Page ${i + 1} of 3`, { x: 280, y: 30, size: 9, font });
      for (let k = 0; k < 8; k++)
        page.drawText(`Paragraph ${i + 1}.${k + 1} of the body text`, {
          x: 60,
          y: 680 - k * 40,
          size: 11,
          font,
        });
    }
  });
  const footer = getXml(pkg, "word/footer.xml")!;
  expect(footer).toContain(" PAGE ");
  expect(footer).toContain(" NUMPAGES ");
  // Readers that show the stored text start at page 1.
  expect(visible(footer)).toBe("Page 1 of 3");
  expect(visible(getXml(pkg, "word/header.xml")!)).toBe("Annual report");
  const body = visible(getXml(pkg, "word/document.xml")!);
  expect(body).toContain("Paragraph 3.8");
  expect(body).not.toContain("Annual report");
  expect(body).not.toContain("Page 2");
}, 30000);

test("the preview copy marks page numbers and leaves other files alone", async () => {
  const footer = (field: string) =>
    `<w:ftr><w:p><w:r><w:t>Page </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${field} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>7</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t> end</w:t></w:r></w:p></w:ftr>`;
  const pack = (xml: string) =>
    zipSync({ "word/footer1.xml": strToU8(xml), "a.png": new Uint8Array(9) });
  const read = (bytes: Uint8Array) =>
    visible(strFromU8(unzipSync(bytes)["word/footer1.xml"]!));
  const marked = markPageFields(pack(footer("PAGE")));
  expect(read(marked)).toBe("Page \uE0F1 end");
  expect(unzipSync(marked)["a.png"]).toHaveLength(9);
  expect(read(markPageFields(pack(footer("NUMPAGES"))))).toBe(
    "Page \uE0F2 end",
  );
  const other = pack(footer("DATE"));
  expect(markPageFields(other)).toBe(other);
});

test("Latin Modern text keeps its font, which travels inside the document", async () => {
  const pkg = await convert(async (doc) => {
    const font = await doc.embedFont(
      readFileSync("public/latin-modern/lmroman10-regular.otf"),
      { subset: true },
    );
    const page = doc.addPage([612, 792]);
    page.drawText("Efficient first office in Agartala", {
      x: 72,
      y: 700,
      size: 11,
      font,
    });
  });
  expect(getXml(pkg, "word/fontTable.xml")).toContain(
    '<w:font w:name="LMRoman10 TT"><w:altName w:val="LM Roman 10"/><w:embedRegular',
  );
  expect(getXml(pkg, "word/settings.xml")).toContain("w:embedTrueTypeFonts");
  expect(getXml(pkg, "word/styles.xml")).toContain('w:ascii="LMRoman10 TT"');
  expect(visible(getXml(pkg, "word/document.xml")!)).toBe(
    "Efficient first office in Agartala",
  );
}, 30000);

test("a filled table keeps its cells and does not repeat text", async () => {
  const pkg = await convert(async (doc) => {
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([612, 792]);
    ["Item", "Price", "Pump", "1,250"].forEach((text, i) => {
      const x = 60 + (i % 2) * 150,
        y = 650 - Math.floor(i / 2) * 24;
      page.drawRectangle({
        x,
        y,
        width: 150,
        height: 24,
        borderColor: rgb(0, 0, 0),
        borderWidth: 0.75,
        color: i < 2 ? rgb(0.8, 0.9, 1) : undefined,
      });
      page.drawText(text, { x: x + 6, y: y + 8, size: 10, font });
    });
  });
  const xml = getXml(pkg, "word/document.xml")!;
  expect(xml.match(/<w:tr>/g)).toHaveLength(2);
  expect(xml.match(/<w:tc>/g)).toHaveLength(4);
  expect(xml).toMatch(/w:fill="cce[56]ff"/);
  expect(visible(xml)).toBe("ItemPricePump1,250");
}, 30000);

test("maximum editability drops exact line heights", async () => {
  const draw: Draw = async (doc) => {
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([612, 792]);
    for (let i = 0; i < 4; i++)
      page.drawText("A plain line of body text number " + i, {
        x: 72,
        y: 700 - i * 14,
        size: 11,
        font,
      });
  };
  const exact = getXml(await convert(draw), "word/document.xml")!,
    free = getXml(await convert(draw, "flow"), "word/document.xml")!;
  expect(exact).toContain('w:lineRule="exact"');
  expect(free).not.toContain('w:lineRule="exact"');
  expect(visible(free)).toContain("number 3");
}, 30000);

test("TeX font names lead to the matching family", () => {
  expect(texFont("ABCDEF+CMBX12")).toMatchObject({ bold: true, italic: false });
  expect(texFont("CMTI10")).toMatchObject({ bold: false, italic: true });
  expect(texFont("SFRM1095")?.size).toBeCloseTo(10.95);
  expect(texFont("Helvetica-Bold")).toBeUndefined();
});

test("a matrix inside an icon font's group settings no longer stops the outline reader", () => {
  const real = [30, 0x0a, 0x00, 0x1f];
  const group = [...real, 139, 139, ...real, 139, 139, 12, 7];
  const head = [1, 0, 4, 1, 0, 1, 1, 1, 2, 65];
  // Top settings: the offset of the group list (32-bit) and its operator.
  const at = head.length + 5 + 7;
  const cff = [
    ...head,
    ...[0, 1, 1, 1, 8, 29, 0, 0, 0, at, 12, 36],
    ...[0, 1, 1, 1, group.length + 1, ...group],
  ];
  const table = [0x4f, 0x54, 0x54, 0x4f, 0, 1, 0, 0, 0, 0, 0, 0];
  const entry = [0x43, 0x46, 0x46, 0x20, 0, 0, 0, 0, 0, 0, 0, 28];
  const font = new Uint8Array([
    ...table,
    ...entry,
    ...[0, 0, 0, cff.length],
    ...cff,
  ]);
  const before = font.slice();
  const fixed = readableFont(font);
  expect(font).toEqual(before);
  expect([...fixed.slice(-2)]).toEqual([12, 38]);
  const other = new Uint8Array([0, 1, 0, 0, 5]);
  expect(readableFont(other)).toEqual(other);
});
