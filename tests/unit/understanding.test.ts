/**
 * Operations that depend on what is in a file: rows, tables, blank and repeated pages.
 * Results are opened again with an independent reader, so a broken reference can't pass.
 */
import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { interpret } from "@/core/language/interpret";
import type { Artifact } from "@/core/workflow";
import { printedNumber } from "@/engines/pdfTables";
import { runDocOp } from "@/engines/run";
import { removeRows } from "@/engines/sheetRows";
import { findSlides, inkShare, samePicture } from "@/lib/findPages";
import { readPdf } from "../../mcp/pdf";
import { fixture as docFixture, nodePlatform } from "./engines-helpers";

const open = async (bytes: Uint8Array) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.slice().buffer);
  return wb;
};
const book = async (fill: (wb: ExcelJS.Workbook) => void) => {
  const wb = new ExcelJS.Workbook();
  fill(wb);
  return {
    name: "sales.xlsx",
    kind: "xlsx" as const,
    bytes: new Uint8Array(await wb.xlsx.writeBuffer()),
  };
};
/** Rows 1, 2, 5, 6 and 9 are filled. Row 6 repeats row 5. */
const sales = () =>
  book((wb) => {
    const s = wb.addWorksheet("Sales");
    s.addRow(["Item", "Price", "Count", "Total"]);
    s.getRow(2).values = ["Pen", 2, 10, { formula: "B2*C2", result: 20 }];
    s.getRow(5).values = ["Ink", 5, 4];
    s.getRow(6).values = ["Ink", 5, 4];
    s.getRow(9).values = ["Sum", null, { formula: "SUM(C2:C6)", result: 18 }];
    s.getCell("A9").font = { bold: true };
    s.mergeCells("A9:B9");
    const other = wb.addWorksheet("Report");
    other.getCell("A1").value = { formula: "Sales!C9*2", result: 36 };
    other.getCell("A2").value = { formula: 'Sales!$C$9&" at A9"', result: "" };
  });

describe("removing spreadsheet rows", () => {
  it("removes empty rows and moves every reference with them", async () => {
    const file = await sales();
    const before = file.bytes.slice();
    const r = await runDocOp("xlsx-remove-rows", [file], {}, nodePlatform);
    expect(file.bytes).toEqual(before);
    const wb = await open(r.outputs[0]!.bytes);
    const s = wb.getWorksheet("Sales")!;
    expect(s.rowCount).toBe(5);
    expect(s.getCell("A3").value).toBe("Ink");
    expect(s.getCell("A5").value).toBe("Sum");
    expect(s.getCell("A5").font.bold).toBe(true);
    expect(s.getCell("B5").master.address).toBe("A5");
    expect(s.getCell("C5").formula).toBe("SUM(C2:C4)");
    expect(s.getCell("D2").formula).toBe("B2*C2");
    const report = wb.getWorksheet("Report")!;
    expect(report.getCell("A1").formula).toBe("Sales!C5*2");
    // Text inside a formula isn't a reference.
    expect(report.getCell("A2").formula).toBe('Sales!$C$5&" at A9"');
    expect(r.notes[0]).toContain("4 empty rows");
  });
  it("removes only repeated rows when asked for those", async () => {
    const r = removeRows(await sales(), { empty: false, duplicates: true });
    const s = (await open(r.outputs[0]!.bytes)).getWorksheet("Sales")!;
    expect(s.getCell("A5").value).toBe("Ink");
    expect(s.getCell("A6").value).toBeNull();
    expect(s.getCell("A8").value).toBe("Sum");
    expect(s.getCell("C8").formula).toBe("SUM(C2:C5)");
  });
  it("expands filled-down formulas before rows move", async () => {
    const file = await book((wb) => {
      const s = wb.addWorksheet("A");
      for (const n of [1, 2, 4, 5]) s.getCell(`A${n}`).value = n;
      s.fillFormula("B1:B5", "A1*$A$1", [1, 2, 0, 4, 5]);
    });
    // Row 3 holds a formula, so it isn't empty and nothing may be lost.
    const same = removeRows(file, { empty: true, duplicates: false });
    expect(same.outputs[0]!.bytes).toEqual(file.bytes);
    const gap = await book((wb) => {
      const s = wb.addWorksheet("A");
      for (const n of [1, 4, 5]) s.getCell(`A${n}`).value = n;
      s.fillFormula("B4:B5", "A4*$A$1", [4, 5]);
    });
    const s = (
      await open(
        removeRows(gap, { empty: true, duplicates: false }).outputs[0]!.bytes,
      )
    ).getWorksheet("A")!;
    expect([s.getCell("B2").formula, s.getCell("B3").formula]).toEqual([
      "A2*$A$1",
      "A3*$A$1",
    ]);
  });
  it("keeps an empty row that a formula names", async () => {
    const file = await book((wb) => {
      const s = wb.addWorksheet("A");
      s.getCell("A1").value = { formula: "A3+1", result: 1 };
      s.getCell("A5").value = 5;
    });
    const r = removeRows(file, { empty: true, duplicates: false });
    const s = (await open(r.outputs[0]!.bytes)).getWorksheet("A")!;
    expect(s.getCell("A1").formula).toBe("A2+1");
    expect(s.getCell("A3").value).toBe(5);
    expect(r.notes.join(" ")).toContain("1 empty row stayed");
  });
  it("moves filters, validations and conditional formats", async () => {
    const file = await book((wb) => {
      const s = wb.addWorksheet("A");
      s.getCell("A1").value = "Name";
      for (const n of [4, 5, 6]) s.getCell(`A${n}`).value = "row " + n;
      s.autoFilter = "A1:A6";
      s.getCell("A5").dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: ["$A$4:$A$6"],
      };
      s.addConditionalFormatting({
        ref: "A4:A6",
        rules: [
          { type: "expression", priority: 1, formulae: ["A4=1"], style: {} },
        ],
      });
    });
    const r = removeRows(file, { empty: true, duplicates: false });
    const xml = strFromU8(
      unzipSync(r.outputs[0]!.bytes)["xl/worksheets/sheet1.xml"]!,
    );
    expect(xml).toContain('<autoFilter ref="A1:A4"');
    expect(xml).toMatch(/<dataValidation\b[^>]*sqref="A3"/);
    expect(xml).toContain("$A$2:$A$4");
    expect(xml).toContain('<conditionalFormatting sqref="A2:A4"');
    expect(xml).toContain("<formula>A2=1</formula>");
  });
  it("says so when there is nothing to remove", async () => {
    const file = await book((wb) => wb.addWorksheet("A").addRow(["only"]));
    const r = removeRows(file, { empty: true, duplicates: true });
    expect(r.notes[0]).toContain("No empty or repeated rows were found");
    expect(r.outputs[0]!.bytes).toEqual(file.bytes);
  });
});

