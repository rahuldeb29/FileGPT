import { offered } from "./helpers";
import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";

const DOCS = path.resolve(__dirname, "../fixtures/docs");
const doc = (name: string) => path.join(DOCS, name);

async function pick(page: Page, url: string, files: string[]) {
  await page.goto(url);
  await page.getByTestId("file-input").setInputFiles(files.map(doc));
  // Merge and Organize tools open the page/slide organizer instead of the file list.
  await expect(
    page.getByTestId("doc-workbench").or(page.getByTestId("organizer")),
  ).toBeVisible();
  await expect(
    page.getByTestId("doc-file-kind").filter({ hasText: "Checking" }),
  ).toHaveCount(0);
}

async function run(page: Page) {
  await page.getByTestId("run").click();
  await expect(page.getByTestId("result")).toBeVisible({ timeout: 90_000 });
}

async function download(page: Page, info: TestInfo, testId = "download") {
  const [dl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId(testId).first().click(),
  ]);
  const out = info.outputPath(dl.suggestedFilename());
  await dl.saveAs(out);
  return {
    name: dl.suggestedFilename(),
    path: out,
    bytes: new Uint8Array(await readFile(out)),
  };
}

const pageCount = async (b: Uint8Array) =>
  (await PDFDocument.load(b)).getPageCount();

test("Assistant image limit, follow-up and undo", async ({ page }) => {
  await page.goto("/assistant");
  await page
    .getByTestId("file-input")
    .setInputFiles([doc("photo.jpg"), doc("photo.jpg")]);
  const run = async (t: string) => {
    await page.getByTestId("command").fill(t);
    await page.getByTestId("command-run").click();
    await expect(page.getByTestId("command")).toHaveValue("");
  };
  await run("Compress each image below 50 KB.");
  const links = page.getByTestId("assistant-download");
  await expect(links).toHaveCount(2);
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    links.first().click(),
  ]);
  const data = await readFile((await d.path())!);
  expect(data.length).toBeLessThan(51200);
  expect((await sharp(data).metadata()).format).toBe("jpeg");
  await run("Convert all images to WebP.");
  await expect(links.first()).toContainText(".webp");
  await run("Undo the last change.");
  await expect(links.first()).toContainText(".jpg");
});

test("PDF highlight exports a vector object", async ({ page }) => {
  await page.goto("/tools/edit-pdf");
  await page.getByTestId("file-input").setInputFiles(doc("text-3p.pdf"));
  await page
    .getByRole("button", { name: /^Edit / })
    .first()
    .waitFor();
  await page.getByRole("button", { name: "Highlight", exact: true }).click();
  await page
    .locator('[data-testid="pdf-editor"] div.relative canvas')
    .first()
    .click({ position: { x: 120, y: 250 } });
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.getByRole("button", { name: "Edit Highlight" }).waitFor();
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save PDF" }).click(),
  ]);
  const data = await readFile((await d.path())!);
  const docOut = await PDFDocument.load(data);
  expect(docOut.getPageCount()).toBe(3);
  expect(docOut.getPage(0).node.Resources()?.toString()).toContain("ExtGState");
});

function bottleFixture() {
  return sharp(
    Buffer.from(
      '<svg width="600" height="500" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="500" fill="#eee"/><rect x="190" y="135" width="210" height="275" fill="#183765" rx="48"/><rect x="235" y="55" width="120" height="100" fill="#292829" rx="16"/><circle cx="295" cy="278" r="60" fill="#ff642f"/></svg>',
    ),
  )
    .png()
    .toBuffer();
}

test("Assistant removes background, resizes, converts and archives real WebP pixels", async ({
  page,
}) => {
  test.setTimeout(180000);
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles({
    name: "bottle.png",
    mimeType: "image/png",
    buffer: await bottleFixture(),
  });
  await expect(page.getByTestId("doc-file-kind")).toContainText("PNG");
  await page
    .getByTestId("command")
    .fill(
      "remove bacground from all photos nd resize them to 300px and convert to webp then create a zip",
    );
  await page.getByTestId("command-run").click();
  const [saved] = await Promise.all([
    page.waitForEvent("download", { timeout: 120000 }),
    page.getByTestId("assistant-download").click({ timeout: 120000 }),
  ]);
  const archive = unzipSync(await readFile(await saved.path()));
  const names = Object.keys(archive);
  expect(names).toHaveLength(1);
  expect(names[0]).toMatch(/\.webp$/i);
  const image = sharp(archive[names[0]]);
  expect(await image.metadata()).toMatchObject({
    format: "webp",
    width: 300,
    height: 250,
    hasAlpha: true,
  });
  const pixels = await image.raw().toBuffer();
  expect(pixels[3]).toBeLessThan(30);
  expect(pixels[(125 * 300 + 150) * 4 + 3]).toBeGreaterThan(220);
});

