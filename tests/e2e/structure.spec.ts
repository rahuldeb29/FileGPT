import { expect, test } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { readFile } from "node:fs/promises";
import { hash } from "../../src/worker/rust-structure.json";
import { hash as pdfHash } from "../../src/worker/rust-pdf.json";
import { receipt, renderPdf } from "../pdfStructureCases";

const path = "/rust/structure-" + hash + ".wasm";

test("downloaded lossless receipt keeps searchable text and all rendered pixels", async ({
  page,
}) => {
  const { bytes } = await receipt();
  const requests: string[] = [];
  page.on("response", (r) => {
    if (r.url().endsWith("/rust/pdf-" + pdfHash + ".wasm") && r.ok())
      requests.push(r.url());
  });
  await page.goto("/tools/compress-pdf");
  expect(requests).toHaveLength(0);
  await page
    .getByTestId("file-input")
    .setInputFiles({
      name: "receipt.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(bytes),
    });
  await page.getByTestId("doc-preset-lossless").check();
  await page.getByTestId("run").click();
  await expect(page.getByTestId("result")).toBeVisible();
  expect(requests.length).toBeGreaterThan(0);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("download").first().click(),
  ]);
  const output = new Uint8Array(await readFile(await file.path()));
  expect(output.length).toBeLessThan(bytes.length);
  const before = await renderPdf(bytes);
  const after = await renderPdf(output);
  expect(after).toHaveLength(1);
  expect(after[0].text).toContain("01845");
  expect(after[0].text).toBe(before[0].text);
  expect(after[0].data.equals(before[0].data)).toBe(true);
  console.log("Receipt original / download", bytes.length, output.length);
});

test("optimized PNG compares the real standard file and exports exact indexed pixels", async ({
  page,
}) => {
  const width = 160,
    height = 100;
  const raw = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const code = (((i % width) >> 3) + ((i / width) >> 2)) % 15;
    raw.writeUInt32BE((((code * 1304217 + 3900304) << 8) | 255) >>> 0, i * 4);
  }
  const buffer = await sharp(raw, { raw: { width, height, channels: 4 } })
    .webp({ lossless: true })
    .toBuffer();
  const sizes: number[] = [];
  let loads = 0;
  page.on("request", (r) => {
    if (r.url().endsWith(path)) loads++;
  });
  for (const mode of ["baseline", "rust", "unavailable"]) {
    await page.goto("/");
    await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
    await page.evaluate((mode) => {
      sessionStorage.setItem(
        "filegpt.imageTrial",
        mode === "baseline" ? mode : "rust",
      );
      localStorage.setItem("forge.mode", "Instant");
    }, mode);
    if (mode === "unavailable")
      await page.route("**" + path, (route) => route.abort());
    await page
      .getByTestId("file-input")
      .setInputFiles({ name: "weave.webp", mimeType: "image/webp", buffer });
    await expect(page.getByTestId("file-dims")).toHaveText("160×100");
    expect(loads).toBe(mode === "unavailable" ? 1 : 0);
    const response =
      mode === "rust"
        ? page.waitForResponse((r) => r.url().endsWith(path))
        : undefined;
    const input = page.getByTestId("command");
    await input.fill("Convert this image to PNG");
    await input.press("Enter");
    const job = page.getByTestId("job");
    await expect(job).toHaveAttribute("data-phase", "completed");
    if (response)
      expect((await response).headers()["cache-control"]).toContain(
        "immutable",
      );
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      job.getByTestId("assistant-download").click(),
    ]);
    const png = await readFile(await download.path());
    expect((await sharp(png).ensureAlpha().raw().toBuffer()).equals(raw)).toBe(
      true,
    );
    if (mode === "rust") expect(png[25]).toBe(3);
    sizes.push(png.length);
  }
  expect(loads).toBe(2);
  expect(sizes[1]).toBeLessThan(sizes[0]);
  expect(sizes[2]).toBe(sizes[0]);
  console.log("PNG baseline / trial / unavailable", sizes);
});

for (const width of [1280, 390])
  test(
    "PDF preview releases obsolete thumbnails and repaints on return at " +
      width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 840 });
      const doc = await PDFDocument.create();
      for (let n = 1; n <= 60; n++)
        doc
          .addPage([520, 660])
          .drawText("Page " + n, { x: 60, y: 400, size: 40 });
      const bytes = Buffer.from(await doc.save());
      const photo = await sharp({
        create: {
          width: 2400,
          height: 1600,
          channels: 3,
          background: "#e96235",
        },
      })
        .png()
        .toBuffer();
      await page.goto("/");
      await page.waitForSelector("html[data-drop-ready]", {
        state: "attached",
      });
      await page.getByTestId("file-input").setInputFiles([
        { name: "long.pdf", mimeType: "application/pdf", buffer: bytes },
        { name: "image.png", mimeType: "image/png", buffer: photo },
      ]);
      const image = page.locator(".forge-composer [data-source] img").first();
      await expect(image).toBeAttached();
      const side = await image.evaluate(async (el: HTMLImageElement) => {
        await el.decode();
        return Math.max(el.naturalWidth, el.naturalHeight);
      });
      expect(side).toBeGreaterThan(0);
      expect(side).toBeLessThanOrEqual(160);
      const rail = page.locator(".page-rail").first();
      const main = page.locator(".rendered-page").first();
      const first = rail.locator('[data-thumb="0"] canvas');
      await expect(first).toBeVisible();
      await expect(main).toHaveAttribute("data-rendered", "1");
      const before = await first.evaluate((el: HTMLCanvasElement) =>
        el.toDataURL(),
      );
      for (const n of [15, 31, 43, 59, 0]) {
        const slot = rail.locator('[data-thumb="' + n + '"]');
        await slot.scrollIntoViewIfNeeded();
        await expect(slot.locator("canvas")).toBeVisible();
        await slot.click();
        await expect(main).toHaveAttribute("data-rendered", String(n + 1));
        if (n > 0) await expect(first).toHaveCount(0);
        expect(await rail.locator("canvas").count()).toBeLessThan(24);
      }
      expect(
        await first.evaluate((el: HTMLCanvasElement) => el.toDataURL()),
      ).toBe(before);
      await page.screenshot({
        path: "test-results/qa/structure-preview-" + width + ".png",
      });
    },
  );
