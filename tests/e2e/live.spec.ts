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
  await page.screenshot({ path: "qa/live-import.png" });
  const command = page.getByTestId("command");
  await command.fill(instruction);
  await command.press("Enter");
  const pointer = page.locator("[data-pointer]");
  await expect(pointer).toBeVisible();
  const pos = await pointer.getAttribute("style");
  await expect.poll(() => pointer.getAttribute("style")).not.toEqual(pos);
  await expect(pointer.locator("img")).toBeVisible();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.screenshot({ path: "qa/live-placement.png" });
  await expect(page.getByTestId("live-download")).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByLabel("Playback speed").selectOption("Fast");
  await expect(page.getByRole("button", { name: "Replay" })).toBeEnabled();

  await expect.poll(async () => (await thumb()) !== before).toBe(true);
  const first = await output(page);
  expect(first.data.length).toBeLessThan(30 * 1024);
  await page.screenshot({ path: "qa/live-result.png" });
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
  await page.screenshot({ path: "qa/live-mobile.png" });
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

test("Workspace toolbar and drop surface at desktop and narrow widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/");
  await expect(page.getByTestId("dropzone")).toBeVisible();
  await page.screenshot({ path: "qa/live-home.png" });
  await page.getByTestId("theme-toggle").first().click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.screenshot({ path: "qa/live-dark.png" });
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
  await expect(page.getByText("Last available output")).toBeVisible();
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /Download .*\.pdf/ }).click(),
  ]);
  expect(
    (await PDFDocument.load(await readFile(await d.path()))).getPageCount(),
  ).toBe(8);
  await expect(page.getByTestId("doc-file-kind")).toHaveCount(2);
});
