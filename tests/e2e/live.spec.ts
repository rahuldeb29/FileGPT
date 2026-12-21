import { test, expect, type Page } from "@playwright/test";
import {
  PDFDocument,
  PDFArray,
  PDFName,
  PDFDict,
  PDFRawStream,
  StandardFonts,
  decodePDFRawStream,
  rgb,
} from "pdf-lib";
import sharp from "sharp";
import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";

async function fixtures(large = false) {
  const doc = await PDFDocument.create();
  const title = await doc.embedFont(StandardFonts.TimesRomanBold);
  const body = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 12; n++) {
    const p = doc.addPage([520, 660]);
    p.drawText("Project Report", {
      x: 42,
      y: 602,
      font: title,
      size: 30,
      color: rgb(0.07, 0.09, 0.17),
    });
    p.drawText(n + ".   Regional overview", {
      x: 42,
      y: 562,
      font: title,
      size: 17,
    });
    p.drawText(
      "The field team documented the shoreline and monitored changes in seasonal flow.",
      { x: 42, y: 530, font: body, size: 11 },
    );
    p.drawText(
      "This section summarizes the latest observations from the survey.",
      { x: 42, y: 512, font: body, size: 11 },
    );
    p.drawLine({
      start: { x: 42, y: 486 },
      end: { x: 478, y: 486 },
      thickness: 0.6,
      color: rgb(0.6, 0.6, 0.6),
    });
    p.drawText(
      "Survey notes     /     Field studies                                              December     ·     " +
        n,
      { x: 42, y: 40, font: body, size: 10 },
    );
    if (large)
      for (let j = 0; j < 34; j++)
        p.drawText(randomBytes(96).toString("hex"), {
          x: 42,
          y: 50 + j * 4,
          size: 3.6,
          font: body,
        });
  }
  const photos = await Promise.all(
    ["#227fa9", "#b13a4d"].map(async (color, i) =>
      sharp({
        create: { width: 560, height: 315, channels: 3, background: color },
      })
        .composite([
          {
            input: Buffer.from(
              '<svg width="560" height="315"><circle cx="390" cy="80" r="46" fill="#f7edae"/><path d="M0 230 L185 60 375 230 485 125 560 198 V315 H0Z" fill="' +
                (i ? "#47294b" : "#16435e") +
                '"/><path d="M0 295 Q275 110 560 270 V315 H0Z" fill="' +
                (i ? "#221c37" : "#122232") +
                '"/></svg>',
            ),
          },
        ])
        .png()
        .toBuffer(),
    ),
  );
  return [Buffer.from(await doc.save()), ...photos].map((bytes, n) => ({
    name: ["Report.pdf", "Lake.png", "Hills.png"][n],
    data: bytes.toString("base64"),
  }));
}
async function ingest(page: Page, large = false) {
  await page.goto("/");
  await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
  await page.evaluate(
    (items) => {
      const dt = new DataTransfer();
      for (const f of items)
        dt.items.add(
          new File(
            [Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))],
            f.name,
          ),
        );
      for (const type of ["dragenter", "dragover", "drop"])
        document.body.dispatchEvent(
          new DragEvent(type, {
            bubbles: true,
            cancelable: true,
            dataTransfer: dt,
          }),
        );
    },
    await fixtures(large),
  );
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("global-drop-overlay")).toHaveCount(0);
  await expect(page.locator("[data-source] img")).toHaveCount(2);
  await expect(page.locator("[data-source] canvas")).toHaveCount(1);
  await expect(page.getByTestId("tool-pdf-compose")).toBeVisible();
  await expect(page.locator(".rendered-page canvas")).toBeVisible();
  await expect(page.getByTestId("command")).toBeVisible();
}
async function send(page: Page, s: string) {
  const field = page.getByTestId("command");
  await field.fill(s);
  await field.press("Enter");
  await expect(field).toHaveValue("");
}
const instruction =
  "Add the first image on the 2nd page of the PDF and the other image on the 7th page, then compress the PDF under 30 KB.";
