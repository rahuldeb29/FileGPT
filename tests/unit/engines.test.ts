import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName } from "pdf-lib";
import ExcelJS from "exceljs";
import { unzipSync, strFromU8 } from "fflate";
import { classifyZip, sniffUniversal, zipEntryNames } from "@/core/docs/kinds";
import { DOC_OPS, opsForFiles } from "@/core/docs/ops";
import { parsePages, parseRanges } from "@/core/docs/pages";
import { runDocOp } from "@/engines/run";
import { safePath } from "@/engines/archive";
import { fixture, nodePlatform } from "./engines-helpers";

const run = (
  id: string,
  names: string[],
  params: Record<string, unknown> = {},
) => runDocOp(id, names.map(fixture), params, nodePlatform);
const pages = async (bytes: Uint8Array) =>
  (await PDFDocument.load(bytes)).getPageCount();
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const failure = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as { error?: { code: string; message: string } }).error;
  }
  throw new Error("expected a failure");
};

describe("detection", () => {
  it("recognises formats by content, not name", () => {
    expect(fixture("text-3p.pdf").kind).toBe("pdf");
    expect(fixture("sales.xlsx").kind).toBe("xlsx");
    expect(fixture("bundle.zip").kind).toBe("zip");
    expect(fixture("people.csv").kind).toBe("csv");
    expect(fixture("people.json").kind).toBe("json");
    expect(fixture("catalog.xml").kind).toBe("xml");
    expect(fixture("config.yaml").kind).toBe("yaml");
    expect(fixture("archive.tar").kind).toBe("tar");
    expect(fixture("archive.tar.gz").kind).toBe("gz");
    expect(fixture("deck-a.pptx").kind).toBe("pptx");
    // A workbook renamed to .zip is still a workbook.
    expect(sniffUniversal(fixture("sales.xlsx").bytes, "renamed.zip")).toBe(
      "xlsx",
    );
    expect(classifyZip(zipEntryNames(fixture("bundle.zip").bytes)!)).toBe(
      "zip",
    );
    // Macro-enabled Office files are never treated as documents.
    expect(
      classifyZip([
        "[Content_Types].xml",
        "word/document.xml",
        "word/vbaProject.bin",
      ]),
    ).toBe("zip");
  });
  it("offers only compatible operations", () => {
    const two = opsForFiles(["pdf", "pdf"]).map((o) => o.id);
    expect(two).toContain("pdf-merge");
    expect(two).not.toContain("pdf-split");
    expect(two).toContain("zip-create");
    expect(opsForFiles(["pptx", "pptx"]).map((o) => o.id)).toContain(
      "pptx-merge",
    );
    expect(opsForFiles(["jpeg", "png"]).map((o) => o.id)).toContain(
      "images-to-pdf",
    );
    expect(opsForFiles(["pdf", "docx"]).map((o) => o.id)).toEqual([
      "zip-create",
    ]);
  });
  it("every operation has a unique id and slug", () => {
    expect(new Set(DOC_OPS.map((o) => o.id)).size).toBe(DOC_OPS.length);
    expect(new Set(DOC_OPS.map((o) => o.slug)).size).toBe(DOC_OPS.length);
  });
});

