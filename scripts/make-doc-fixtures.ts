/**
 * Document fixtures for engine tests. PDFs and workbooks are built with pdf-lib / ExcelJS and
 * real photos from sharp; DOCX and PPTX fixtures come from Microsoft Office itself
 * (scripts/office-fixtures.ps1) so tests exercise genuine Office output.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { zipSync, strToU8, gzipSync } from "fflate";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import sharp from "sharp";

const dir = join(process.cwd(), "tests", "fixtures", "docs");
const out = (name: string, bytes: Uint8Array | string) =>
  writeFileSync(join(dir, name), bytes);

async function photo(w: number, h: number, seed: number): Promise<Buffer> {
  // Noisy gradient so JPEG compression has real work to do.
  const px = Buffer.alloc(w * h * 3);
  let s = seed;
  for (let i = 0; i < w * h; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const x = i % w,
      y = Math.floor(i / w);
    px[i * 3] = (x * 255) / w + (s % 40);
    px[i * 3 + 1] = (y * 255) / h + ((s >> 8) % 40);
    px[i * 3 + 2] = 128 + ((s >> 16) % 60);
  }
  return sharp(px, { raw: { width: w, height: h, channels: 3 } })
    .jpeg({ quality: 95 })
    .toBuffer();
}

async function textPdf(pages: number, title: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor("Jane Example");
  doc.setSubject("FileForge fixture");
  doc.setKeywords(["fixture", "test"]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`${title} — page ${i}`, { x: 60, y: 760, size: 22, font });
    page.drawText(
      `Selectable text on page ${i}. The quick brown fox jumps over the lazy dog.`,
      { x: 60, y: 720, size: 11, font, color: rgb(0.2, 0.2, 0.2) },
    );
  }
  return doc.save();
}

async function main() {
  out("text-3p.pdf", await textPdf(3, "Alpha report"));
  out("text-5p.pdf", await textPdf(5, "Beta report"));
  // Organizer acceptance PDFs: 12 uniquely labelled pages each, different page sizes; B has a form field.
  for (const [name, letter, size] of [
    ["pages-12a.pdf", "A", [595.28, 841.89]],
    ["pages-12b.pdf", "B", [792, 612]],
  ] as const) {
    const doc = await PDFDocument.create();
    doc.setTitle(`Organizer PDF ${letter}`);
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    for (let i = 1; i <= 12; i++) {
      const id = `${letter}${String(i).padStart(2, "0")}`;
      const page = doc.addPage([size[0], size[1]]);
      page.drawText(`PDF ${letter} page ${id}`, {
        x: 50,
        y: size[1] - 90,
        size: 30,
        font,
      });
      page.drawText(id, {
        x: 50,
        y: size[1] / 2 - 60,
        size: 120,
        font,
        color: letter === "A" ? rgb(0.15, 0.35, 0.85) : rgb(0.8, 0.35, 0.1),
      });
    }
    if (letter === "B") {
      const field = doc.getForm().createTextField("reviewer");
      field.addToPage(doc.getPage(0), { x: 50, y: 40, width: 200, height: 24 });
    }
    out(name, await doc.save());
  }
  // Photo PDF: two pages with large embedded JPEGs (what "scanned" or photo PDFs look like).
  const photoDoc = await PDFDocument.create();
  for (let i = 0; i < 2; i++) {
    const jpg = await photoDoc.embedJpg(await photo(2200, 1600, 7 + i));
    const page = photoDoc.addPage([595, 842]);
    page.drawImage(jpg, { x: 20, y: 200, width: 555, height: 404 });
    page.drawText(`Photo page ${i + 1}`, {
      x: 40,
      y: 800,
      size: 16,
      font: await photoDoc.embedFont(StandardFonts.Helvetica),
    });
  }
  out("photos-2p.pdf", await photoDoc.save());
  out("photo.jpg", await photo(1200, 800, 3));
  out("broken.pdf", "%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntruncated");

  // Workbooks with formulas, styles, merged cells and several sheets.
  const wb1 = new ExcelJS.Workbook();
  const sales = wb1.addWorksheet("Sales");
  sales.addRow(["Region", "Q1", "Q2", "Total"]).font = { bold: true };
  sales.addRow(["North", 120, 140, { formula: "B2+C2", result: 260 }]);
  sales.addRow(["South", 90, 110, { formula: "B3+C3", result: 200 }]);
  sales.getCell("A1").fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFFFE699" },
  };
  sales.mergeCells("A5:D5");
  sales.getCell("A5").value = "Merged note";
  sales.getColumn(1).width = 18;
  const notes = wb1.addWorksheet("Notes");
  notes.addRow(["Key", "Value"]);
  notes.addRow(["owner", "Alpha team"]);
  out("sales.xlsx", new Uint8Array(await wb1.xlsx.writeBuffer()));
  const wb2 = new ExcelJS.Workbook();
  const s2 = wb2.addWorksheet("Sales");
  s2.addRow(["Region", "Q1", "Q2", "Total"]);
  s2.addRow(["East", 70, 80, { formula: "B2+C2", result: 150 }]);
  s2.addRow(["North", 120, 140, { formula: "B3+C3", result: 260 }]);
  out("sales-east.xlsx", new Uint8Array(await wb2.xlsx.writeBuffer()));

  // Data files.
  out(
    "people.csv",
    'name,age,email,active\nAda, 36,ada@example.com,true\nGrace,45,grace@example.com,false\nAda, 36,ada@example.com,true\n,,,\nLinus,28,"linus, jr@example.com",true\n',
  );
  out("people.tsv", "name\tage\nAda\t36\nGrace\t45\n");
  out(
    "people.json",
    JSON.stringify(
      [
        {
          name: "Ada",
          age: 36,
          address: { city: "London" },
          tags: ["math", "code"],
        },
        { name: "Grace", age: 45, address: { city: "Arlington" } },
      ],
      null,
      2,
    ),
  );
  out("invalid.json", '{\n  "name": "Ada",\n  "age": 36,\n}\n');
  out(
    "catalog.xml",
    '<?xml version="1.0"?>\n<catalog><book id="1"><title>Dune</title><price>9.99</price></book><book id="2"><title>Emma</title><price>4.5</price></book></catalog>\n',
  );
  out(
    "bomb.xml",
    '<?xml version="1.0"?>\n<!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;">]>\n<lolz>&lol2;</lolz>\n',
  );
  out(
    "config.yaml",
    "server:\n  host: localhost\n  ports: [80, 443]\nfeatures:\n  - search\n  - export\n",
  );
  out(
    "notes.txt",
    "Meeting notes\n\nFirst point\tdetail\nSecond point & more <stuff>\n",
  );

  // Archives, including hostile ones.
  out(
    "bundle.zip",
    zipSync({
      "readme.txt": strToU8("hello"),
      "data/people.csv": strToU8("a,b\n1,2\n"),
      "img/photo.jpg": new Uint8Array(await photo(64, 48, 1)),
    }),
  );
  out(
    "traversal.zip",
    zipSync({
      "../evil.txt": strToU8("x"),
      "ok.txt": strToU8("fine"),
      "C:/win.txt": strToU8("y"),
    }),
  );
  out(
    "bomb.zip",
    zipSync({
      "zeros.bin": [new Uint8Array(1100 * 1024 * 1024), { level: 9 }],
    }),
  );
  const tarParts: Uint8Array[] = [];
  const header = (name: string, size: number) => {
    const h = new Uint8Array(512);
    h.set(strToU8(name), 0);
    h.set(strToU8("0000644\0"), 100);
    h.set(strToU8(size.toString(8).padStart(11, "0") + "\0"), 124);
    h[156] = 48;
    h.set(strToU8("ustar\0"), 257);
    h.set(strToU8("        "), 148);
    let sum = 0;
    for (const b of h) sum += b;
    h.set(strToU8(sum.toString(8).padStart(6, "0") + "\0 "), 148);
    return h;
  };
  const body = strToU8("tar content\n");
  tarParts.push(
    header("folder/inside.txt", body.length),
    body,
    new Uint8Array(512 - body.length),
    new Uint8Array(1024),
  );
  const tar = new Uint8Array(tarParts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of tarParts) {
    tar.set(p, at);
    at += p.length;
  }
  out("archive.tar", tar);
  out("archive.tar.gz", gzipSync(tar));
  console.log("document fixtures written to", dir);
}

void main();