async function output(page: Page, where = [2, 7]) {
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("live-download").click(),
  ]);
  const data = await readFile(await d.path());
  expect(
    Number(await page.getByTestId("actual-size").getAttribute("data-bytes")),
  ).toBe(data.length);
  const doc = await PDFDocument.load(data);
  expect(doc.getPageCount()).toBe(12);
  const streams = doc.getPages().map((p) => {
    const list = p.node.Contents();
    const objects = !(list instanceof PDFArray)
      ? [list as PDFRawStream]
      : list.asArray().map((o) => doc.context.lookup(o) as PDFRawStream);
    return objects
      .map((o) =>
        Buffer.from(decodePDFRawStream(o).decode()).toString("latin1"),
      )
      .join("\n");
  });
  for (const s of streams) expect(s).toMatch(/\bTj\b/);
  expect(
    streams.flatMap((s, i) => s.match(/\bDo\b/g)?.map(() => i + 1) ?? []),
  ).toEqual(where);
  for (const [index, page] of where.entries()) {
    const resources = doc.getPage(page - 1).node.Resources()!;
    const xobjects = resources.lookup(PDFName.of("XObject"), PDFDict);
    const ref = streams[page - 1].match(/\/([^\s]+)\s+Do\b/)![1];
    const img = doc.context.lookup(
      xobjects.get(PDFName.of(ref)),
    ) as PDFRawStream;
    expect(img.dict.get(PDFName.of("Subtype"))?.toString()).toBe("/Image");
    const pixel = await sharp(img.contents)
      .extract({ left: 3, top: 3, width: 1, height: 1 })
      .raw()
      .toBuffer();
    expect(
      index === 0 ? pixel[2] - pixel[0] : pixel[0] - pixel[2],
    ).toBeGreaterThan(50);
  }
  console.log("PDF export", data.length, "bytes", where.join(","));
  return { data, streams };
}

test.setTimeout(180000);
test("Mixed placement, playback, follow-ups and byte-exact undo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  page.on("pageerror", (e) => console.log(e.message));
  await ingest(page);
  const rail = page.locator(".page-rail");
  await expect(rail.locator("canvas").first()).toBeVisible();
  const thumb = async () =>
    page
      .locator('[data-thumb="1"] canvas')
      .evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  const before = await thumb();
  await page.screenshot({ path: "test-results/qa/live-import.png" });
  const command = page.getByTestId("command");
  await command.fill(instruction);
  await command.press("Enter");
  const pointer = page.locator("[data-pointer]");
  await expect(pointer).toBeVisible();
  const pos = await pointer.getAttribute("style");
  await expect.poll(() => pointer.getAttribute("style")).not.toEqual(pos);
  await expect(pointer.locator("img")).toBeVisible();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.screenshot({ path: "test-results/qa/live-placement.png" });
  await expect(page.getByTestId("live-download")).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByLabel("Playback speed").selectOption("Fast");
  await expect(page.getByRole("button", { name: "Replay" })).toBeEnabled();

  await expect.poll(async () => (await thumb()) !== before).toBe(true);
  const first = await output(page);
  expect(first.data.length).toBeLessThan(30 * 1024);
  await page.screenshot({ path: "test-results/qa/live-result.png" });
  await page.getByRole("button", { name: "Replay" }).click();
  await page.getByLabel("Zoom in", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  await page.setViewportSize({ width: 1240, height: 900 });
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(pointer.locator("img")).toBeVisible();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(pointer).toBeHidden();
  expect((await output(page)).data.equals(first.data)).toBe(true);
  await page.getByLabel("Playback speed").selectOption("Instant");
  await send(page, "Move the second image to page 8 instead.");
  const moved = await output(page, [2, 8]);
  await send(page, "Make the first image smaller.");
  const small = await output(page, [2, 8]);
  expect(moved.streams[1]).not.toBe(small.streams[1]);
  await send(page, "Undo that.");
  expect((await output(page, [2, 8])).data.equals(moved.data)).toBe(true);
});
test("Above-target result, retry, cancellation and reduced motion on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await ingest(page, true);
  await expect(page.getByLabel("Playback speed")).toHaveValue("Instant");
  await page.getByTestId("command").fill(instruction);
  await page.getByTestId("command-run").click();
  await page.getByLabel("Stop processing").click();
  await expect(page.getByText(/Cancelled\. The previous/)).toBeVisible();
  await send(page, instruction);
  await expect(page.getByText(/Above target/)).toBeVisible();
  await expect(page.locator("[data-pointer]")).toBeHidden();
  const first = await output(page);
  expect(first.data.length).toBeGreaterThan(30 * 1024);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: "test-results/qa/live-mobile.png" });
  await page.getByLabel("Revised KB").fill("100");
  await page.getByRole("button", { name: "Retry compression" }).click();
  await expect(page.getByLabel("Stop processing")).toHaveCount(0);
  await expect(page.getByText(/Above target/)).toHaveCount(0);
  await output(page);
});

