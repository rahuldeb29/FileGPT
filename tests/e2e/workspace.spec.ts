import { offered } from "./helpers";
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
const fixture = "tests/fixtures/";
const docs = fixture + "docs/";
async function drop(page: Page, file: string, paste = false) {
  const name = file.split("/").pop()!;
  await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
  await page.evaluate(
    ({ b64, name, paste }) => {
      const data = new DataTransfer();
      data.items.add(
        new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name),
      );
      if (paste)
        document.body.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
      else
        for (const type of ["dragenter", "dragover", "drop"])
          document.body.dispatchEvent(
            new DragEvent(type, {
              dataTransfer: data,
              bubbles: true,
              cancelable: true,
            }),
          );
    },
    { b64: (await readFile(file)).toString("base64"), name, paste },
  );
  await expect(page.getByTestId("global-drop-overlay")).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
}
async function run(page: Page) {
  await page.getByTestId("run").click();
  await expect(page.getByTestId("result")).toBeVisible({ timeout: 90000 });
}
async function save(page: Page) {
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("download").first().click(),
  ]);
  return readFile(await d.path());
}
async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: "test-results/qa/" + name + ".png" });
}
test("home PNG to WebP, compression and lossless metadata removal", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/");
  await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
  await shot(page, "desktop-home");
  await drop(page, fixture + "alpha.png");
  await expect(page.getByTestId("file-format")).toHaveText("PNG");
  await expect(page.getByTestId("run")).toHaveCount(0);
  await expect(page.getByTestId("source-preview").locator("img")).toBeVisible();
  for (const id of [
    "compress-target",
    "convert-webp",
    "convert-jpeg",
    "resize",
    "image-crop",
    "image-background",
    "images-to-pdf",
    "image-remove-metadata",
  ])
    await offered(page, id);
  await shot(page, "desktop-image");
  await page.getByTestId("theme-toggle").first().click();
  await shot(page, "desktop-dark");
  await page.getByTestId("theme-toggle").first().click();
  await page.getByTestId("tool-convert-webp").click();
  await run(page);
  const converted = await save(page);
  expect((await sharp(converted).metadata()).format).toBe("webp");
  await shot(page, "desktop-result");
  await page.getByTestId("continue").click();
  await expect(page.getByTestId("file-format")).toHaveText("WebP");
  await page.getByTestId("tool-compress-target").click();
  await page.getByLabel("Target size").fill("2");
  await run(page);
  const image = await save(page);
  expect(image.length).toBeLessThan(converted.length);
  expect(image.length).toBeLessThanOrEqual(2048);
  await page.getByTestId("continue").click();
  await (await offered(page, "image-remove-metadata")).click();
  await run(page);
  const final = await save(page);
  console.log(
    "PNG pipeline bytes",
    converted.length,
    image.length,
    final.length,
  );
  expect(
    (await sharp(final).raw().toBuffer()).equals(
      await sharp(image).raw().toBuffer(),
    ),
  ).toBeTruthy();
  await expect(page).toHaveURL(/\/$/);
});
test("mobile drop and paste preserve selections and settings", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await drop(page, fixture + "alpha.png");
  await page.getByTestId("tool-resize").click();
  await page.getByLabel("Width").fill("305");
  await page.getByRole("button", { name: /All actions/ }).click();
  await expect(page.getByTestId("run")).toHaveCount(0);
  await page.getByTestId("tool-resize").click();
  await expect(page.getByLabel("Width")).toHaveValue("305");
  await drop(page, docs + "text-3p.pdf", true);
  await expect(page.getByTestId("doc-files").locator("li")).toHaveCount(2);
  await expect(page.getByTestId("tool-zip-create")).toBeVisible();
  await expect(page.getByTestId("tool-resize")).toHaveCount(0);
  await expect(page.locator(".rendered-page canvas")).toBeVisible();
  await shot(page, "mobile-mixed");
  await page.getByLabel("File selection", { exact: true }).click();
  await page.getByLabel("Include alpha.png").click();
  await expect(page.getByLabel("Include alpha.png")).not.toBeChecked();
  await expect(page.getByTestId("tool-pdf-unlock")).toHaveCount(0);
  await expect(
    page.getByTestId("document-preview").locator(".rendered-page canvas"),
  ).toBeVisible();
  await shot(page, "mobile-pdf");
  await (await offered(page, "pdf-protect")).click();
  await expect(page.getByTestId("run")).toBeVisible();
  await expect(
    page.getByTestId("document-preview").locator("img").first(),
  ).toBeVisible();
  await shot(page, "mobile-protect");
});
test("Assistant acts on selection and undo restores the original", async ({
  page,
}) => {
  await page.goto("/");
  await drop(page, fixture + "alpha.png");
  await page.getByTestId("command").fill("convertt this image to webp");
  await page.getByTestId("command-run").click();
  await expect(page.getByTestId("file-format")).toHaveText("WebP");
  await page.getByTestId("command").fill("Undo that");
  await page.getByTestId("command-run").click();
  await expect(page.getByTestId("file-format")).toHaveText("PNG");
});
test("homepage PDF compression returns a readable two page file", async ({
  page,
}) => {
  await page.goto("/");
  await drop(page, docs + "photos-2p.pdf");
  await page.getByTestId("tool-pdf-compress").click();
  await run(page);
  const bytes = await save(page);
  const original = await readFile(docs + "photos-2p.pdf");
  console.log("PDF compression bytes", original.length, bytes.length);
  expect(bytes.length).toBeLessThan(original.length);
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
});

