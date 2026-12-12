import sharp from "sharp";
import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
for (const [tool, name, count, word] of [
  ["word", "report-a.docx", 1, "Report A"],
  ["powerpoint", "deck-a.pptx", 4, "Deck A"],
  ["excel", "sales.xlsx", 2, "Region"],
] as const) {
  test(tool + " local PDF", async ({ page }, info) => {
    await page.goto("/tools/" + tool + "-to-pdf");
    await page
      .getByTestId("file-input")
      .setInputFiles("tests/fixtures/docs/" + name);
    await page.getByTestId("run").click();
    await expect(page.getByTestId("result")).toBeVisible();
    const preview = page.getByTestId("document-preview").last();
    await expect(preview.locator("img").first()).toBeVisible();
    const screen = await preview.screenshot({
      path: info.outputPath("office.png"),
    });
    if (tool === "powerpoint") {
      // Deck A uses translucent green theme polygons on a white slide.
      const pixels = await sharp(screen).removeAlpha().raw().toBuffer();
      let green = 0,
        purple = 0;
      for (let i = 0; i < pixels.length; i += 3) {
        const r = pixels[i],
          g = pixels[i + 1],
          b = pixels[i + 2];
        if (g > r + 15 && g > b + 40) green++;
        if (b > g + 40 && r > g + 40) purple++;
      }
      expect(green).toBeGreaterThan(pixels.length / 300);
      expect(purple).toBeLessThan(green / 10);
    }
    const [d] = await Promise.all([
      page.waitForEvent("download"),
      page.getByTestId("download").click(),
    ]);
    const bytes = await readFile((await d.path())!);
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(count);
    const text = pdf.context
      .enumerateIndirectObjects()
      .flatMap(([, o]) =>
        o instanceof PDFRawStream && !o.dict.toString().includes("/Image")
          ? [
              ...Buffer.from(decodePDFRawStream(o).decode())
                .toString()
                .matchAll(/<([a-f0-9]+)>\s*Tj/gi),
            ].map((m) => Buffer.from(m[1], "hex").toString("latin1"))
          : [],
      )
      .join(" ");
    console.log(tool, text.slice(0, 90));
    expect(text).toContain(word);
  });
}

test("Excel local PDF print area and landscape", async ({ page }) => {
  await page.goto("/tools/excel-to-pdf");
  await page
    .getByTestId("file-input")
    .setInputFiles("tests/fixtures/docs/sales.xlsx");
  await page.getByPlaceholder("All visible sheets").fill("Sales");
  await page.getByPlaceholder("A1:G30").fill("A1:D3");
  await page
    .locator("select")
    .filter({ has: page.locator("option[value=landscape]") })
    .selectOption("landscape");
  await page.getByTestId("run").click();
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("download").click(),
  ]);
  const pdf = await PDFDocument.load(await readFile((await d.path())!));
  expect(pdf.getPageCount()).toBe(1);
  expect(pdf.getPage(0).getWidth()).toBeGreaterThan(pdf.getPage(0).getHeight());
});