test("Manual review, image handles, rotation and a new page", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await ingest(page);
  await page.getByTestId("command").fill("Add @Lake.png to page 2 top left");
  await page.getByTestId("command").press("Enter");
  await expect(page.getByText("Confirm placement")).toBeVisible();
  const outline = page.getByLabel("Select or drag image");
  const start = await outline.boundingBox();
  expect(start).toBeTruthy();
  await page.mouse.move(start!.x + 20, start!.y + 10);
  await page.mouse.down();
  await page.mouse.move(start!.x + 22, start!.y + 260, { steps: 12 });
  await page.mouse.up();
  await page.getByText("Confirm placement").click();
  await expect(page.getByTestId("command")).toHaveValue("");
  await output(page, [2]);
  await page.getByRole("button", { name: "Rotate", exact: true }).click();
  await Promise.race([
    page.getByText("Confirm placement").waitFor({ state: "visible" }),
    page.getByLabel("Stop processing").waitFor({ state: "hidden" }),
  ]);
  if (await page.getByText("Confirm placement").isVisible())
    await page.getByText("Confirm placement").click();
  await expect(page.getByLabel("Stop processing")).toHaveCount(0);
  await output(page, [2]);
  await page.getByRole("button", { name: "Delete image", exact: true }).click();
  await expect(page.getByLabel("Stop processing")).toHaveCount(0);
  await output(page, []);
  await send(page, "Insert @Hills.png as page 2");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("live-download").click(),
  ]);
  const doc = await PDFDocument.load(await readFile(await download.path()));
  expect(doc.getPageCount()).toBe(13);
  expect(doc.getPage(1).node.Resources()?.toString()).toContain("Image");
});

