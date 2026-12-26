import { expect, test, type Page } from "@playwright/test";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { formatBytes } from "../../src/core/limits";

const fixtures = "tests/fixtures/docs/";
const photoPdf = fixtures + "photos-2p.pdf";
const captureDir = process.env.FILEGPT_QA;

async function capture(page: Page, name: string) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width);
  if (captureDir) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({ path: join(captureDir, name + ".png") });
  }
}

async function downloadPdf(page: Page, button: string, pages: number) {
  const pending = page.waitForEvent("download");
  await page.getByTestId(button).click();
  const bytes = await readFile(await (await pending).path());
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(pages);
  return bytes.length;
}

test.use({ colorScheme: "light", reducedMotion: "reduce" });

// These document journeys only need static assets from the app's own origin.
const errors: string[] = [];
test.beforeEach(async ({ page, baseURL }) => {
  errors.length = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
    if (message.type() === "warning") console.warn(message.text());
  });
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!/^https?:$/.test(url.protocol)) return;
    if (url.origin !== new URL(baseURL!).origin || request.method() !== "GET")
      errors.push(
        `Unexpected request: ${request.method()} ${url.origin}${url.pathname}`,
      );
  });
  page.on("requestfailed", (request) => {
    const reason = request.failure()?.errorText;
    // Navigating away can abort pending Next.js prefetches.
    if (reason !== "net::ERR_ABORTED")
      errors.push(`${reason}: ${request.url()}`);
  });
});

test.afterEach(() => {
  expect(errors).toEqual([]);
});