describe("page ranges", () => {
  it("parses ranges, open ends and all", () => {
    expect(parseRanges("1-3, 5, 8-", 9)).toEqual([[0, 1, 2], [4], [7, 8]]);
    expect(parsePages("", 3)).toEqual([0, 1, 2]);
    expect(parsePages("3,1,3", 3)).toEqual([2, 0]);
  });
  it("rejects out-of-range and malformed input", () => {
    expect(() => parseRanges("4", 3)).toThrow(/out of range/);
    expect(() => parseRanges("3-1", 5)).toThrow(/backwards/);
    expect(() => parseRanges("a-b", 5)).toThrow(/isn't a page/);
  });
});

describe("PDF engine", () => {
  it("merges in order with correct page count", async () => {
    const r = await run("pdf-merge", ["text-5p.pdf", "text-3p.pdf"]);
    expect(await pages(r.outputs[0]!.bytes)).toBe(8);
    expect(r.validation.ok).toBe(true);
  });
  it("splits by ranges, every N and each page", async () => {
    const byRange = await run("pdf-split", ["text-5p.pdf"], {
      mode: "ranges",
      pages: "1-2, 3-",
    });
    expect(
      await Promise.all(byRange.outputs.map((o) => pages(o.bytes))),
    ).toEqual([2, 3]);
    expect(byRange.outputs.map((o) => o.name)).toEqual([
      "text-5p-p1-2.pdf",
      "text-5p-p3-5.pdf",
    ]);
    expect(
      (await run("pdf-split", ["text-5p.pdf"], { mode: "every", every: 2 }))
        .outputs,
    ).toHaveLength(3);
    expect(
      (await run("pdf-split", ["text-5p.pdf"], { mode: "each" })).outputs,
    ).toHaveLength(5);
  });
  it("extracts, deletes and rotates pages", async () => {
    expect(
      await pages(
        (await run("pdf-extract-pages", ["text-5p.pdf"], { pages: "2,4" }))
          .outputs[0]!.bytes,
      ),
    ).toBe(2);
    expect(
      await pages(
        (await run("pdf-delete-pages", ["text-5p.pdf"], { pages: "1-2" }))
          .outputs[0]!.bytes,
      ),
    ).toBe(3);
    const rotated = await PDFDocument.load(
      (await run("pdf-rotate", ["text-3p.pdf"], { angle: "90", pages: "2" }))
        .outputs[0]!.bytes,
    );
    expect(rotated.getPages().map((p) => p.getRotation().angle)).toEqual([
      0, 90, 0,
    ]);
    expect(
      (
        await failure(
          run("pdf-delete-pages", ["text-3p.pdf"], { pages: "1-3" }),
        )
      )?.code,
    ).toBe("INVALID_PARAMS");
  });
  it("organizes pages across files: reorder, duplicate, rotate", async () => {
    const plan = [
      { file: 1, page: 2, rotate: 0 },
      { file: 0, page: 0, rotate: 180 },
      { file: 0, page: 0, rotate: 0 },
    ];
    const r = await run("pdf-organize", ["text-3p.pdf", "text-5p.pdf"], {
      plan,
    });
    const doc = await PDFDocument.load(r.outputs[0]!.bytes);
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([
      0, 180, 0,
    ]);
  });
  it("compresses photo PDFs for real and keeps text", async () => {
    const input = fixture("photos-2p.pdf");
    const r = await run("pdf-compress", ["photos-2p.pdf"], {
      preset: "balanced",
    });
    expect(r.outputBytes).toBeLessThan(input.bytes.length * 0.5);
    expect(await pages(r.outputs[0]!.bytes)).toBe(2);
    expect(r.notes.join(" ")).toMatch(/compressed again at quality 68/);
  }, 60_000);
  it("hits a reachable target size and reports an unreachable one honestly", async () => {
    const r = await run("pdf-compress", ["photos-2p.pdf"], {
      preset: "custom",
      targetKB: 400,
    });
    expect(r.outputBytes).toBeLessThanOrEqual(400 * 1024);
    // A 1.7 KB text PDF already meets a 10 KB target: returned unchanged, never bigger.
    const tiny = await run("pdf-compress", ["text-3p.pdf"], {
      preset: "custom",
      targetKB: 10,
    });
    expect(tiny.outputBytes).toBeLessThanOrEqual(
      fixture("text-3p.pdf").bytes.length,
    );
    const missed = await run("pdf-compress", ["photos-2p.pdf"], {
      preset: "custom",
      // Two pages of objects alone take more than this, whatever the pictures weigh.
      targetKB: 1,
    });
    expect(missed.facts?.["Target met"]).toBe("No");
    expect(missed.outputBytes).toBeLessThan(
      fixture("photos-2p.pdf").bytes.length,
    );
  }, 120_000);
  it("converts images to PDF, one page each", async () => {
    const r = await runDocOp(
      "images-to-pdf",
      [fixture("photo.jpg"), { ...fixture("photo.jpg"), name: "b.jpg" }],
      { paper: "a4" },
      nodePlatform,
    );
    const doc = await PDFDocument.load(r.outputs[0]!.bytes);
    expect(doc.getPageCount()).toBe(2);
    expect(Math.round(doc.getPage(0).getWidth())).toBe(842); // landscape photo → landscape A4
  });
  it("adds page numbers and a watermark", async () => {
    expect(
      await pages(
        (
          await run("pdf-page-numbers", ["text-3p.pdf"], {
            format: "Page {n} of {total}",
          })
        ).outputs[0]!.bytes,
      ),
    ).toBe(3);
    expect(
      (await failure(run("pdf-watermark", ["text-3p.pdf"], { text: "  " })))
        ?.code,
    ).toBe("INVALID_PARAMS");
    expect(
      (await run("pdf-watermark", ["text-3p.pdf"], { text: "DRAFT" }))
        .validation.ok,
    ).toBe(true);
  });
  it("removes document metadata", async () => {
    const r = await run("pdf-remove-metadata", ["text-3p.pdf"]);
    expect(r.notes[0]).toMatch(/Author \(Jane Example\)/);
    const doc = await PDFDocument.load(r.outputs[0]!.bytes, {
      updateMetadata: false,
    });
    expect(doc.getAuthor()).toBeUndefined();
    expect(doc.getTitle()).toBeUndefined();
    expect(doc.catalog.has(PDFName.of("Metadata"))).toBe(false);
  });
  it("rejects damaged PDFs with a clear error", async () => {
    expect(
      (await failure(run("pdf-merge", ["broken.pdf", "text-3p.pdf"])))?.code,
    ).toBe("CORRUPT_FILE");
  });
});

describe("archives", () => {
  it("creates and extracts ZIPs", async () => {
    const z = await runDocOp(
      "zip-create",
      [fixture("people.csv"), fixture("people.csv"), fixture("text-3p.pdf")],
      { level: 6 },
      nodePlatform,
    );
    expect(Object.keys(unzipSync(z.outputs[0]!.bytes)).sort()).toEqual([
      "people (2).csv",
      "people.csv",
      "text-3p.pdf",
    ]);
    const x = await run("archive-extract", ["bundle.zip"]);
    expect(x.outputs.map((o) => o.name).sort()).toEqual([
      "data/people.csv",
      "img/photo.jpg",
      "readme.txt",
    ]);
  });
  it("skips path traversal and refuses decompression bombs", async () => {
    const r = await run("archive-extract", ["traversal.zip"]);
    expect(r.outputs.map((o) => o.name)).toEqual(["ok.txt"]);
    expect(r.notes.join(" ")).toMatch(/Skipped 2/);
    expect((await failure(run("archive-extract", ["bomb.zip"])))?.code).toBe(
      "UNSAFE_ARCHIVE",
    );
    expect(safePath("a/../../b")).toBeNull();
    expect(safePath("/etc/passwd")).toBe("etc/passwd");
  });
  it("extracts TAR and TAR.GZ", async () => {
    expect(
      (await run("archive-extract", ["archive.tar"])).outputs.map((o) => [
        o.name,
        text(o.bytes),
      ]),
    ).toEqual([["folder/inside.txt", "tar content\n"]]);
    expect(
      (await run("archive-extract", ["archive.tar.gz"])).outputs[0]!.name,
    ).toBe("folder/inside.txt");
  });
});

describe("data", () => {
  it("CSV ⇄ JSON with types and quoting", async () => {
    const j = JSON.parse(
      text((await run("csv-to-json", ["people.csv"])).outputs[0]!.bytes),
    );
    expect(j[0]).toEqual({
      name: "Ada",
      age: 36,
      email: "ada@example.com",
      active: true,
    });
    expect(j).toHaveLength(4); // the all-empty row is skipped
    expect(j[3].email).toBe("linus, jr@example.com");
    const csv = text(
      (await run("json-to-csv", ["people.json"])).outputs[0]!.bytes,
    );
    expect(csv.split("\r\n")[0]).toBe("name,age,address.city,tags");
    expect(csv).toContain('"[""math"",""code""]"');
  });
  it("reports invalid JSON with line and column", async () => {
    const err = await failure(run("json-format", ["invalid.json"]));
    expect(err?.code).toBe("PARSE_FAILED");
    expect(err?.message).toMatch(/line 4/);
  });
  it("XML ⇄ JSON and refuses entity declarations", async () => {
    const j = JSON.parse(
      text((await run("xml-to-json", ["catalog.xml"])).outputs[0]!.bytes),
    );
    expect(j.catalog.book[1].title).toBe("Emma");
    expect((await failure(run("xml-to-json", ["bomb.xml"])))?.message).toMatch(
      /entit/,
    );
    expect(
      text(
        (await run("json-to-xml", ["people.json"], { root: "people" }))
          .outputs[0]!.bytes,
      ),
    ).toContain("<people>");
  });
  it("YAML ⇄ JSON", async () => {
    expect(
      JSON.parse(
        text((await run("yaml-to-json", ["config.yaml"])).outputs[0]!.bytes),
      ).server.ports,
    ).toEqual([80, 443]);
    expect(
      text((await run("json-to-yaml", ["people.json"])).outputs[0]!.bytes),
    ).toContain("city: London");
  });
  it("cleans CSV: trims, drops empty rows, de-duplicates, selects columns", async () => {
    const r = await run("csv-clean", ["people.csv"], { columns: "name, age" });
    expect(text(r.outputs[0]!.bytes).trim().split("\r\n")).toEqual([
      "name,age",
      "Ada,36",
      "Grace,45",
      "Linus,28",
    ]);
  });
  it("TSV → CSV", async () => {
    expect(
      text((await run("tsv-to-csv", ["people.tsv"])).outputs[0]!.bytes),
    ).toBe("name,age\r\nAda,36\r\nGrace,45\r\n");
  });
});

describe("spreadsheets", () => {
  const load = async (b: Uint8Array) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(b.slice().buffer as ArrayBuffer);
    return wb;
  };
  it("merges workbooks keeping formulas, styles and merges; renames duplicates", async () => {
    const r = await run("xlsx-merge", ["sales.xlsx", "sales-east.xlsx"]);
    const wb = await load(r.outputs[0]!.bytes);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Sales",
      "Notes",
      "Sales 2",
    ]);
    const s = wb.getWorksheet("Sales")!;
    expect((s.getCell("D2").value as { formula: string }).formula).toBe(
      "B2+C2",
    );
    expect(
      (s.getCell("A1").fill as { fgColor: { argb: string } }).fgColor.argb,
    ).toBe("FFFFE699");
    expect((s.model as { merges: string[] }).merges).toContain("A5:D5");
    expect(r.notes.join(" ")).toMatch(/Renamed/);
  });
  it("consolidates rows by header and removes duplicates", async () => {
    const r = await run("xlsx-consolidate", ["sales.xlsx", "sales-east.xlsx"], {
      sourceColumn: false,
      dedupe: true,
    });
    const ws = (await load(r.outputs[0]!.bytes)).worksheets[0]!;
    expect(ws.getRow(1).values).toEqual([
      ,
      "Region",
      "Q1",
      "Q2",
      "Total",
      "Key",
      "Value",
    ]);
    expect(r.facts?.Rows).toBe(5); // North, South, Merged note, owner, East (second North removed)
  });
  it("exports to CSV/JSON and imports CSV/JSON", async () => {
    const csv = await run("xlsx-to-csv", ["sales.xlsx"]);
    expect(csv.outputs.map((o) => o.name)).toEqual([
      "sales-Sales.csv",
      "sales-Notes.csv",
    ]);
    expect(text(csv.outputs[0]!.bytes)).toContain("North,120,140,260");
    const json = JSON.parse(
      text(
        (await run("xlsx-to-json", ["sales.xlsx"], { sheet: "Sales" }))
          .outputs[0]!.bytes,
      ),
    );
    expect(json[0]).toEqual({ Region: "North", Q1: 120, Q2: 140, Total: 260 });
    const x = await load(
      (await run("csv-to-xlsx", ["people.csv"])).outputs[0]!.bytes,
    );
    expect(x.worksheets[0]!.getCell("B2").value).toBe(36);
  });
  it("organizes sheets: pick, reorder, rename", async () => {
    const r = await run("xlsx-organize", ["sales.xlsx"], {
      order: "Notes, Sales",
      rename: "Sales=Revenue",
    });
    expect(
      (await load(r.outputs[0]!.bytes)).worksheets.map((w) => w.name),
    ).toEqual(["Notes", "Revenue"]);
    expect(
      (await failure(run("xlsx-organize", ["sales.xlsx"], { order: "Nope" })))
        ?.code,
    ).toBe("INVALID_PARAMS");
  });
});