test("Assistant uses the same editable workspace and actual comparison", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/assistant");
  const files = await fixtures();
  await page.getByTestId("file-input").setInputFiles(
    files.map(({ data, name }, i) => ({
      name,
      mimeType: i ? "image/png" : "application/pdf",
      buffer: Buffer.from(data, "base64"),
    })),
  );
  await expect(page.locator(".rendered-page canvas")).toBeVisible();
  await send(page, "Add @Hills.png to page 2 and @Lake.png to page 7");
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("live-download").click(),
  ]);
  const doc = await PDFDocument.load(await readFile(await d.path()));
  expect(doc.getPageCount()).toBe(12);
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByTestId("pdf-comparison")).toBeVisible();
  await expect(page.getByTestId("preview-after")).toBeVisible();
  await page.getByRole("button", { name: "Show edited" }).click();
  await send(page, "Move the second image to page 8 instead.");
  await expect(page.getByLabel("Page 8", { exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
});
test("Assistant combines decks and embeds the original logo", async ({
  page,
}) => {
  const { unzipSync, strFromU8 } = await import("fflate");
  const { posix } = await import("node:path");
  const dir = "tests/fixtures/docs/";
  await page.goto("/");
  await page
    .getByTestId("file-input")
    .setInputFiles(
      ["deck-a.pptx", "deck-b.pptx", "photo.jpg"].map((f) => dir + f),
    );
  await expect(page.getByTestId("tool-pptx-image")).toBeVisible();
  await send(page, "merg both ppts and add the logo on slide 3.");
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("assistant-download").click(),
  ]);
  const file = unzipSync(new Uint8Array(await readFile(await d.path())));
  const xml = (p: string) => strFromU8(file[p]);
  const links = (part: string) =>
    new Map(
      [...xml(part).matchAll(/<Relationship\b[^>]+>/g)].map(([s]) => [
        s.match(/\bId="([^"]+)"/)![1],
        s.match(/\bTarget="([^"]+)"/)![1],
      ]),
    );
  const targets = links("ppt/_rels/presentation.xml.rels");
  const slides = [
    ...xml("ppt/presentation.xml").matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"/g),
  ].map((m) => posix.join("ppt", targets.get(m[1])!));
  expect(slides.length).toBeGreaterThan(4);
  expect(slides.filter((s) => xml(s).includes("FileForge picture"))).toEqual([
    slides[2],
  ]);
  const rels = links("ppt/slides/_rels/" + posix.basename(slides[2]) + ".rels");
  const id = xml(slides[2]).match(
    /name="FileForge picture"[\s\S]*?r:embed="([^"]+)"/,
  )![1];
  const path = posix.join("ppt/slides", rels.get(id)!);
  expect(
    Buffer.from(file[path]).equals(await readFile(dir + "photo.jpg")),
  ).toBe(true);
});
test("Assistant extracts two pages into an editable Word file", async ({
  page,
}) => {
  const { unzipSync, strFromU8 } = await import("fflate");
  await page.goto("/");
  await page
    .getByTestId("file-input")
    .setInputFiles("tests/fixtures/docs/text-5p.pdf");
  await expect(page.getByTestId("tool-pdf-to-word")).toBeVisible();
  await send(page, "extract pages 2-3 and convert them to editable word");
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("assistant-download").click(),
  ]);
  const xml = strFromU8(
    unzipSync(new Uint8Array(await readFile(await d.path())))[
      "word/document.xml"
    ],
  );
  expect(xml).toContain("<w:t");
  expect(xml).toMatch(/page 2/i);
  expect(xml).toMatch(/page 3/i);
  expect(xml).not.toMatch(/page [145]/i);
});

test("Excluded logo stays untouched during scoped image conversion and undo", async ({
  page,
}) => {
  await page.goto("/");
  const files = (await fixtures()).slice(1);
  await page.getByTestId("file-input").setInputFiles(
    files.map(({ name, data }, i) => ({
      name: i ? name : "logo.png",
      mimeType: "image/png",
      buffer: Buffer.from(data, "base64"),
    })),
  );
  await expect(page.getByTestId("doc-file-kind")).toHaveText([/PNG/, /PNG/]);
  await send(
    page,
    "Convert all pngs to webp except the logo and compress below 50kb.",
  );
  await expect(page.getByTestId("doc-file-kind")).toHaveText([/PNG/, /WebP/]);
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("assistant-download").click(),
  ]);
  const content = await readFile(await d.path());
  expect(content.length).toBeLessThan(50 * 1024);
  expect((await sharp(content).metadata()).format).toBe("webp");
  await send(page, "undo tht");
  await expect(page.getByTestId("doc-file-kind")).toHaveText([/PNG/, /PNG/]);
});
test("Office conversion feeds a mixed PDF merge and compression", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByTestId("file-input")
    .setInputFiles(
      ["report-a.docx", "text-3p.pdf", "sales.xlsx"].map(
        (f) => "tests/fixtures/docs/" + f,
      ),
    );
  await expect(page.getByTestId("combine-pdf")).toBeVisible();
  await send(
    page,
    "Convert all files to PDF and merge these PDFs then compress below 500kb",
  );
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("assistant-download").click(),
  ]);
  const content = await readFile(await d.path());
  expect(content.length).toBeLessThan(500 * 1024);
  const out = await PDFDocument.load(content);
  expect(out.getPageCount()).toBeGreaterThanOrEqual(5);
});