describe("tables from PDF pages", () => {
  const ROWS = [
    ["Item", "Units", "Price"],
    ["Pens", "1,200", "$4.50"],
    ["Ink", "85", "$12.00"],
    ["Code", "007", "-3%"],
  ];
  const pdf = async (withTable: boolean) => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([500, 700]);
    page.drawText("Quarterly notes about stationery.", {
      x: 50,
      y: 640,
      size: 12,
      font,
    });
    if (withTable) {
      const line = (x1: number, y1: number, x2: number, y2: number) =>
        page.drawLine({
          start: { x: x1, y: y1 },
          end: { x: x2, y: y2 },
          thickness: 1,
          color: rgb(0, 0, 0),
        });
      for (let r = 0; r <= 4; r++) line(50, 600 - r * 25, 410, 600 - r * 25);
      for (let c = 0; c <= 3; c++) line(50 + c * 120, 600, 50 + c * 120, 500);
      ROWS.forEach((row, r) =>
        row.forEach((text, c) =>
          page.drawText(text, {
            x: 56 + c * 120,
            y: 583 - r * 25,
            size: 11,
            font,
          }),
        ),
      );
    }
    return {
      name: "report.pdf",
      kind: "pdf" as const,
      bytes: await doc.save(),
    };
  };
  it("puts a ruled table in cells, with numbers as numbers", async () => {
    const out = await readPdf(await pdf(true), "pdf-to-excel", "");
    const s = (await open(out.bytes)).getWorksheet("Page 1")!;
    expect([1, 2, 3].map((c) => s.getCell(1, c).value)).toEqual(ROWS[0]);
    expect(s.getCell("A2").value).toBe("Pens");
    expect(s.getCell("B2").value).toBe(1200);
    expect(s.getCell("C2").value).toBe(4.5);
    expect(s.getCell("B4").value).toBe("007");
    expect(s.getCell("C4").value).toBe(-0.03);
  });
  it("fails instead of writing an empty workbook", async () => {
    await expect(readPdf(await pdf(false), "pdf-to-excel", "")).rejects.toThrow(
      /No tables were found/,
    );
  });
  it("reads printed numbers and leaves codes alone", () => {
    expect(printedNumber("(1,250.00)")).toEqual({
      value: -1250,
      format: "#,##0.00",
    });
    expect(printedNumber("₹ 1,20,000")?.value).toBe(120000);
    for (const code of [
      "007",
      "12/05/2024",
      "4111 1111",
      "1234567890123456",
      "A12",
      "(5",
    ])
      expect(printedNumber(code)).toBeNull();
  });
});

