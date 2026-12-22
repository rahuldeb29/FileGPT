/**
 * Conversations with real files: the requests that failed in production, the follow-ups people
 * send afterwards, and what actually ends up in the downloaded file.
 */
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import {
  decodePDFRawStream,
  PDFArray,
  PDFDocument,
  type PDFRawStream,
} from "pdf-lib";
import sharp from "sharp";
import { strFromU8, unzipSync } from "fflate";
import { photo, photoPdf, qaBlue, qaRed } from "../qaFixtures";

test.setTimeout(150_000);
type Upload = { name: string; mimeType: string; buffer: Buffer };
let pdf: Upload, blue: Upload, red: Upload, other: Upload;
test.beforeAll(async () => {
  const [a, b, c, d] = await Promise.all([
    photoPdf("ascii85-dct", { width: 1200, height: 800 }),
    qaBlue(),
    qaRed(),
    photoPdf("dct", { pages: 6 }),
  ]);
  const type = "application/pdf";
  pdf = { name: "qa-A.pdf", mimeType: type, buffer: a };
  other = { name: "appendix.pdf", mimeType: type, buffer: d };
  blue = { name: "qa-blue.jpg", mimeType: "image/jpeg", buffer: b };
  red = { name: "qa-red.jpg", mimeType: "image/jpeg", buffer: c };
});

async function open(page: Page, files: Upload[], mode = "Instant") {
  await page.addInitScript((m) => localStorage.setItem("forge.mode", m), mode);
  await page.goto("/");
  await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
  await page.getByTestId("file-input").setInputFiles(files);
  await expect(page.getByTestId("doc-file-kind")).toHaveCount(files.length);
  for (const row of await page.getByTestId("doc-file-kind").all())
    await expect(row).not.toContainText("Checking");
}
async function say(page: Page, text: string) {
  const field = page.getByTestId("command");
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveValue("", { timeout: 120_000 });
  await expect(page.getByLabel("Stop processing")).toHaveCount(0);
}
async function save(page: Page, id = "live-download") {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId(id).first().click(),
  ]);
  return {
    name: file.suggestedFilename(),
    bytes: await readFile(await file.path()),
  };
}
/** "1 2 blue 3": source pages by their text marker, inserted pictures by their pixels. */
async function layout(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return Promise.all(
    doc.getPages().map(async (page) => {
      const list = page.node.Contents();
      const text = (list instanceof PDFArray ? list.asArray() : [list])
        .map((o) =>
          Buffer.from(
            decodePDFRawStream(doc.context.lookup(o) as PDFRawStream).decode(),
          ).toString("latin1"),
        )
        .join("\n")
        .replace(/<([0-9A-Fa-f]+)> Tj/g, (_, hex) =>
          Buffer.from(hex, "hex").toString("latin1"),
        );
      const marker = /Marker QA-(\d+)/.exec(text)?.[1];
      if (marker) return marker;
      const pictures = page.node.Resources()?.lookup(
        // Any picture will do: inserted pages hold exactly one.
        (await import("pdf-lib")).PDFName.of("XObject"),
      ) as import("pdf-lib").PDFDict | undefined;
      const [key] = pictures?.keys() ?? [];
      if (!key) return "blank";
      const stream = pictures!.lookup(key) as PDFRawStream;
      const { channels } = await sharp(Buffer.from(stream.contents)).stats();
      return channels[0]!.mean > channels[2]!.mean ? "red" : "blue";
    }),
  );
}

const REPORTED = [
  "Put the blue image as the second page of the PDF and the red image as page 5, then make the finished PDF less than 700 KB.",
  "Insert qa-blue.jpg as page 2 and qa-red.jpg as page 5, then compress the PDF under 700 KB.",
  "Insert image 1 as page 2 and image 2 as page 5, then compress the PDF under 700 KB.",
];
for (const [i, text] of REPORTED.entries())
  test(
    "inserts both pictures and meets 700 KB, wording " + (i + 1),
    async ({ page }) => {
      await open(page, [pdf, blue, red], i === 2 ? "Live" : "Instant");
      const labels = new Set<string>();
      const field = page.getByTestId("command");
      await field.fill(text);
      await expect(page.getByTestId("understood").locator("li")).toHaveText([
        "Insert qa-blue.jpg as page 2",
        "Insert qa-red.jpg as page 5",
        "Compress qa-A.pdf below 700 KB",
      ]);
      const started = Date.now();
      await field.press("Enter");
      await expect
        .poll(
          async () => {
            for (const label of await page
              .locator("[data-compression] small")
              .allInnerTexts())
              labels.add(/Target < (\S+ KB)/.exec(label)?.[1] ?? "");
            return page.getByTestId("live-download").count();
          },
          { timeout: 120_000, intervals: [50] },
        )
        .toBe(1);
      // The limit on screen is the one that was asked for, from the first moment.
      labels.delete("");
      expect([...labels]).toEqual(["700 KB"]);
      const elapsed = Date.now() - started;
      await expect(page.locator(".workflow header [role=status]")).toHaveText(
        "Completed",
      );
      const out = await save(page);
      console.log(
        "QA",
        ["A", "B", "D"][i],
        out.bytes.length,
        "bytes",
        elapsed,
        "ms to download availability",
      );
      expect(out.bytes.length).toBeLessThan(700 * 1024);
      expect(await layout(out.bytes)).toEqual([
        "1",
        "blue",
        "2",
        "3",
        "red",
        "4",
      ]);
      expect(
        Number(
          await page.getByTestId("actual-size").getAttribute("data-bytes"),
        ),
      ).toBe(out.bytes.length);
    },
  );