test("Fit Page follows a growing draft on a short laptop", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  await page.locator("html[data-drop-ready]").waitFor({ state: "attached" });
  await page
    .getByTestId("file-input")
    .setInputFiles([
      "tests/fixtures/docs/text-5p.pdf",
      "tests/fixtures/docs/photo.jpg",
    ]);
  await expect(page.locator(".rendered-page canvas")).toBeVisible();
  const command = page.getByTestId("command");
  const initial = (await command.boundingBox())!.height;
  await command.fill(
    "first\nsecond\nthird\nfourth\nfifth\nsixth\nseventh\neighth",
  );
  await expect
    .poll(async () => (await command.boundingBox())!.height)
    .toBeGreaterThan(initial);
  await expect
    .poll(() =>
      page.locator(".sheet").evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= innerHeight && rect.height > 100;
      }),
    )
    .toBe(true);
});

test("Workspace toolbar and drop surface at desktop and narrow widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/");
  await expect(page.getByTestId("dropzone")).toBeVisible();
  await page.screenshot({ path: "test-results/qa/live-home.png" });
  await page.getByTestId("theme-toggle").first().click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.screenshot({ path: "test-results/qa/live-dark.png" });
  await page.getByTestId("theme-toggle").first().click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/qa/home-390.png" });
  for (const width of [320, 360, 768, 1024]) {
    await page.setViewportSize({ width, height: 750 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
});
test("A failed later step leaves the merged PDF available", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByTestId("file-input")
    .setInputFiles(
      ["text-3p.pdf", "text-5p.pdf"].map((f) => "tests/fixtures/docs/" + f),
    );
  await expect(page.getByTestId("tool-pdf-merge")).toBeVisible();
  await page
    .getByTestId("command")
    .fill("Merge these PDFs and compress the result below 1 KB.");
  await page.getByTestId("command-run").click();
  await expect(page.getByText("Limit not reached")).toBeVisible();
  // A missed limit is never ticked off as done.
  await expect(page.locator('[data-testid="job"] li').last()).toHaveAttribute(
    "data-done",
    "false",
  );
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /Download .*\.pdf/ }).click(),
  ]);
  expect(
    (await PDFDocument.load(await readFile(await d.path()))).getPageCount(),
  ).toBe(8);
  await expect(page.getByTestId("doc-file-kind")).toHaveCount(2);
});

