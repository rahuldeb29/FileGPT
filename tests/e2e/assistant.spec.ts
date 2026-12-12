import { test, expect } from "@playwright/test";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { unzipSync, strFromU8 } from "fflate";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";

const fixture = (file: string) =>
  path.join(__dirname, "../fixtures/docs", file);
for (const [name, files, command] of [
  ["Word print", ["report-a.docx"], "Convert this Word document to PDF."],
  ["Excel print", ["sales.xlsx"], "Convert this spreadsheet to PDF."],
  ["PPT print", ["deck-a.pptx"], "Convert this presentation to PDF."],
  [
    "Image chain",
    ["photo.jpg"],
    "Convert all images to WebP and resize them to 1080 pixels.",
  ],
  ["PDF typo", ["text-3p.pdf"], "Compres this PDF undr 200kb."],
  ["Word", ["report-a.docx", "report-b.docx"], "Merge these Word documents."],
  ["Excel", ["sales.xlsx", "sales-east.xlsx"], "Combine these spreadsheets."],
  ["ZIP", ["photo.jpg"], "Remove metadata and create a ZIP."],
  ["Resize", ["photo.jpg"], "Resize these images to 1080 pixels wide."],
  [
    "PDF",
    ["text-3p.pdf", "text-5p.pdf"],
    "Merge these PDFs and compress the result below 500 KB.",
  ],
] as const) {
  test("Assistant " + name + " download", async ({ page }) => {
    await page.goto("/assistant");
    await page.getByTestId("file-input").setInputFiles(files.map(fixture));
    if (name === "PDF")
      await expect(page.getByTestId("org-item")).toHaveCount(8);
    await page.getByTestId("command").fill(command);
    await page.getByTestId("command-run").click();
    const link = page.getByTestId("assistant-download").first();
    await expect(link).toBeVisible();
    const [d] = await Promise.all([
      page.waitForEvent("download"),
      link.click(),
    ]);
    const out = await readFile((await d.path())!);
    if (name.endsWith(" print")) {
      const count = name === "PPT print" ? 4 : name === "Excel print" ? 2 : 1;
      expect((await PDFDocument.load(out)).getPageCount()).toBe(count);
    } else if (name === "Image chain") {
      expect(await sharp(out).metadata()).toMatchObject({
        format: "webp",
        width: 1080,
      });
    } else if (name === "PDF typo") {
      expect(out.length).toBeLessThan(204800);
      expect((await PDFDocument.load(out)).getPageCount()).toBe(3);
    } else if (name === "Resize")
      expect((await sharp(out).metadata()).width).toBe(1080);
    else if (name === "PDF") {
      expect(out.length).toBeLessThan(512000);
      expect((await PDFDocument.load(out)).getPageCount()).toBe(8);
    } else {
      const zip = unzipSync(out);
      if (name === "Word")
        expect(strFromU8(zip["word/document.xml"])).toContain("<w:p");
      if (name === "Excel")
        expect(
          Object.keys(zip).filter((n) =>
            /^xl\/worksheets\/sheet\d+.xml$/.test(n),
          ).length,
        ).toBeGreaterThan(1);
      if (name === "ZIP")
        expect((await sharp(Object.values(zip)[0]).metadata()).format).toBe(
          "jpeg",
        );
    }
  });
}