test("a quality wish is not a list of files to leave out", async ({ page }) => {
  await open(page, [blue]);
  const started = Date.now();
  await say(
    page,
    "Make this picture smaller than 300 KB but keep it looking good.",
  );
  await expect(page.getByTestId("job")).toHaveAttribute(
    "data-phase",
    "completed",
  );
  const out = await save(page, "assistant-download");
  console.log(
    "QA C",
    out.bytes.length,
    "bytes",
    Date.now() - started,
    "ms including download",
  );
  expect(out.bytes.length).toBeLessThan(300 * 1024);
  const meta = await sharp(out.bytes).metadata();
  await sharp(out.bytes, { failOn: "warning" }).raw().toBuffer();
  expect(meta.format).toBe("jpeg");
  expect(meta.width! / meta.height!).toBeCloseTo(1800 / 1350, 2);
});

test("pictures told apart only by their pixels", async ({ page }) => {
  await open(page, [
    pdf,
    { ...red, name: "IMG_0412.jpg" },
    { ...blue, name: "IMG_0413.jpg" },
  ]);
  await say(page, "Insert the blue photo as page 3");
  expect(await layout((await save(page)).bytes)).toEqual([
    "1",
    "2",
    "blue",
    "3",
    "4",
  ]);
});

test("follow-ups keep working on the result", async ({ page }) => {
  await open(page, [pdf, blue, red]);
  await say(page, "Insert qa-blue.jpg as page 2");
  expect(await layout((await save(page)).bytes)).toEqual([
    "1",
    "blue",
    "2",
    "3",
    "4",
  ]);
  await say(page, "Actually, move that image to the last page.");
  const moved = await save(page);
  expect(await layout(moved.bytes)).toEqual(["1", "2", "3", "4", "blue"]);
  await say(page, "Undo the previous change.");
  expect(await layout((await save(page)).bytes)).toEqual([
    "1",
    "blue",
    "2",
    "3",
    "4",
  ]);
  await say(page, "Redo");
  expect((await save(page)).bytes.equals(moved.bytes)).toBe(true);
  await say(page, "Keep the first three pages.");
  expect(await layout((await save(page)).bytes)).toEqual(["1", "2", "3"]);
  await say(page, "Undo that.");
  expect((await save(page)).bytes.equals(moved.bytes)).toBe(true);
  await say(page, "Convert the result to Word.");
  const word = await save(page, "assistant-download");
  expect(word.name).toMatch(/\.docx$/);
  const xml = strFromU8(
    unzipSync(new Uint8Array(word.bytes))["word/document.xml"]!,
  );
  for (const n of [1, 2, 3, 4]) expect(xml).toContain("QA-" + n);
  // The photo page came along with the very bytes the PDF held.
  const media = Object.entries(unzipSync(new Uint8Array(word.bytes))).filter(
    ([name]) => name.startsWith("word/media/"),
  );
  const source = await PDFDocument.load(moved.bytes);
  const inserted = source.context
    .enumerateIndirectObjects()
    .flatMap(([, o]) => ("contents" in o ? [o as PDFRawStream] : []))
    .map((o) => Buffer.from(o.contents));
  expect(
    media.some(([, b]) => inserted.some((picture) => picture.equals(b))),
  ).toBe(true);
});

test("the same change is applied to the other document", async ({ page }) => {
  await open(page, [pdf, other]);
  await say(page, "Remove page 2 from qa-A.pdf");
  expect(await layout((await save(page, "assistant-download")).bytes)).toEqual([
    "1",
    "3",
    "4",
  ]);
  await say(page, "Do the same thing to the other PDF.");
  const out = await save(page, "assistant-download");
  expect(out.name).toMatch(/^appendix/);
  expect(await layout(out.bytes)).toEqual(["1", "3", "4", "5", "6"]);
});

test("asks one specific question and carries on from the answer", async ({
  page,
}) => {
  await open(page, [pdf, blue, red]);
  const field = page.getByTestId("command");
  await field.fill("Insert the holiday photo as page 2");
  await field.press("Enter");
  const question = page.getByTestId("question");
  await expect(question).toContainText("Which file is it?");
  await expect(page.getByTestId("live-download")).toHaveCount(0);
  await question.getByRole("button", { name: "qa-red.jpg" }).click();
  await expect(field).toHaveValue("", { timeout: 60_000 });
  expect(await layout((await save(page)).bytes)).toEqual([
    "1",
    "red",
    "2",
    "3",
    "4",
  ]);
});