test("Composer, fitted mixed-size pages and exported final positions", async ({
  page,
}, info) => {
  await page.goto("/");
  const pdf = await PDFDocument.create();
  for (let n = 1; n <= 12; n++) {
    const p = pdf.addPage(n % 2 ? [520, 660] : [420, 600]);
    p.drawText("Original page " + n, { x: 30, y: 300 });
    if (n === 2) p.setRotation((await import("pdf-lib")).degrees(90));
  }
  const original = Buffer.from(await pdf.save());
  const png = await sharp({
    create: {
      width: 80,
      height: 40,
      channels: 4,
      background: { r: 45, g: 90, b: 180, alpha: 0.5 },
    },
  })
    .png()
    .toBuffer();
  const image = { name: "First.png", mimeType: "image/png", buffer: png };
  await page
    .getByTestId("file-input")
    .setInputFiles([
      { name: "Original.pdf", mimeType: "application/pdf", buffer: original },
      image,
    ]);
  const composer = page.locator(".forge-composer");
  await expect(composer.locator("[data-source] canvas")).toBeVisible();
  await expect(composer.locator("[data-source] img")).toBeVisible();
  await composer.getByLabel("Preview First.png").click();
  await page.getByRole("dialog").getByLabel("Close", { exact: true }).click();
  await page
    .getByTestId("add-input")
    .setInputFiles({ ...image, name: "Second.png" });
  await expect(composer.locator("[data-source] img")).toHaveCount(2);
  await composer.getByLabel("Preview Second.png").hover();
  await composer.getByLabel("Remove Second.png").click();
  await expect(composer.locator("[data-source] img")).toHaveCount(1);
  await expect(page).toHaveURL(/\/$/);
  const field = page.getByTestId("command");
  await expect(composer.getByRole("checkbox")).toHaveCount(0);
  const box = await composer.boundingBox();
  const input = await field.boundingBox();
  expect(input!.width).toBeGreaterThan(box!.width * 0.9);
  expect(input!.y).toBeGreaterThan(
    (await composer.getByTestId("doc-files").boundingBox())!.y + 50,
  );
  await field.fill("Add the image on page 2");
  await field.press("Enter");
  await expect(
    page.getByRole("button", { name: "Place onto the existing page" }),
  ).toBeFocused();
  await expect(page.getByTestId("live-download")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Insert as a new page", exact: true })
    .click();
  await expect(field).toHaveValue("Add the image as page 2");
  // Three lines fit inside the enlarged composer. Fill past its initial height.
  expect(input!.height).toBe(116);
  await field.press("Control+End");
  await field.press("Shift+Enter");
  await field.press("Shift+Enter");
  await expect(field).toHaveValue("Add the image as page 2\n\n");
  for (let i = 0; i < 3; i++) await field.press("Shift+Enter");
  await expect
    .poll(async () => (await field.boundingBox())!.height)
    .toBeGreaterThan(input!.height);
  const download = async () => {
    const pending = page.waitForEvent("download");
    await page.getByTestId("live-download").click();
    return PDFDocument.load(await readFile(await (await pending).path()));
  };
  function content(doc: PDFDocument, n: number) {
    const list = doc.getPage(n).node.Contents();
    return (list instanceof PDFArray ? list.asArray() : [list])
      .map((obj) =>
        Buffer.from(
          decodePDFRawStream(doc.context.lookup(obj) as PDFRawStream).decode(),
        ).toString(),
      )
      .join("");
  }
  const inputPdf = await PDFDocument.load(original);
  const expected = Array.from({ length: 12 }, (_, i) => content(inputPdf, i));
  await page.getByLabel("Playback speed").selectOption("Live");
  const source = await composer
    .locator("[data-source] img")
    .locator("..")
    .getAttribute("data-source");
  const originalOrder = await page
    .locator("[data-thumb]")
    .evaluateAll((items) => items.map((t) => t.getAttribute("data-page-id")));
  await page.getByTestId("command").fill("Insert the image as page 2");
  await page.getByTestId("command").press("Enter");
  await expect(page.locator("[data-insert-before]")).toHaveAttribute(
    "data-thumb",
    "1",
  );
  await expect(page.locator("[data-pointer] img")).toHaveAttribute(
    "data-source-id",
    source!,
  );
  await expect(page.getByTestId("live-download")).toHaveCount(0);
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const gap = document
            .querySelector("[data-gap]")
            ?.getBoundingClientRect();
          const pointer = document
            .querySelector("[data-pointer]")
            ?.getBoundingClientRect();
          const shifted = document
            .querySelector('[data-slot="1"]')
            ?.getBoundingClientRect();
          return !!(
            gap &&
            pointer &&
            shifted &&
            shifted.top >= gap.bottom &&
            pointer.x >= gap.left &&
            pointer.x <= gap.right &&
            pointer.y >= gap.top &&
            pointer.y <= gap.bottom
          );
        }),
      { intervals: [30, 50] },
    )
    .toBe(true);
  await expect(
    page.getByRole("button", { name: "Replay", exact: true }),
  ).toBeEnabled();
  await expect(page.locator("[aria-current=page][data-thumb]")).toHaveAttribute(
    "data-thumb",
    "1",
  );
  await expect(page.locator('[data-slot="1"] canvas')).toBeVisible();
  await expect(page.locator(".rendered-page")).toHaveAttribute(
    "data-rendered",
    "2",
  );
  await page.screenshot({ path: "test-results/qa/inserted-page.png" });
  const exported = await download();
  expect(exported.getPageCount()).toBe(13);
  const objects = exported
    .getPage(1)
    .node.Resources()!
    .lookup(PDFName.of("XObject"), PDFDict);
  const picture = exported.context.lookup(objects.values()[0]) as PDFRawStream;
  expect(picture.dict.has(PDFName.of("SMask"))).toBe(true);
  expect(exported.getPage(1).getSize()).toEqual({ width: 600, height: 420 });
  expect(content(exported, 1)).toMatch(/\bDo\b/);
  expect(
    Array.from({ length: 13 }, (_, i) => content(exported, i)).filter(
      (_, i) => i !== 1,
    ),
  ).toEqual(expected);
  await page.getByLabel("Playback speed").selectOption("Instant");
  await page.getByRole("button", { name: "Replay", exact: true }).click();
  await expect(page.locator("[data-thumb]")).toHaveCount(13);
  await send(page, "undo");
  await expect(page.locator("[data-thumb]")).toHaveCount(12);
  expect(
    await page
      .locator("[data-thumb]")
      .evaluateAll((items) => items.map((t) => t.getAttribute("data-page-id"))),
  ).toEqual(originalOrder);
  await send(page, "redo");
  await expect(page.locator("[data-thumb]")).toHaveCount(13);
  await send(page, "undo");
  for (const pos of [1, 13, 6]) {
    await send(page, "insret the imge as page " + pos);
    const d = await download();
    expect(d.getPageCount()).toBe(13);
    expect(content(d, pos - 1)).toMatch(/\bDo\b/);
    expect(
      Array.from({ length: 13 }, (_, i) => content(d, i)).filter(
        (_, i) => i !== pos - 1,
      ),
    ).toEqual(expected);
    await send(page, "undo");
  }
  await page
    .getByTestId("add-input")
    .setInputFiles({ ...image, name: "Second.png" });
  await expect(composer.locator("[data-source] img")).toHaveCount(2);
  await page.getByLabel("Playback speed").selectOption("Instant");
  await send(
    page,
    "Insert image1 as page 2, image2 as page 7, and compress the final PDF below 30 KB.",
  );
  const multi = await download();
  expect(multi.getPageCount()).toBe(14);
  const finalBytes = Number(
    await page.getByTestId("actual-size").getAttribute("data-bytes"),
  );
  console.log("14-page PDF bytes", finalBytes);
  expect(finalBytes).toBeLessThan(30 * 1024);
  for (const position of [2, 7])
    expect(content(multi, position - 1)).toMatch(/\bDo\b/);
  expect(
    Array.from({ length: 14 }, (_, i) => content(multi, i)).filter(
      (_, i) => i !== 1 && i !== 6,
    ),
  ).toEqual(expected);
  for (const [width, height] of [
    [1366, 768],
    [1920, 1080],
    [820, 1180],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    for (const n of [0, 1, 2]) {
      await page.locator('[data-thumb="' + n + '"]').click();
      await expect(page.locator(".rendered-page")).toHaveAttribute(
        "data-rendered",
        String(n + 1),
      );
      await expect
        .poll(() =>
          page.locator(".sheet-scroll").evaluate((el) => {
            const outer = el.getBoundingClientRect(),
              inner = el.querySelector(".sheet")!.getBoundingClientRect();
            return (
              document.documentElement.scrollWidth <= window.innerWidth &&
              inner.bottom <= window.innerHeight + 1 &&
              inner.top >= 0 &&
              inner.left >= outer.left - 1 &&
              inner.right <= outer.right + 1 &&
              inner.top >= outer.top - 1 &&
              inner.bottom <= outer.bottom + 1
            );
          }),
        )
        .toBe(true);
    }
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    for (const dark of [false, true]) {
      await page.evaluate(
        (v) => document.documentElement.classList.toggle("dark", v),
        dark,
      );
      await page.screenshot({
        path: info.outputPath(width + "-" + (dark ? "dark" : "light") + ".png"),
      });
    }
  }
  await page.screenshot({ path: "test-results/qa/fit-mobile-dark.png" });
  await page.getByLabel("Page fit").selectOption("Actual Size");
  await expect(page.getByLabel("Reset zoom")).toHaveText("100%");
  await page.getByLabel("Next page", { exact: true }).click();
  await expect(page.locator(".rendered-page")).toHaveAttribute(
    "data-rendered",
    "4",
  );
  await page.getByLabel("Previous page", { exact: true }).click();
  await expect(page.locator(".rendered-page")).toHaveAttribute(
    "data-rendered",
    "3",
  );
  await page.getByLabel("Page fit").selectOption("Fit Width");
  await page.getByLabel("Zoom in", { exact: true }).click();
  await expect(page.getByLabel("Page fit")).toHaveValue("Custom Zoom");
  await page.locator('[data-thumb="0"]').click();
  await expect(page.getByLabel("Page fit")).toHaveValue("Fit Page");
  await page.getByLabel("Toggle thumbnails").click();
  await expect(page.locator(".page-rail")).toBeHidden();
  await page.getByLabel("Toggle workflow").click();
  await expect(page.locator(".workflow")).toBeHidden();
  await page.getByLabel("Fullscreen", { exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
});

test("Drop and paste into the composer, cancel a drag and export an image-sized page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
  const items = await fixtures();
  const field = page.getByTestId("command");
  await field.fill("Put @Lake.png before page 2");
  await field.evaluate(
    (target, items) => {
      for (const [i, item] of items.entries()) {
        const data = new DataTransfer();
        data.items.add(
          new File(
            [Uint8Array.from(atob(item.data), (c) => c.charCodeAt(0))],
            item.name,
          ),
        );
        target.dispatchEvent(
          i === 0
            ? new DragEvent("drop", {
                bubbles: true,
                cancelable: true,
                dataTransfer: data,
              })
            : new ClipboardEvent("paste", {
                bubbles: true,
                cancelable: true,
                clipboardData: data,
              }),
        );
      }
    },
    items.slice(0, 2),
  );
  await expect(page.locator(".forge-composer [data-source] img")).toBeVisible();
  await expect(
    page.locator(".forge-composer [data-source] canvas"),
  ).toBeVisible();
  await expect(field).toHaveValue("Put @Lake.png before page 2");
  await expect(page).toHaveURL(/\/$/);
  await field.press("Enter");
  await expect(page.locator("[data-gap]")).toBeVisible();
  await expect(page.locator("[data-pointer] img")).toBeVisible();
  await page.screenshot({ path: "test-results/qa/insertion-mobile.png" });
  await page.getByLabel("Stop processing").click();
  await expect(page.getByText(/previous version is unchanged/)).toBeVisible();
  await expect(page.locator("[data-thumb]")).toHaveCount(12);
  await expect(page.getByTestId("live-download")).toHaveCount(0);
  await page.getByLabel("Playback speed").selectOption("Instant");
  await page.getByLabel("New page settings").click();
  await page.getByLabel("Page size", { exact: true }).selectOption("image");
  await page.getByLabel("Margin (pt)").fill("12");
  await page.getByLabel("Margin (pt)").press("Escape");
  await send(page, "Add @Lake.png after page 2");
  await expect(page.locator('[data-thumb="2"]')).toHaveAttribute(
    "aria-current",
    "page",
  );
  const pending = page.waitForEvent("download");
  await page.getByTestId("live-download").click();
  const doc = await PDFDocument.load(
    await readFile(await (await pending).path()),
  );
  expect(doc.getPageCount()).toBe(13);
  expect(doc.getPage(2).getSize()).toEqual({ width: 444, height: 260.25 });
});