test("mixed inputs assemble a PDF without changing the route", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByTestId("file-input")
    .setInputFiles([fixture + "alpha.png", docs + "text-3p.pdf"]);
  await page.getByTestId("combine-pdf").click();
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("assistant-download").click(),
  ]);
  const out = await PDFDocument.load(await readFile(await d.path()));
  expect(out.getPageCount()).toBe(4);
});
test("multi-part Assistant plan trims the last two pages of a merge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page
    .getByTestId("file-input")
    .setInputFiles([docs + "text-3p.pdf", docs + "text-5p.pdf"]);
  await expect(page.getByTestId("tool-pdf-merge")).toBeVisible();
  await page
    .getByTestId("command")
    .fill(
      "Merge these PDFs, remove the last two pages and compress below 200 KB.",
    );
  await page.getByTestId("command-run").click();
  const result = page.getByTestId("assistant-download");
  await expect(result).toBeInViewport({ ratio: 1, timeout: 55000 });
  await expect(page.locator(".job-card ol")).toBeInViewport();
  const [d] = await Promise.all([
    page.waitForEvent("download", { timeout: 55000 }),
    result.click({ timeout: 55000 }),
  ]);
  const bytes = await readFile(await d.path());
  expect(bytes.length).toBeLessThanOrEqual(204800);
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(6);
});
for (const [name, op, expected] of [
  ["report-a.docx", "docx-to-pdf", 1],
  ["sales.xlsx", "xlsx-to-pdf", 2],
  ["deck-a.pptx", "pptx-to-pdf", 4],
  ["forge-audio.wav", "audio-convert", 0],
  ["forge-video.mp4", "video-compress", 0],
] as const) {
  test("home preview and export " + name, async ({ page }) => {
    await page.goto("/");
    await drop(page, docs + name);
    const original = page.getByTestId("source-preview");
    if (op === "docx-to-pdf") {
      await expect(
        original.frameLocator("iframe").locator("section.docx").first(),
      ).toContainText("Report A");
      await shot(page, "desktop-word");
    } else if (op === "xlsx-to-pdf")
      await expect(original.getByLabel("Worksheet")).toBeVisible();
    else if (expected)
      await expect(original.getByTestId("org-frame").first()).toBeVisible();
    else await expect(original.locator("video,audio")).toBeVisible();
    await page.getByTestId("tool-" + op).click();
    if (op === "audio-convert")
      await page.getByLabel("Maximum size").fill("24");
    await run(page);
    const bytes = await save(page);
    console.log(name, bytes.length);
    if (expected)
      expect((await PDFDocument.load(bytes)).getPageCount()).toBe(expected);
    else if (op === "audio-convert")
      expect(bytes.length).toBeLessThanOrEqual(24 * 1024);
    else expect(bytes.toString("ascii", 4, 8)).toBe("ftyp");
  });
}
test("retains organizer changes when switching tools", async ({ page }) => {
  await page.goto("/");
  await drop(page, docs + "text-3p.pdf");
  await page.getByTestId("tool-pdf-organize").click();
  await expect(page.getByTestId("org-item")).toHaveCount(3);
  const org = page.getByTestId("organizer");
  await org.getByTestId("command").fill("remove last page");
  await org.getByTestId("command-run").click();
  await expect(page.getByTestId("org-item")).toHaveCount(2);
  await page.getByRole("button", { name: /All actions/ }).click();
  await (await offered(page, "pdf-split")).click();
  await page.getByRole("button", { name: /All actions/ }).click();
  await page.getByTestId("tool-pdf-organize").click();
  await expect(page.getByTestId("org-item")).toHaveCount(2);
  await org.getByTestId("command").fill("undo that");
  await org.getByTestId("command-run").click();
  await expect(page.getByTestId("org-item")).toHaveCount(3);
});