test("nothing runs when part of a request isn't understood", async ({
  page,
}) => {
  await open(page, [pdf]);
  const field = page.getByTestId("command");
  for (const text of [
    "Delete page 2 and then frobnicate the margins",
    "Translate this PDF to French",
    "Remove page 9",
  ]) {
    await field.fill(text);
    await field.press("Enter");
    await expect(page.getByTestId("question")).toBeVisible();
    await expect(field).toHaveValue(text);
    await expect(page.getByTestId("assistant-download")).toHaveCount(0);
  }
});

test("a limit that can't be met reports the real size and offers the result", async ({
  page,
}) => {
  await open(page, [pdf]);
  const field = page.getByTestId("command");
  await field.fill("Compress this PDF below 2 KB");
  await field.press("Enter");
  await expect(page.getByTestId("job")).toHaveAttribute(
    "data-phase",
    "attention",
    { timeout: 120_000 },
  );
  await expect(page.getByText("You asked for less than 2.0 KB")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".sheet")).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId("recovered-download")).toBeInViewport();
  const out = await save(page, "recovered-download");
  expect(out.bytes.length).toBeGreaterThan(2048);
  expect(out.bytes.length).toBeLessThan(pdf.buffer.length);
  expect(await layout(out.bytes)).toEqual(["1", "2", "3", "4"]);
  await page.getByRole("button", { name: "Use this result" }).click();
  await expect(page.getByTestId("assistant-download")).toHaveCount(1);
});

test("parallel work on mixed files leaves everything else alone", async ({
  page,
}) => {
  const clear = await sharp({
    create: {
      width: 400,
      height: 300,
      channels: 4,
      background: { r: 20, g: 120, b: 60, alpha: 0.4 },
    },
  })
    .png()
    .toBuffer();
  await open(page, [
    pdf,
    blue,
    { name: "badge.png", mimeType: "image/png", buffer: clear },
  ]);
  await say(page, "Convert badge.png to WebP and leave the rest unchanged");
  await expect(page.getByTestId("doc-file-kind")).toHaveText([
    /PDF/,
    /JPEG/,
    /WebP/,
  ]);
  const out = await save(page, "assistant-download");
  const meta = await sharp(out.bytes).metadata();
  expect(meta).toMatchObject({ format: "webp", width: 400, hasAlpha: true });
  const { data } = await sharp(out.bytes)
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect(Math.abs(data[3]! - 102)).toBeLessThan(4);
});

test("a large photo stays a photo under a limit on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const large = await photo(4000, 3000, [60, 140, 90], { noise: 10 });
  await open(page, [
    { name: "IMG_2201.jpg", mimeType: "image/jpeg", buffer: large },
  ]);
  await say(page, "make it under 1 mb");
  const out = await save(page, "assistant-download");
  expect(out.bytes.length).toBeLessThan(1024 * 1024);
  expect((await sharp(out.bytes).metadata()).format).toBe("jpeg");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("a correction starts from the files before the last request", async ({
  page,
}) => {
  await open(page, [other]);
  await say(page, "remove page 2 and compress it to 500 kb");
  expect(
    (
      await PDFDocument.load((await save(page, "assistant-download")).bytes)
    ).getPageCount(),
  ).toBe(5);
  // Page 4 of the original, not of the shortened file, and page 2 is back.
  await say(page, "undo only the compression");
  const whole = (await save(page, "assistant-download")).bytes;
  expect((await PDFDocument.load(whole)).getPageCount()).toBe(5);
  await say(page, "undo");
  await say(page, "undo");
  await say(page, "remove page 3");
  await say(page, "no wait i meant page 5");
  expect(
    (await layout((await save(page, "assistant-download")).bytes)).join(" "),
  ).toBe((await layout(other.buffer)).filter((_, i) => i !== 4).join(" "));
});

test("a corrected size is measured from the original picture", async ({
  page,
}) => {
  await open(page, [blue]);
  await say(page, "resize it to 400 px wide");
  expect(
    (await sharp((await save(page, "assistant-download")).bytes).metadata())
      .width,
  ).toBe(400);
  // Enlarging the 400 px result would give a blurred picture of the same width.
  await say(page, "hmm too small, make it 900");
  const direct = await save(page, "assistant-download");
  expect((await sharp(direct.bytes).metadata()).width).toBe(900);
  await say(page, "undo");
  expect(
    (await sharp((await save(page, "assistant-download")).bytes).metadata())
      .width,
  ).toBe(400);
  await say(page, "undo");
  await say(page, "resize it to 900 px wide");
  expect(Buffer.from((await save(page, "assistant-download")).bytes)).toEqual(
    Buffer.from(direct.bytes),
  );
});