test("Background removal downloads transparent PNG", async ({ page }, info) => {
  test.setTimeout(180000);
  const image = await bottleFixture();
  await page.goto("/tools/remove-background");
  await page.getByTestId("file-input").setInputFiles({
    name: "bottle.png",
    mimeType: "image/png",
    buffer: image,
  });
  await run(page);
  const data = await sharp((await download(page, info)).bytes)
    .ensureAlpha()
    .raw()
    .toBuffer();
  expect(data[3]).toBeLessThan(30);
  expect(data[(250 * 600 + 300) * 4 + 3]).toBeGreaterThan(220);
});

for (const [slug, input, ext] of [
  ["audio-converter", "forge-audio.wav", "mp3"],
  ["compress-video", "forge-video.mp4", "mp4"],
  ["video-converter", "forge-video.mp4", "webm"],
]) {
  test("Local media " + slug, async ({ page }, info) => {
    test.skip(
      !existsSync(doc(input)),
      "Run npm run fixtures:media with native FFmpeg.",
    );
    test.setTimeout(180000);
    await pick(page, "/tools/" + slug, [input]);
    if (ext === "webm")
      await page.getByLabel("Output format").selectOption("webm");
    if (ext === "mp4")
      await page.getByRole("spinbutton", { name: /Maximum size/ }).fill("55");
    await run(page);
    const out = await download(page, info);
    expect(out.name.endsWith("." + ext)).toBe(true);
    expect(out.bytes.length).toBeGreaterThan(1000);
    if (ext === "mp4") expect(out.bytes.length).toBeLessThanOrEqual(55 * 1024);
  });
}

test("OCR adds searchable text to a scanned page", async ({ page }) => {
  test.setTimeout(180000);
  const image = await sharp(
    Buffer.from(
      '<svg width="900" height="280" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/><text x="60" y="130" font-family="Arial" font-size="65" fill="black">Sample report 2026</text></svg>',
    ),
  )
    .png()
    .toBuffer();
  const doc = await PDFDocument.create();
  doc
    .addPage([450, 140])
    .drawImage(await doc.embedPng(image), { width: 450, height: 140 });
  await page.goto("/tools/ocr-pdf");
  await page.getByTestId("file-input").setInputFiles({
    name: "scan.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await doc.save()),
  });
  await run(page);
  await expect(page.getByTestId("result")).toContainText("searchable");
});

test("PDF text becomes editable Word paragraphs", async ({ page }, info) => {
  await pick(page, "/tools/pdf-to-word", ["text-3p.pdf"]);
  await run(page);
  const pkg = unzipSync((await download(page, info)).bytes);
  expect(strFromU8(pkg["word/document.xml"])).toContain("quick brown fox");
});

test("Inline PDF text, zoom, undo, redo and export", async ({ page }, info) => {
  await page.goto("/tools/edit-pdf");
  await page.getByTestId("file-input").setInputFiles(doc("text-3p.pdf"));
  const editor = page.getByTestId("pdf-editor");
  await editor.getByRole("button", { name: "Fit width" }).click();
  const original = editor.getByRole("button", { name: /Edit Alpha/ });
  await original.click();
  const input = editor.getByLabel("Edit text", { exact: true });
  await input.fill("New");
  await input.press("Enter");
  const updated = editor.getByRole("button", { name: "Edit New", exact: true });
  await expect(updated).toBeVisible();
  await editor.getByText("Undo", { exact: true }).click();
  await expect(original).toBeVisible();
  await editor.getByText("Redo", { exact: true }).click();
  await expect(updated).toBeVisible();
  const [dl] = await Promise.all([
    page.waitForEvent("download"),
    editor.getByText("Save PDF").click(),
  ]);
  const path = info.outputPath("edited.pdf");
  await dl.saveAs(path);
  expect(await pageCount(await readFile(path))).toBe(3);
});

