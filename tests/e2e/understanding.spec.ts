/**
 * Requests about what is in a file: blank and repeated pages, titled slides, rows and tables.
 * Each one runs on a real file and the download is opened again.
 */
import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { strFromU8, unzipSync } from "fflate";

test.setTimeout(150_000);
type Upload = { name: string; mimeType: string; buffer: Buffer };
const DOCS = path.join(__dirname, "..", "fixtures", "docs");

/** Page widths tell the pages apart afterwards: 401 is the first, 402 the second. */
async function pages(): Promise<Upload> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  type Sheet = ReturnType<PDFDocument["addPage"]>;
  const add = (n: number, draw?: (p: Sheet) => void) => {
    const sheet = doc.addPage([400 + n, 600]);
    draw?.(sheet);
  };
  const text = (s: string) => (p: Sheet) =>
    p.drawText(s, { x: 50, y: 500, size: 14, font });
  add(1, text("Opening notes"));
  add(2);
  add(3, text("Same page"));
  // Only a thin rule: no text, but not blank.
  add(4, (p) =>
    p.drawLine({
      start: { x: 60, y: 300 },
      end: { x: 340, y: 300 },
      thickness: 1,
      color: rgb(0, 0, 0),
    }),
  );
  add(3, text("Same page"));
  add(5);
  return {
    name: "notes.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await doc.save()),
  };
}
async function table(): Promise<Upload> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([500, 700]);
  for (let i = 0; i <= 3; i++) {
    page.drawLine({
      start: { x: 50, y: 600 - i * 25 },
      end: { x: 410, y: 600 - i * 25 },
      thickness: 1,
    });
    page.drawLine({
      start: { x: 50 + i * 120, y: 600 },
      end: { x: 50 + i * 120, y: 525 },
      thickness: 1,
    });
  }
  [
    ["Item", "Units", "Price"],
    ["Pens", "1,200", "4.50"],
    ["Ink", "85", "12.00"],
  ].forEach((row, r) =>
    row.forEach((t, c) =>
      page.drawText(t, { x: 56 + c * 120, y: 583 - r * 25, size: 11, font }),
    ),
  );
  return {
    name: "prices.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await doc.save()),
  };
}
async function open(page: Page, files: (Upload | string)[]) {
  await page.addInitScript(() => localStorage.setItem("forge.mode", "Instant"));
  await page.goto("/");
  await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
  await page.getByTestId("file-input").setInputFiles(files as Upload[]);
  await expect(page.getByTestId("doc-file-kind")).toHaveCount(files.length);
  for (const row of await page.getByTestId("doc-file-kind").all())
    await expect(row).not.toContainText("Checking");
}
async function say(page: Page, text: string) {
  const field = page.getByTestId("command");
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveValue("", { timeout: 90_000 });
  await expect(page.getByLabel("Stop processing")).toHaveCount(0);
}
async function save(page: Page, id: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId(id).first().click(),
  ]);
  return new Uint8Array(await readFile(await file.path()));
}
const widths = async (bytes: Uint8Array) =>
  (await PDFDocument.load(bytes))
    .getPages()
    .map((p) => Math.round(p.getWidth()) - 400);

test("blank and repeated pages are named, removed and brought back", async ({
  page,
}) => {
  await open(page, [await pages()]);
  await say(page, "Remove all blank pages");
  await expect(
    page.getByText(/Removed 2 blank pages from notes\.pdf: pages 2 and 6/),
  ).toBeVisible();
  // A single PDF exports from JobCard. Live composition requires an image too.
  expect(await widths(await save(page, "assistant-download"))).toEqual([
    1, 3, 4, 3,
  ]);
  await say(page, "remove duplicate pages");
  await expect(page.getByText(/Removed 1 duplicate page/)).toBeVisible();
  expect(await widths(await save(page, "assistant-download"))).toEqual([
    1, 3, 4,
  ]);
  await say(page, "undo");
  expect(await widths(await save(page, "assistant-download"))).toEqual([
    1, 3, 4, 3,
  ]);
  await say(page, "remove blank pages");
  await expect(page.getByText(/No blank pages were found/)).toBeVisible();
});

test("tables in a PDF become an Excel workbook", async ({ page }) => {
  await open(page, [await table()]);
  await say(page, "Extract the tables from this PDF");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await save(page, "assistant-download")).slice().buffer);
  const sheet = wb.getWorksheet("Page 1")!;
  expect([
    sheet.getCell("A2").value,
    sheet.getCell("B2").value,
    sheet.getCell("C3").value,
  ]).toEqual(["Pens", 1200, 12]);
});

test("empty rows leave a workbook and its author stays", async ({ page }) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Stock team";
  const s = wb.addWorksheet("Stock");
  s.getCell("A1").value = "Pens";
  s.getCell("A4").value = "Ink";
  s.getCell("B4").value = { formula: "A4", result: "Ink" };
  await open(page, [
    {
      name: "stock.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from(await wb.xlsx.writeBuffer()),
    },
  ]);
  await say(page, "Delete empty rows from this spreadsheet");
  const bytes = await save(page, "assistant-download");
  const after = new ExcelJS.Workbook();
  await after.xlsx.load(bytes.slice().buffer);
  expect(after.getWorksheet("Stock")!.getCell("A2").value).toBe("Ink");
  expect(after.getWorksheet("Stock")!.getCell("B2").formula).toBe("A2");
  expect(strFromU8(unzipSync(bytes)["docProps/core.xml"]!)).toContain(
    "Stock team",
  );
});

test("a slide that isn't there changes nothing", async ({ page }) => {
  await open(page, [path.join(DOCS, "deck-a.pptx")]);
  const field = page.getByTestId("command");
  await field.fill("Move the zebra crossing slide to the end");
  await field.press("Enter");
  await expect(
    page.getByText(/No slide in deck-a\.pptx has “zebra crossing”/).first(),
  ).toBeVisible();
  await expect(field).toHaveValue("Move the zebra crossing slide to the end");
});
