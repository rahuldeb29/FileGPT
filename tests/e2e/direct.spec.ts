import { test, expect } from "@playwright/test";
import sharp from "sharp";
import fontkit from "@pdf-lib/fontkit";
import { degrees, StandardFonts, rgb } from "pdf-lib";
import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { readFile } from "node:fs/promises";
for (const mixed of [false, true])
  test(
    "Direct OCR edit " + (mixed ? "mixed" : "scan"),
    async ({ page }, info) => {
      const img = await sharp(
        Buffer.from(
          '<svg width="960" height="280" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#faf3db"/><text x="70" y="175" font-family="Arial" font-size="72" fill="#192d4a">Sample report 2026</text></svg>',
        ),
      )
        .png()
        .toBuffer();
      const pdf = await PDFDocument.create(),
        pg = pdf.addPage([480, 380]);
      pg.drawImage(await pdf.embedPng(img), {
        width: 480,
        height: 140,
        y: 100,
      });
      if (mixed) pg.drawText("Native title", { x: 45, y: 312, size: 20 });
      pdf.addPage().drawText("Page two");
      await page.goto("/tools/edit-pdf");
      await page.getByTestId("file-input").setInputFiles({
        name: "scan.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from(await pdf.save()),
      });
      const btn = (name: string) =>
        page.getByRole("button", { name, exact: true });
      await expect(btn("Edit Sample")).toBeVisible({ timeout: 75000 });
      await btn("Edit Sample").click();
      const input = page.getByLabel("Edit text", { exact: true });
      await expect(input).toHaveValue("Sample");
      expect(
        await input.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)),
      ).toBeGreaterThan(20);
      await input.fill("Final");
      await input.press("Enter");
      await expect(btn("Edit Final")).toBeVisible();
      await btn("Compare edits").click();
      await expect(page.getByTestId("compare")).toBeVisible();
      await page.screenshot({ path: info.outputPath("scan.png") });
      const [d] = await Promise.all([
        page.waitForEvent("download"),
        btn("Save PDF").click(),
      ]);
      const out = await PDFDocument.load(await readFile((await d.path())!));
      expect(out.getPageCount()).toBe(2);
      expect(
        out.context
          .enumerateIndirectObjects()
          .some(
            ([, obj]) =>
              obj instanceof PDFRawStream &&
              !obj.dict.toString().includes("/Image") &&
              Buffer.from(decodePDFRawStream(obj).decode())
                .toString()
                .includes("46696E616C"),
          ),
      ).toBe(true);
    },
  );