describe("PowerPoint", () => {
  const slideCount = (b: Uint8Array) => {
    const files = unzipSync(b);
    return [...strFromU8(files["ppt/presentation.xml"]!).matchAll(/<p:sldId /g)]
      .length;
  };
  it("merges decks with different themes and sizes into one editable PPTX", async () => {
    const r = await run("pptx-merge", ["deck-a.pptx", "deck-b.pptx"]);
    const files = unzipSync(r.outputs[0]!.bytes);
    expect(slideCount(r.outputs[0]!.bytes)).toBe(
      slideCount(fixture("deck-a.pptx").bytes) +
        slideCount(fixture("deck-b.pptx").bytes),
    );
    expect(
      Object.keys(files).filter((k) =>
        /^ppt\/slideMasters\/[^/]+\.xml$/.test(k),
      ).length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      Object.keys(files).filter((k) => /^ppt\/theme\/[^/]+\.xml$/.test(k))
        .length,
    ).toBeGreaterThanOrEqual(2);
    expect(Object.keys(files).some((k) => k.startsWith("ppt/media/"))).toBe(
      true,
    );
    expect(r.notes.join(" ")).toMatch(/Slide sizes differ/);
    expect(
      r.validation.checks.some(
        (c) => /package integrity/.test(c.name) && c.passed,
      ),
    ).toBe(true);
  });
  it("merges selected and duplicated slides in the written order", async () => {
    const r = await run("pptx-merge", ["deck-a.pptx", "deck-b.pptx"], {
      slides: "2:1, 1:2, 1:2",
    });
    expect(slideCount(r.outputs[0]!.bytes)).toBe(3);
    const t = text(
      (
        await runDocOp(
          "pptx-to-text",
          [{ ...r.outputs[0]!, kind: "pptx" }],
          { notes: true },
          nodePlatform,
        )
      ).outputs[0]!.bytes,
    );
    expect(t.indexOf("Deck B")).toBeLessThan(t.indexOf("Deck A picture"));
    expect(t.match(/Notes about the picture/g)).toHaveLength(2);
  });
  it("extracts text with notes, media and cleans metadata", async () => {
    expect(
      text(
        (await run("pptx-to-text", ["deck-a.pptx"], { notes: true }))
          .outputs[0]!.bytes,
      ),
    ).toContain("Speaker notes for Deck A slide 1");
    expect(
      (await run("pptx-extract-images", ["deck-a.pptx"])).outputs.length,
    ).toBeGreaterThan(0);
    expect((await run("pptx-clean", ["deck-a.pptx"])).validation.ok).toBe(true);
  });
});