test("PDF mobile tap and repeated edit", async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    await page.goto("/tools/edit-pdf");
    await page.getByTestId("file-input").setInputFiles(doc("text-3p.pdf"));
    const editor = page.getByTestId("pdf-editor");
    const title = editor.getByRole("button", { name: /Edit Alpha/ });
    await expect(title).toBeVisible();
    await editor.getByText("Fit width").tap();
    await title.tap();
    const input = editor.getByLabel("Edit text", { exact: true });
    await input.fill("First");
    await editor.getByText("Apply", { exact: true }).tap();
    await editor.getByRole("button", { name: "Edit First", exact: true }).tap();
    await input.fill("Second");
    await editor.getByText("Apply", { exact: true }).tap();
    await expect(
      editor.getByRole("button", { name: "Edit Second", exact: true }),
    ).toBeVisible();
  } finally {
    await page.close();
  }
});

test("Crop to exact pixels", async ({ page }, info) => {
  await pick(page, "/tools/crop-image", ["photo.jpg"]);
  await page.getByLabel("Aspect ratio").selectOption("1");
  await page.getByRole("spinbutton", { name: "width" }).fill("120");
  await run(page);
  const meta = await sharp((await download(page, info)).bytes).metadata();
  expect([meta.width, meta.height]).toEqual([120, 120]);
});

test("Protect and unlock a PDF locally", async ({ page }, info) => {
  await pick(page, "/tools/protect-pdf", ["text-3p.pdf"]);
  await page.locator('[name="password"]').fill("SamplePass!");
  await page.locator('[name="confirm"]').fill("SamplePass!");
  await run(page);
  const locked = await download(page, info);
  await expect(PDFDocument.load(locked.bytes)).rejects.toThrow(/encrypted/i);
  await page.goto("/tools/unlock-pdf");
  await page.getByTestId("file-input").setInputFiles(locked.path);
  await page.locator('[name="password"]').fill("SamplePass!");
  await run(page);
  expect(await pageCount((await download(page, info)).bytes)).toBe(3);
});

test("Merge PDF: files open as pages in the organizer, merge keeps every page", async ({
  page,
}, info) => {
  await pick(page, "/tools/merge-pdf", ["text-3p.pdf", "text-5p.pdf"]);
  await expect(page.getByTestId("org-item")).toHaveCount(8, {
    timeout: 30_000,
  });
  // Put text-5p.pdf first: select its pages from the source panel, move them to position 1.
  await page
    .getByTestId("org-source")
    .nth(1)
    .getByRole("button", { name: /^Select all pages/ })
    .click();
  await page.getByTestId("org-move-selected").click();
  await page.getByTestId("org-move-input").fill("1");
  await page.getByTestId("org-move-confirm").click();
  await expect(page.getByTestId("org-item").first()).toHaveAttribute(
    "data-label",
    "text-5p.pdf#1",
  );
  await page.getByTestId("org-export").click();
  await expect(page.getByTestId("result")).toBeVisible({ timeout: 90_000 });
  const out = await download(page, info);
  expect(out.name).toBe("text-3p-merged.pdf");
  expect(await pageCount(out.bytes)).toBe(8);
});

test("home page suggests tools that fit the dropped files", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByTestId("file-input")
    .setInputFiles([doc("text-3p.pdf"), doc("text-5p.pdf")]);
  await expect(page.getByTestId("suggestions")).toBeVisible();
  await expect(page.getByTestId("run")).toHaveCount(0);
  await expect(page.getByTestId("tool-pdf-merge")).toBeVisible();
  await expect(page.getByTestId("tool-pdf-organize")).toBeVisible();
  await expect(page.getByTestId("tool-pdf-split")).toHaveCount(0); // one PDF at a time
  await page.getByRole("button", { name: "Remove text-5p.pdf" }).click();
  // The first few tools, with the rest one press away.
  await expect(page.getByTestId("tool-pdf-compress")).toBeVisible();
  await expect(page.getByTestId("tool-pdf-split")).toHaveCount(0);
  await offered(page, "pdf-split");
});