for (const [slug, fixture] of [
  ["compress-pdf", "docs/photos-2p.pdf"],
  ["compress-image", "photo.jpg"],
  ["remove-background", "photo.jpg"],
])
  test("Compare " + slug, async ({ page }, info) => {
    await page.goto("/tools/" + slug);
    await page.getByTestId("file-input").setInputFiles(
      slug === "remove-background"
        ? {
            name: "object.jpg",
            mimeType: "image/jpeg",
            buffer: await sharp(
              Buffer.from(
                '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="500"><rect width="600" height="500" fill="#eee"/><rect x="190" y="135" width="210" height="275" fill="#183765" rx="48"/><circle cx="295" cy="278" r="60" fill="#ff642f"/></svg>',
              ),
            )
              .jpeg()
              .toBuffer(),
          }
        : "tests/fixtures/" + fixture,
    );
    if (slug === "compress-image")
      await page.getByTestId("mode-quality").click();
    else await page.getByTestId("run").click();
    const bar = page.getByTestId("comparison").first();
    await bar
      .getByRole("button", { name: "Compare", exact: true })
      .click({ timeout: 90000 });
    const slider = bar.getByTestId("compare");
    await slider.focus();
    await slider.press("ArrowRight");
    await expect(slider).toHaveValue("51");
    await bar.getByRole("button", { name: "Side by side" }).click();
    await expect(bar.locator("img")).toHaveCount(2);
    await bar.screenshot({ path: info.outputPath("pair.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(bar).toBeVisible();
    await bar.screenshot({ path: info.outputPath("phone.png") });
    expect(
      await bar.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  });

test("Inline PDF creates a real form field and a Greek subset", async ({
  page,
}) => {
  const pdf = await PDFDocument.create();
  const pg = pdf.addPage([420, 520]);
  pg.drawText("Sample", { x: 40, y: 460, size: 18 });
  await page.goto("/tools/edit-pdf");
  await page.getByTestId("file-input").setInputFiles({
    name: "field.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  const input = page.getByLabel("Edit text", { exact: true });
  await btn("Edit Sample").click();
  await input.fill("\u0393\u03b5\u03b9\u03b1");
  await input.press("Enter");
  await expect(btn("Edit \u0393\u03b5\u03b9\u03b1")).toBeVisible();
  await btn("Form field").click();
  await page
    .locator("div.shadow-card canvas")
    .last()
    .click({ position: { x: 80, y: 210 } });
  await input.fill("Example");
  await input.press("Enter");
  await expect(btn("Edit form field")).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    btn("Save PDF").click(),
  ]);
  const out = await PDFDocument.load(await readFile((await download.path())!));
  const form = out.getForm();
  expect(form.getFields()).toHaveLength(1);
  expect(form.getTextField(form.getFields()[0].getName()).getText()).toBe(
    "Example",
  );
  expect(
    out.context
      .enumerateIndirectObjects()
      .some(
        ([, o]) =>
          !(o instanceof PDFRawStream) && o.toString().includes("/ToUnicode"),
      ),
  ).toBe(true);
});

test("Table font and color, rotated label and embedded subset", async ({
  page,
}) => {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const table = doc.addPage([520, 500]);
  table.drawText("Invoice", { x: 45, y: 435, size: 25 });
  table.drawRectangle({
    x: 40,
    y: 265,
    width: 340,
    height: 50,
    borderWidth: 1,
    borderColor: rgb(0, 0, 0),
    color: rgb(1, 0.98, 0.85),
  });
  table.drawLine({
    start: { x: 210, y: 265 },
    end: { x: 210, y: 315 },
    thickness: 1,
  });
  table.drawText("Balance", {
    x: 52,
    y: 285,
    size: 14,
    font: doc.embedStandardFont(StandardFonts.TimesRomanBold),
    color: rgb(0.2, 0.4, 0.6),
  });
  table.drawText("149", { x: 240, y: 285, size: 16 });
  table.drawText("Rotated", { x: 460, y: 50, rotate: degrees(90), size: 12 });
  const embedded = await doc.embedFont(
    await readFile("public/fonts/greek.woff"),
    { subset: true },
  );
  doc
    .addPage([520, 500])
    .drawText("\u0393\u03b5\u03b9\u03b1", {
      font: embedded,
      x: 60,
      y: 405,
      size: 22,
    });
  await page.goto("/tools/edit-pdf");
  await page
    .getByTestId("file-input")
    .setInputFiles({
      name: "table.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await doc.save()),
    });
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  const input = page.getByLabel("Edit text", { exact: true });
  await btn("Edit Balance").click();
  await expect(input).toHaveValue("Balance");
  await expect(page.getByLabel("Color", { exact: true })).toHaveValue(
    "#336699",
  );
  expect(
    await input.evaluate((el) => getComputedStyle(el).fontFamily),
  ).toContain("Times");
  await page.getByText("Properties", { exact: true }).click();
  await expect(page.getByLabel("size", { exact: true })).toHaveValue("14");
  await input.fill("Paid");
  await input.press("Enter");
  await expect(btn("Edit Paid")).toBeVisible();
  await expect(btn("Edit Rotated")).toBeVisible();
  await btn("Next").click();
  await btn("Edit \u0393\u03b5\u03b9\u03b1").click();
  await expect(input).toHaveValue("\u0393\u03b5\u03b9\u03b1");
  await input.fill("OK");
  await input.press("Enter");
  await expect(btn("Edit OK")).toBeVisible();
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    btn("Save PDF").click(),
  ]);
  const result = await PDFDocument.load(await readFile((await d.path())!));
  const operators = result.context
    .enumerateIndirectObjects()
    .flatMap(([, o]) =>
      o instanceof PDFRawStream && !o.dict.toString().includes("/FontFile")
        ? [Buffer.from(decodePDFRawStream(o).decode()).toString("latin1")]
        : [],
    )
    .join(" ");
  expect(operators).toContain("50616964");
  expect(operators).toContain("4F4B");
  expect(operators).toContain("526F7461746564");
  expect(operators).not.toContain("42616C616E6365");
});