test("responsive workspace, keyboard search and saved appearance", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("html[data-drop-ready]").waitFor({ state: "attached" });
  const composer = page.getByTestId("command");
  for (const [width, height] of [
    [390, 844],
    [768, 1024],
    [1024, 800],
    [1920, 1080],
    [1440, 960],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.getByTestId("dropzone")).toBeInViewport();
    await expect(composer).toBeInViewport();
    if (width >= 1024) {
      const size = (await composer.boundingBox())!.height;
      expect(size).toBeGreaterThanOrEqual(90);
      expect(size).toBeLessThanOrEqual(120);
    }
    await capture(page, "home-" + width);
  }
  await composer.focus();
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog").getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("Merge PDF");
  await expect(
    page.getByRole("dialog").getByRole("link", { name: /Merge PDF/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(composer).toBeFocused();
  await page
    .locator("#tools")
    .evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
  await expect(page.getByTestId("common-merge-pdf")).toBeInViewport();
  await capture(page, "tools");
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.getByTestId("theme-toggle").first().click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await capture(page, "dark");
  await page.goto("/tools/compress-pdf");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByTestId("theme-toggle").first().click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
});

test("workflows and keyboard search keep the current attachments", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByTestId("file-input")
    .setInputFiles([fixtures + "text-3p.pdf", fixtures + "text-5p.pdf"]);
  await expect(page.getByTestId("tool-pdf-merge")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("link", { name: "Workflows", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Workflows" });
  await capture(page, "workflows");
  await dialog
    .getByRole("button", { name: /Merge and compress/ })
    .press("Enter");
  const draft = page.getByTestId("command");
  await expect(dialog).not.toBeVisible();
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue(/below 500 KB/);
  await expect(page.getByTestId("progress")).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await page.getByRole("dialog").getByRole("searchbox").fill("Merge PDF");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("org-item")).toHaveCount(8);
  await expect(page).toHaveURL(/\/$/);
});

test("a saved Assistant command is editable from the picker across visits", async ({
  page,
}) => {
  await page.goto("/assistant");
  await page.locator("html[data-drop-ready]").waitFor({ state: "attached" });
  const draft = page.getByTestId("command");
  const text = "Merge these PDFs and compress the result below 300 KB.";
  await draft.fill(text);
  await page
    .getByRole("button", { name: "Save workflow", exact: true })
    .click();
  for (const path of ["/assistant", "/"]) {
    if (path === "/") await page.goto(path);
    await draft.fill("");
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("link", { name: "Workflows" })
      .click();
    const dialog = page.getByRole("dialog", { name: "Workflows" });
    await expect(dialog.getByText("Saved on this device")).toBeVisible();
    await dialog.getByRole("button", { name: text, exact: true }).click();
    await expect(draft).toHaveValue(text);
    await expect(draft).toBeFocused();
    await expect(page.getByTestId("progress")).toHaveCount(0);
  }
});

test("fitted PDF follows viewport changes and manual zoom remains stable", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles(fixtures + "text-3p.pdf");
  await page.getByTestId("tool-pdf-edit").click();
  const editor = page.getByTestId("pdf-editor");
  const zoom = editor
    .getByRole("group", { name: "Zoom controls" })
    .locator("span");
  await expect(zoom).toHaveText("100%");
  await editor.getByRole("button", { name: "Next", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(zoom).not.toHaveText("100%");
  await expect(editor.getByRole("button", { name: "Fit page" })).toBeEnabled();
  await capture(page, "rotated-editor");
  await editor.getByRole("button", { name: "Zoom in" }).click();
  const manual = await zoom.innerText();
  await page.setViewportSize({ width: 1024, height: 800 });
  await expect(editor.getByRole("button", { name: "Fit page" })).toBeEnabled();
  await expect(zoom).toHaveText(manual);
});

for (const width of [390, 1440]) {
  test.describe("multifile workspace " + width, () => {
    test.use({
      viewport: { width, height: width === 390 ? 844 : 960 },
      hasTouch: width === 390,
    });
    test("recover from unsupported input and merge the chosen files by keyboard", async ({
      page,
    }) => {
      await page.goto("/");
      const pdf = async (name: string, pages: number) => ({
        name,
        mimeType: "application/pdf",
        buffer: await readFile(fixtures + "text-" + pages + "p.pdf"),
      });
      await page
        .getByTestId("file-input")
        .setInputFiles([
          await pdf("Report.pdf", 3),
          await pdf("Report.pdf", 5),
          await pdf("Research notes and supporting materials.pdf", 3),
        ]);
      const rows = page.getByTestId("doc-files").locator("li");
      await expect(rows).toHaveCount(3);
      await expect(rows.first().locator("canvas")).toBeVisible();
      await expect(rows.nth(1)).toContainText("5 pages");
      await capture(page, "files-" + width);
      await rows
        .first()
        .getByRole("button", { name: /Remove/ })
        .click();
      await expect(rows).toHaveCount(2);
      await expect(rows.first()).toContainText("5 pages");
      const command = page.getByTestId("command");
      const initial = (await command.boundingBox())!.height;
      await command.fill("Merge these PDFs,");
      await page.getByTestId("add-input").setInputFiles({
        name: "Unknown.bin",
        mimeType: "application/octet-stream",
        buffer: Buffer.from([0, 1, 2, 3, 250, 251, 252, 253]),
      });
      await expect(rows.last()).toContainText(
        /unsupported|recognis|not supported/i,
      );
      await rows.last().scrollIntoViewIfNeeded();
      await capture(page, "unsupported-" + width);
      await rows
        .last()
        .getByRole("button", { name: /Remove/ })
        .click();
      await expect(command).toHaveValue("Merge these PDFs,");
      await command.press("End");
      await command.press("Shift+Enter");
      await command.press("Shift+Enter");
      await command.pressSequentially("then compress the result");
      await command.press("Shift+Enter");
      await command.pressSequentially("below 200 KB.");
      await command.press("Shift+Enter");
      await command.press("Shift+Enter");
      await expect
        .poll(async () => (await command.boundingBox())!.height)
        .toBeGreaterThan(initial);
      await capture(page, "expanded-" + width);
      await command.press("Enter");
      expect(
        await downloadPdf(page, "assistant-download", 8),
      ).toBeLessThanOrEqual(200 * 1024);
      await expect(page).toHaveURL(/\/$/);
      await capture(page, "merged-" + width);
    });
  });
}

test.describe("PDF compression", () => {
  test.use({ viewport: { width: 1440, height: 1000 } });
  test.beforeEach(async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/tools/compress-pdf");
    await page.getByTestId("file-input").setInputFiles(photoPdf);
  });

  test("preset reports the validated file size and renders both versions", async ({
    page,
  }) => {
    await page.getByTestId("doc-preset-max").check();
    const size = page.getByTestId("doc-preset-size-max");
    await expect(size).toHaveAttribute("data-bytes", /^[1-9]\d*$/, {
      timeout: 60_000,
    });
    await capture(page, "compression");
    // Observe the transient progress state before dispatching the click. A
    // short job may finish before the driver gets a second turn.
    await Promise.all([
      page
        .getByTestId("progress")
        .getByRole("progressbar")
        .waitFor({ state: "visible" }),
      page.getByTestId("run").click(),
    ]);
    const summary = page.getByTestId("compression-summary");
    await expect(summary).toBeVisible({ timeout: 90_000 });
    const comparison = page.getByTestId("pdf-comparison");
    await expect(comparison.getByTestId("preview-after")).toBeVisible();
    await capture(page, "completed");
    await comparison.getByRole("button", { name: "Side by side" }).click();
    for (const id of ["preview-before", "preview-after"]) {
      await comparison
        .getByTestId(id)
        .evaluate((img: HTMLImageElement) => img.decode());
    }
    await capture(page, "comparison");
    const before = (await stat(photoPdf)).size;
    const after = await downloadPdf(page, "download", 2);
    expect(after).toBeLessThan(before);
    await expect(summary).toHaveAttribute(
      "data-original-bytes",
      String(before),
    );
    await expect(summary).toHaveAttribute("data-output-bytes", String(after));
    await expect(summary).toContainText(formatBytes(after));
  });

  test("one KB miss keeps a valid PDF and offers a retry without opting into rasterization", async ({
    page,
  }) => {
    await page.getByTestId("doc-preset-custom").check();
    const unit = page.getByTestId("target-unit");
    const target = page.getByLabel("Target size", { exact: true });
    await unit.selectOption("KB");
    await target.fill("1");
    await expect(page.getByTestId("min-achievable")).toBeVisible({
      timeout: 60_000,
    });
    await capture(page, "custom");
    await Promise.all([
      page
        .getByTestId("progress")
        .getByRole("progressbar")
        .waitFor({ state: "visible" })
        .then(() => capture(page, "active")),
      page.getByTestId("run").click(),
    ]);
    const miss = page.getByTestId("target-miss");
    await expect(miss).toContainText(/above target/i, { timeout: 90_000 });
    await expect(page.getByTestId("preview-after")).toBeVisible();
    await capture(page, "missed");
    const after = await downloadPdf(page, "download", 2);
    expect(after).toBeGreaterThan(1024);
    expect(after).toBeLessThan((await stat(photoPdf)).size);
    await expect(miss).toHaveAttribute("data-over-bytes", String(after - 1024));
    await page.getByTestId("retry-compression").click();
    await expect(unit).toHaveValue("KB");
    await expect(target).toHaveValue("1");
    await expect(page.getByTestId("allow-raster")).not.toBeChecked();
    await target.fill("1000");
    await page.getByTestId("run").click();
    await expect(page.getByTestId("result")).toBeVisible({ timeout: 90_000 });
    await expect(miss).toHaveCount(0);
    expect(await downloadPdf(page, "download", 2)).toBeLessThanOrEqual(
      1000 * 1024,
    );
  });
});

test("favourite and recent tools come first and can be cleared", async ({
  page,
}) => {
  await page.goto("/tools/split-pdf");
  await page.goto("/");
  const own = page.getByTestId("tools-own");
  await expect(own.getByTestId("card-split-pdf")).toBeVisible();
  await page.getByTestId("open-pdf").click();
  const pin = page
    .getByTestId("tools-available")
    .getByRole("button", { name: "Favourite Compress PDF", exact: true });
  await pin.focus();
  await page.keyboard.press("Enter");
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  await expect(own.locator("a.tool-card").first()).toHaveAttribute(
    "href",
    "/tools/compress-pdf",
  );
  // Search offers the same tools before anything is typed.
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Search tools" });
  await expect(dialog.getByRole("option").first()).toContainText(
    "Compress PDF",
  );
  // Enter straight after typing opens the match for the whole word.
  await page.keyboard.type("rotate pdf");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/tools\/rotate-pdf$/);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(own.locator("a.tool-card")).toHaveCount(1);
  // Only tool names are kept.
  expect(await page.evaluate(() => localStorage.getItem("forge.tools"))).toBe(
    JSON.stringify({ pinned: ["compress-pdf"], recent: [] }),
  );
});