describe("Word", () => {
  const part = (b: Uint8Array, name: string) => strFromU8(unzipSync(b)[name]!);
  it("merges documents keeping lists, tables, images and styles", async () => {
    const r = await run("docx-merge", ["report-a.docx", "report-b.docx"], {
      formatting: "original",
    });
    const doc = part(r.outputs[0]!.bytes, "word/document.xml");
    expect(doc).toContain("Report A");
    expect(doc).toContain("Report B");
    expect(doc.match(/<w:tbl>/g)).toHaveLength(2);
    expect(doc.match(/<pic:pic\b/g)).toHaveLength(2);
    // A section break keeps the first document's own page setup and header.
    expect(doc.match(/<w:sectPr\b/g)!.length).toBeGreaterThanOrEqual(2);
    // Both documents' list paragraphs survive with their list style, and the custom style came along.
    expect(doc.match(/w:val="ListNumber"/g)!.length).toBe(6);
    expect(part(r.outputs[0]!.bytes, "word/styles.xml")).toContain(
      'w:styleId="Callout',
    );
    expect(r.validation.ok).toBe(true);
  });
  it("matches the first document's formatting when asked", async () => {
    const r = await run("docx-merge", ["report-a.docx", "report-b.docx"], {
      formatting: "first",
      pageBreak: true,
    });
    expect(part(r.outputs[0]!.bytes, "word/document.xml")).toContain(
      '<w:br w:type="page"/>',
    );
  });
  it("extracts text, cleans metadata and comments, finds and replaces", async () => {
    const t = text(
      (await run("docx-to-text", ["report-a.docx"])).outputs[0]!.bytes,
    );
    expect(t).toContain("Report A");
    expect(t).toContain("H1\tH2\tH3");
    const clean = await run("docx-clean", ["report-a.docx"], {
      comments: true,
    });
    expect(clean.notes.join(" ")).toMatch(/Jane Example/);
    expect(clean.notes.join(" ")).toMatch(/Removed 1 comment/);
    expect(part(clean.outputs[0]!.bytes, "docProps/core.xml")).not.toContain(
      "Jane",
    );
    const fr = await run("docx-find-replace", ["report-a.docx"], {
      find: "Alpha",
      replace: "Omega",
    });
    expect(part(fr.outputs[0]!.bytes, "word/document.xml")).toContain(
      "Omega item",
    );
    expect(
      (await run("docx-extract-images", ["report-a.docx"])).outputs,
    ).toHaveLength(1);
  });
  it("turns text into a valid DOCX", async () => {
    const r = await run("txt-to-docx", ["notes.txt"]);
    expect(part(r.outputs[0]!.bytes, "word/document.xml")).toContain(
      "Second point &amp; more &lt;stuff&gt;",
    );
  });
});