describe("finding slides and pages by content", () => {
  /** The fixture deck with some slides replaced by copies or emptied. */
  const deck = (change: (slides: string[]) => void) => {
    const files = unzipSync(docFixture("deck-a.pptx").bytes);
    const names = Object.keys(files)
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort();
    const xml = names.map((n) => strFromU8(files[n]!));
    change(xml);
    names.forEach((n, i) => (files[n] = strToU8(xml[i]!)));
    return zipSync(files);
  };
  it("finds nothing in a deck of different slides", () => {
    const bytes = deck(() => {});
    expect(findSlides(bytes, { find: "blank" })).toEqual([]);
    expect(findSlides(bytes, { find: "duplicate" })).toEqual([]);
  });
  it("finds an emptied slide", () => {
    const bytes = deck((s) => {
      s[0] = s[0]!.replace(
        /(<\/p:grpSpPr>|<p:grpSpPr\/>)[\s\S]*<\/p:spTree>/,
        "$1</p:spTree>",
      );
    });
    expect(findSlides(bytes, { find: "blank" })).toHaveLength(1);
  });
  it("tells a sheet with ink from an empty one", () => {
    const w = 600,
      h = 800;
    const page = new Uint8Array(w * h).fill(246);
    // Paper grain and a dark scanner edge are not writing.
    for (let i = 0; i < page.length; i += 7) page[i] = 236;
    for (let y = 0; y < h; y++) page[y * w] = page[y * w + 3] = 20;
    expect(inkShare(page, w, h)).toBe(0);
    const word = page.slice();
    for (let y = 300; y < 312; y++)
      for (let x = 100; x < 160; x += 2) word[y * w + x] = 30;
    expect(inkShare(word, w, h)).toBeGreaterThan(0.0002);
    expect(samePicture(page, page.slice())).toBe(true);
    expect(samePicture(page, word)).toBe(false);
    // A page of solid colour is a divider, not a blank sheet.
    expect(inkShare(new Uint8Array(w * h).fill(60), w, h)).toBe(1);
  });
});

describe("requests about content", () => {
  const file = (
    name: string,
    kind: Artifact["kind"],
    pages?: number,
  ): Artifact => ({
    id: name,
    name,
    kind,
    ...(pages ? { pages } : {}),
  });
  const pdf = file("report.pdf", "pdf", 9);
  const deck = file("pitch.pptx", "pptx", 12);
  const sheet = file("stock.xlsx", "xlsx", 2);
  const csv = file("people.csv", "csv");
  const plan = (text: string, ...files: Artifact[]) => {
    const r = interpret(text, { files });
    return r.status === "ready"
      ? r.plan.map((s) => {
          const rest: Record<string, unknown> = { ...s };
          delete rest.on;
          return rest;
        })
      : r;
  };
  const rows = (empty: boolean, duplicates: boolean) => [
    { op: "tool", id: "xlsx-remove-rows", params: { empty, duplicates } },
  ];
  it.each([
    ["Remove all blank pages", pdf, [{ op: "found", find: "blank" }]],
    ["delete the empty pages", pdf, [{ op: "found", find: "blank" }]],
    ["Remove duplicate slides", deck, [{ op: "found", find: "duplicate" }]],
    [
      "remove blank and duplicate pages",
      pdf,
      [
        { op: "found", find: "blank" },
        { op: "found", find: "duplicate" },
      ],
    ],
    [
      "Move the conclusion slide to the end",
      deck,
      [
        {
          op: "found",
          find: "titled",
          title: "conclusion",
          as: "to",
          to: "last",
        },
      ],
    ],
    [
      "delete the thank you slide",
      deck,
      [{ op: "found", find: "titled", title: "thank you" }],
    ],
    ["Delete empty rows from this spreadsheet", sheet, rows(true, false)],
    ["remove duplicate rows", sheet, rows(false, true)],
    ["remove empty and duplicate rows", sheet, rows(true, true)],
    [
      "remove duplicate rows",
      csv,
      [
        {
          op: "tool",
          id: "csv-clean",
          params: { trim: false, dropEmpty: false, dedupe: true },
        },
      ],
    ],
    [
      "Extract the tables from this PDF",
      pdf,
      [{ op: "tool", id: "pdf-to-excel", params: {} }],
    ],
    [
      "Compress only the images inside this document",
      pdf,
      [{ op: "compress" }],
    ],
  ])("%s (%#)", (text, on, expected) => {
    expect(plan(text, on)).toEqual(expected);
  });
  it.each([
    "delete a page",
    "remove everything after page 5",
    "delete the wrong page",
  ])("doesn’t take “%s” for a title", (text) => {
    const r = interpret(text, { files: [pdf] });
    expect(JSON.stringify(r.status === "ready" ? r.plan : r)).not.toContain(
      "titled",
    );
  });
  it("never turns a request about rows into another action", () => {
    const r = interpret("remove empty rows", {
      files: [file("a.docx", "docx")],
    });
    expect(r.status).toBe("unsupported");
  });
});