test("Merge PDF with one file opens the organizer ready for more files", async ({
  page,
}) => {
  await pick(page, "/tools/merge-pdf", ["text-3p.pdf"]);
  await expect(page.getByTestId("org-item")).toHaveCount(3, {
    timeout: 30_000,
  });
  await expect(page.getByTestId("org-add")).toBeVisible();
});

test("Split PDF into single pages and download all as one ZIP", async ({
  page,
}, info) => {
  await pick(page, "/tools/split-pdf", ["text-3p.pdf"]);
  await page
    .getByTestId("doc-workbench")
    .getByLabel("Split")
    .selectOption("each");
  await run(page);
  await expect(page.getByTestId("result-files").locator("li")).toHaveCount(3);
  const zip = await download(page, info, "download-all");
  const files = unzipSync(zip.bytes);
  expect(Object.keys(files)).toHaveLength(3);
  for (const b of Object.values(files)) expect(await pageCount(b)).toBe(1);
});

test("Compress PDF really shrinks a photo PDF and keeps every page", async ({
  page,
}, info) => {
  const before = (await stat(doc("photos-2p.pdf"))).size;
  await pick(page, "/tools/compress-pdf", ["photos-2p.pdf"]);
  await run(page);
  const out = await download(page, info);
  expect(out.bytes.length).toBeLessThan(before * 0.6);
  expect(await pageCount(out.bytes)).toBe(2);
  await expect(page.getByTestId("result-notes")).toContainText(
    "2 pictures compressed again",
  );
});

test("Organize PDF: thumbnails, rotate, delete, duplicate", async ({
  page,
}, info) => {
  await pick(page, "/tools/organize-pdf", ["text-3p.pdf"]);
  const items = page.getByTestId("org-item");
  await expect(items).toHaveCount(3, { timeout: 30_000 });
  await expect(items.first().locator("img")).toBeVisible();
  await items.nth(1).hover();
  await page.getByRole("button", { name: "Delete page 2" }).first().click();
  await items.first().hover();
  await page.getByRole("button", { name: "Rotate page 1 clockwise" }).click();
  await items.nth(1).hover();
  await page.getByRole("button", { name: "Duplicate page 2" }).click();
  await expect(items).toHaveCount(3);
  await page.getByTestId("org-export").click();
  await expect(page.getByTestId("result")).toBeVisible({ timeout: 90_000 });
  const out = await PDFDocument.load((await download(page, info)).bytes);
  expect(out.getPages().map((p) => p.getRotation().angle)).toEqual([90, 0, 0]);
});

test("PDF to JPG renders every page with PDF.js", async ({ page }, info) => {
  await pick(page, "/tools/pdf-to-jpg", ["text-3p.pdf"]);
  await page.getByLabel("Resolution").selectOption("72");
  await run(page);
  await expect(page.getByTestId("result-files").locator("li")).toHaveCount(3);
  const first = await download(page, info);
  const meta = await sharp(Buffer.from(first.bytes)).metadata();
  expect(meta.format).toBe("jpeg");
  expect(meta.width).toBe(595); // A4 at 72 DPI
});

test("PDF to Text extracts the text layer", async ({ page }, info) => {
  await pick(page, "/tools/pdf-to-text", ["text-3p.pdf"]);
  await run(page);
  const text = new TextDecoder().decode((await download(page, info)).bytes);
  expect(text).toContain("Alpha report — page 2");
  expect(text).toContain("The quick brown fox");
});

test("a damaged PDF fails with a clear error and can be retried", async ({
  page,
}) => {
  await pick(page, "/tools/compress-pdf", ["broken.pdf"]);
  await page.getByTestId("run").click();
  await expect(page.getByTestId("job-error")).toHaveAttribute(
    "data-code",
    "CORRUPT_FILE",
  );
  await expect(page.getByTestId("run")).toHaveText("Try again");
});