describe("image metadata", () => {
  it("strips EXIF without touching pixels", async () => {
    const sharp = (await import("sharp")).default;
    const withExif = new Uint8Array(
      await sharp(fixture("photo.jpg").bytes)
        .withMetadata({ exif: { IFD0: { Artist: "Jane", Copyright: "x" } } })
        .jpeg()
        .toBuffer(),
    );
    const r = await runDocOp(
      "image-remove-metadata",
      [{ name: "x.jpg", bytes: withExif, kind: "jpeg" }],
      {},
      nodePlatform,
    );
    expect(r.notes[0]).toMatch(/EXIF/);
    expect(text(r.outputs[0]!.bytes)).not.toContain("Jane");
    const [a, b] = await Promise.all([
      sharp(withExif).raw().toBuffer(),
      sharp(r.outputs[0]!.bytes).raw().toBuffer(),
    ]);
    expect(Buffer.compare(a, b)).toBe(0);
  });
});

describe("remaining operations", () => {
  it("merges ZIP archives, renaming clashes", async () => {
    const r = await runDocOp(
      "zip-merge",
      [fixture("bundle.zip"), { ...fixture("bundle.zip"), name: "copy.zip" }],
      {},
      nodePlatform,
    );
    const names = Object.keys(unzipSync(r.outputs[0]!.bytes));
    expect(names).toHaveLength(6);
    expect(new Set(names).size).toBe(6);
  });
  it("CSV → TSV", async () => {
    expect(
      text((await run("csv-to-tsv", ["people.csv"])).outputs[0]!.bytes).split(
        /\r?\n/,
      )[0],
    ).toBe("name\tage\temail\tactive");
  });
  it("JSON → Excel with flattened columns", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(
      (await run("json-to-xlsx", ["people.json"])).outputs[0]!.bytes.slice()
        .buffer as ArrayBuffer,
    );
    expect(wb.worksheets[0]!.getRow(1).values).toContain("address.city");
  });
  it("cleans workbook metadata", async () => {
    const r = await run("xlsx-clean", ["sales.xlsx"]);
    expect(r.validation.ok).toBe(true);
    const core = unzipSync(r.outputs[0]!.bytes)["docProps/core.xml"];
    if (core) expect(strFromU8(core)).not.toMatch(/<dc:creator>[^<]+</);
  });
  it("rotates an image by 90° and swaps its dimensions", async () => {
    const sharp = (await import("sharp")).default;
    const before = await sharp(fixture("photo.jpg").bytes).metadata();
    const r = await run("image-rotate", ["photo.jpg"], { rotate: "270" });
    const after = await sharp(r.outputs[0]!.bytes).metadata();
    expect([after.width, after.height]).toEqual([before.height, before.width]);
  });
});