test("fill an existing PDF text widget and continue without adding another field", async ({
  page,
}) => {
  const pdf = await PDFDocument.create(),
    p = pdf.addPage([500, 600]);
  const field = pdf.getForm().createTextField("City");
  field.setText("Agartala");
  field.addToPage(p, { x: 60, y: 420, width: 200, height: 26 });
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles({
    name: "form.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  await page.getByTestId("tool-pdf-edit").click();
  await page.getByRole("button", { name: "Edit field City" }).click();
  const edit = page.getByLabel("Edit text", { exact: true });
  await expect(edit).toHaveValue("Agartala");
  await edit.fill("Tripura");
  await edit.press("Enter");
  await page.getByRole("button", { name: "Use edited PDF" }).click();
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("assistant-download").click(),
  ]);
  const saved = await PDFDocument.load(await readFile(await d.path()));
  expect(saved.getForm().getFields()).toHaveLength(1);
  expect(saved.getForm().getTextField("City").getText()).toBe("Tripura");
});
test("keeps the native PDF edit and undo history across tools", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await drop(page, "tests/fixtures-resume.pdf");
  const edit = (name: string) =>
    page.getByRole("button", { name: "Edit " + name, exact: true });
  const back = page.getByRole("button", { name: /All actions/ });
  await page.getByTestId("tool-pdf-edit").click();
  await edit("Agartala").click();
  const text = page.getByLabel("Edit text", { exact: true });
  await text.fill("Tripura");
  await expect(
    page.getByLabel("Font", { exact: true }).locator("option:checked"),
  ).toHaveText("Match original");
  await shot(page, "desktop-editor");
  await text.press("Enter");
  await expect(edit("Tripura")).toBeVisible();
  await back.click();
  await (await offered(page, "pdf-protect")).click();
  await expect(
    page.getByTestId("document-preview").locator("img").first(),
  ).toBeVisible();
  await back.click();
  await page.getByTestId("tool-pdf-edit").click();
  await expect(edit("Tripura")).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(edit("Agartala")).toBeVisible();
});

test("a single mobile presentation opens with slide export controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await drop(page, docs + "deck-a.pptx");
  await page.getByTestId("tool-pptx-merge").click();
  await expect(page.getByTestId("org-item")).toHaveCount(4);
  await expect(page.getByTestId("org-mobile-export")).toHaveText(
    "Export slides",
  );
  await expect(
    page.getByTestId("org-item").last().getByTestId("org-frame"),
  ).toBeVisible();
  await shot(page, "mobile-slides");
});