test("Merge PowerPoint keeps both themes and every slide", async ({
  page,
}, info) => {
  await pick(page, "/tools/merge-powerpoint", ["deck-a.pptx", "deck-b.pptx"]);
  await expect(page.getByTestId("org-item")).toHaveCount(7, {
    timeout: 30_000,
  });
  await page.getByTestId("org-export").click();
  await expect(page.getByTestId("result")).toBeVisible({ timeout: 90_000 });
  const out = await download(page, info);
  expect(out.name).toMatch(/\.pptx$/);
  const files = unzipSync(out.bytes);
  const slides = strFromU8(files["ppt/presentation.xml"]!).match(
    /<p:sldId /g,
  )!.length;
  expect(slides).toBe(7);
  expect(
    Object.keys(files).filter((k) => /^ppt\/slideMasters\/[^/]+\.xml$/.test(k))
      .length,
  ).toBeGreaterThanOrEqual(2);
});

test("Merge Word and Merge Excel produce valid Office files", async ({
  page,
}, info) => {
  await pick(page, "/tools/merge-word", ["report-a.docx", "report-b.docx"]);
  await run(page);
  const docx = unzipSync((await download(page, info)).bytes);
  expect(strFromU8(docx["word/document.xml"]!)).toContain("Report B");

  await pick(page, "/tools/merge-excel", ["sales.xlsx", "sales-east.xlsx"]);
  await run(page);
  const xlsx = unzipSync((await download(page, info)).bytes);
  expect(strFromU8(xlsx["xl/workbook.xml"]!)).toContain('name="Sales 2"');
});

test("archives: create a ZIP, refuse a decompression bomb", async ({
  page,
}, info) => {
  await pick(page, "/tools/create-zip", ["people.csv", "notes.txt"]);
  await run(page);
  expect(
    Object.keys(unzipSync((await download(page, info)).bytes)).sort(),
  ).toEqual(["notes.txt", "people.csv"]);

  await pick(page, "/tools/extract-zip", ["bomb.zip"]);
  await page.getByTestId("run").click();
  await expect(page.getByTestId("job-error")).toHaveAttribute(
    "data-code",
    "UNSAFE_ARCHIVE",
  );
});

test("data: CSV to JSON, then chain the result into JSON to YAML", async ({
  page,
}, info) => {
  await pick(page, "/tools/csv-to-json", ["people.csv"]);
  await run(page);
  const json = JSON.parse(
    new TextDecoder().decode((await download(page, info)).bytes),
  );
  expect(json[0]).toEqual({
    name: "Ada",
    age: 36,
    email: "ada@example.com",
    active: true,
  });
  await page.getByTestId("use-results").click();
  await expect(page.getByTestId("doc-file-kind").first()).toContainText("JSON");
  await page.getByTestId("tool-json-to-yaml").click();
  await run(page);
  expect(
    new TextDecoder().decode((await download(page, info)).bytes),
  ).toContain("name: Ada");
});

test("images open in JPG to PDF from the image workspace", async ({
  page,
}, info) => {
  await page.goto("/");
  await page
    .getByTestId("file-input")
    .setInputFiles([
      doc("photo.jpg"),
      path.resolve(__dirname, "../fixtures/alpha.png"),
    ]);
  await page.getByTestId("tool-images-to-pdf").click();
  await expect(page.getByTestId("doc-workbench")).toBeVisible();
  await run(page);
  expect(await pageCount((await download(page, info)).bytes)).toBe(2);
});

test("cancel stops a running document job and the next run works", async ({
  page,
}, info) => {
  await pick(page, "/tools/compress-pdf", ["photos-2p.pdf"]);
  await page.getByTestId("doc-preset-custom").check();
  await page.getByLabel("Target size", { exact: true }).fill("50");
  await page.getByTestId("run").click();
  await page.getByTestId("cancel").click();
  await expect(page.getByTestId("run")).toBeEnabled();
  await page.getByTestId("doc-preset-high").check();
  await run(page);
  expect(await pageCount((await download(page, info)).bytes)).toBe(2);
});

for (const [slug, format] of [
  ["pdf-to-png", "png"],
  ["pdf-to-webp", "webp"],
] as const) {
  test(`${slug} renders real ${format} images`, async ({ page }, info) => {
    await pick(page, `/tools/${slug}`, ["text-3p.pdf"]);
    await page.getByLabel("Resolution").selectOption("72");
    await page.getByLabel("Pages to convert").fill("2");
    await run(page);
    const out = await download(page, info);
    expect(out.name).toBe(`text-3p-page-2.${format}`);
    expect((await sharp(Buffer.from(out.bytes)).metadata()).format).toBe(
      format,
    );
  });
}
