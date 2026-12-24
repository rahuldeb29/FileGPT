import { offered } from "./helpers";
import { stat } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

const FIX = path.resolve(__dirname, "../fixtures");
const fixture = (name: string) => path.join(FIX, name);

const INPUTS = {
  jpeg: { file: "photo.jpg", width: 1600, height: 1067 },
  png: { file: "alpha.png", width: 640, height: 480 },
  webp: { file: "photo.webp", width: 1200, height: 800 },
} as const;

const SHARP_FORMAT = { jpeg: "jpeg", png: "png", webp: "webp" } as const;
const EXT = { jpeg: "jpg", png: "png", webp: "webp" } as const;

async function open(page: Page, file: string) {
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles(fixture(file));
}

async function runAndDownload(
  page: Page,
  testInfo: { outputPath(...p: string[]): string },
) {
  await page.getByTestId("run").click();
  await expect(page.getByTestId("result")).toBeVisible({ timeout: 60_000 });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("download").click(),
  ]);
  const out = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(out);
  const meta = await sharp(out).metadata();
  const size = (await stat(out)).size;
  return { name: download.suggestedFilename(), meta, size, path: out };
}

test("homepage renders the drop zone and the registry-driven tool grid", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Tell your files what to do.",
  );
  await expect(page.getByTestId("dropzone")).toBeVisible();
  await expect(page.getByTestId("nav-mcp")).toBeVisible();
  // Available cards come from the registry; planned cards are not links.
  expect(
    await page.locator("[data-testid=tools-available] a").count(),
  ).toBeGreaterThan(50);
  await expect(
    page.locator("[data-testid=tools-available] a[href='/tools/merge-pdf']"),
  ).toHaveCount(1);
  await expect(page.getByTestId("card-word-to-pdf")).toHaveAttribute(
    "href",
    "/tools/word-to-pdf",
  );
  await expect(
    page.locator("[data-testid=tools-available] a[href='/tools/pdf-to-word']"),
  ).toHaveCount(1);
});

test("category filter and search narrow the tool grid", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("category-pdf").click();
  await expect(page.getByTestId("card-merge-pdf")).toBeVisible();
  await expect(page.getByTestId("card-convert-to-webp")).toHaveCount(0);
  await page.getByTestId("category-all").click();
  await page.getByTestId("tool-search").fill("webp");
  await expect(page.getByTestId("card-convert-to-webp")).toBeVisible();
  await expect(page.getByTestId("card-merge-pdf")).toHaveCount(0);
});

test("a tool page preselects its tool and processes a file", async ({
  page,
}, testInfo) => {
  await page.goto("/tools/resize-image");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Resize Image",
  );
  await page.getByTestId("file-input").setInputFiles(fixture("photo.jpg"));
  await expect(page.getByTestId("tool-resize")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByLabel("Width").fill("400");
  const r = await runAndDownload(page, testInfo);
  expect(r.meta.width).toBe(400);
});

test("unknown tools have no page", async ({ page }) => {
  // With Cache Components an unlisted param streams the not-found UI after a 200 shell, marked
  // noindex (Next.js docs: loading.md "Status codes"). Assert what the user and crawlers get.
  await page.goto("/tools/unknown-tool");
  await expect(page.getByText("could not be found")).toBeVisible();
  await expect(
    page.locator('meta[name="robots"][content="noindex"]'),
  ).toHaveCount(1);
  await expect(page.getByTestId("dropzone")).toHaveCount(0);
});

test("compression presets produce a real, smaller file", async ({
  page,
}, testInfo) => {
  const inputSize = (await stat(fixture("photo.jpg"))).size;
  await open(page, "photo.jpg");
  await page.getByTestId("tool-compress-target").click();
  await expect(page.getByTestId("mode-target")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  const r = await runAndDownload(page, testInfo);
  expect(r.size).toBeLessThanOrEqual(
    Math.round((inputSize / 1024) * 0.5) * 1024,
  );
});

test("several files open as a queue and a custom file name is used", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await page
    .getByTestId("file-input")
    .setInputFiles([
      fixture("photo.jpg"),
      fixture("alpha.png"),
      fixture("corrupt.jpg"),
    ]);
  const queue = page.getByTestId("file-queue");
  await expect(queue).toContainText("alpha.png");
  await expect(queue).toContainText("Damaged file");
  await queue.getByRole("button", { name: /^alpha\.png/ }).click();
  await expect(page.getByTestId("file-format")).toHaveText("PNG");
  await page.getByTestId("tool-convert-webp").click();
  await page.getByTestId("file-stem").fill("logo-web");
  const r = await runAndDownload(page, testInfo);
  expect(r.name).toBe("logo-web.webp");
});

test("a PDF on an image tool page points to the PDF tools", async ({
  page,
}) => {
  await page.goto("/tools/resize-image");
  await page.getByTestId("file-input").setInputFiles({
    name: "report.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.7 1 0 obj << >> endobj"),
  });
  const rejection = page.getByTestId("rejection");
  await expect(rejection).toHaveAttribute("data-code", "UNSUPPORTED_FORMAT");
  await expect(
    rejection.getByRole("link", { name: "Merge PDF" }),
  ).toHaveAttribute("href", "/tools/merge-pdf");
});

test("search dialog finds a tool and opens its page", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("search-open").click();
  await page
    .getByRole("searchbox", { name: "Search tools" })
    .last()
    .fill("compress");
  await page
    .getByRole("dialog")
    .getByRole("link", { name: /Compress Image/ })
    .click();
  await expect(page).toHaveURL(/\/tools\/compress-image$/);
});

test("MCP navigation exposes local setups and distinguishes ChatGPT development", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("nav-mcp").click();
  await expect(page).toHaveURL(/\/mcp$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Your files. Your favorite AI assistant.",
  );
  await expect(page.locator("main article")).toHaveCount(4);
  await expect(page.getByText(/codex mcp add filegpt/)).toBeVisible();
  await expect(page.getByText(/ChatGPT · In development/)).toBeVisible();
  await page.getByText(/^Explore \d+ local operations$/).click();
  await expect(page.getByTestId("mcp-manifest")).toContainText("pdf-merge");
});

for (const [inFmt, input] of Object.entries(INPUTS)) {
  for (const outFmt of ["jpeg", "png", "webp"] as const) {
    test(`convert ${inFmt} → ${outFmt}`, async ({ page }, testInfo) => {
      await open(page, input.file);
      await expect(page.getByTestId("file-format")).toHaveText(
        inFmt === "jpeg" ? "JPEG" : inFmt === "png" ? "PNG" : "WebP",
      );
      await (await offered(page, `convert-${outFmt}`)).click();
      const r = await runAndDownload(page, testInfo);
      expect(r.name).toBe(`${path.parse(input.file).name}.${EXT[outFmt]}`);
      expect(r.meta.format).toBe(SHARP_FORMAT[outFmt]);
      expect(r.meta.width).toBe(input.width);
      expect(r.meta.height).toBe(input.height);
      // Processing happened in a Web Worker, not on the main thread.
      expect(page.workers().length).toBeGreaterThanOrEqual(1);
      if (outFmt === "png" && inFmt === "png")
        expect(r.meta.hasAlpha).toBe(true);
      if (outFmt === "jpeg") expect(r.meta.hasAlpha).toBe(false);
    });
  }
}

test("resize keeps aspect ratio when only width is given", async ({
  page,
}, testInfo) => {
  await open(page, "photo.jpg");
  await page.getByTestId("tool-resize").click();
  await page.getByLabel("Width").fill("640");
  const r = await runAndDownload(page, testInfo);
  expect(r.name).toBe(`photo-640x${Math.round(640 / (1600 / 1067))}.jpg`);
  expect(r.meta.width).toBe(640);
  expect(r.meta.height).toBe(Math.round(640 / (1600 / 1067)));
});

test("resize to an exact size and change format", async ({
  page,
}, testInfo) => {
  await open(page, "alpha.png");
  await page.getByTestId("tool-resize").click();
  await page.getByLabel("Mode").selectOption("exact");
  await page.getByLabel("Width").fill("300");
  await page.getByLabel("Height").fill("300");
  await page.getByLabel("Save as").selectOption("webp");
  const r = await runAndDownload(page, testInfo);
  expect(r.name).toBe("alpha-300x300.webp");
  expect(r.meta).toMatchObject({ format: "webp", width: 300, height: 300 });
});

test("invalid settings are caught before processing", async ({ page }) => {
  await open(page, "photo.jpg");
  await page.getByTestId("tool-resize").click();
  await page.getByLabel("Width").fill("");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("form-error")).toContainText("width");
  await expect(page.getByTestId("progress")).toHaveCount(0);
});

test("compress JPEG to a reachable target", async ({ page }, testInfo) => {
  const inputSize = (await stat(fixture("photo.jpg"))).size;
  const targetKB = Math.round((inputSize / 1024) * 0.4);
  await open(page, "photo.jpg");
  await page.getByTestId("tool-compress-target").click();
  await page.getByLabel("Target size").fill(String(targetKB));
  const r = await runAndDownload(page, testInfo);
  expect(r.name).toBe("photo-compressed.jpg");
  expect(r.meta.format).toBe("jpeg");
  expect(r.size).toBeLessThanOrEqual(targetKB * 1024);
  await expect(page.getByTestId("validation")).toContainText(
    "Within target size",
  );
});

test("compress WebP below what quality alone can reach, by reducing dimensions", async ({
  page,
}, testInfo) => {
  await open(page, "photo.webp");
  await page.getByTestId("tool-compress-target").click();
  await page.getByLabel("Target size").fill("15");
  const r = await runAndDownload(page, testInfo);
  expect(r.meta.format).toBe("webp");
  expect(r.size).toBeLessThanOrEqual(15 * 1024);
  expect(r.meta.width).toBeLessThan(1200);
  await expect(page.getByTestId("output-dims").locator("..")).toContainText(
    "reduced",
  );
});

test("unreachable target reports a typed error with the closest size", async ({
  page,
}) => {
  await open(page, "photo.jpg");
  await page.getByTestId("tool-compress-target").click();
  await page.getByLabel("Target size").fill("2");
  await page.getByText("Advanced settings").click();
  await page
    .getByRole("switch", { name: "Reduce dimensions if needed" })
    .setChecked(false, { force: true });
  await page.getByTestId("run").click();
  const err = page.getByTestId("job-error");
  await expect(err).toHaveAttribute("data-code", "TARGET_UNREACHABLE", {
    timeout: 60_000,
  });
  await expect(err).toContainText("smallest result was");
  await expect(page.getByTestId("download")).toHaveCount(0);
});

test("a spoofed extension is detected by content and still processes", async ({
  page,
}, testInfo) => {
  await open(page, "spoofed.jpg");
  await expect(page.getByTestId("file-format")).toHaveText("PNG");
  await expect(page.getByTestId("warning")).toContainText("contents are PNG");
  await page.getByTestId("tool-convert-webp").click();
  const r = await runAndDownload(page, testInfo);
  expect(r.meta.format).toBe("webp");
});

for (const [file, code] of [
  ["corrupt.jpg", "CORRUPT_FILE"],
  ["anim.gif", "UNSUPPORTED_FORMAT"],
  ["notes.txt", "UNSUPPORTED_FORMAT"],
] as const) {
  test(`an image tool rejects ${file} with ${code}`, async ({ page }) => {
    // The home page routes GIF and text files to the document tools; image tools reject them.
    await page.goto("/tools/convert-to-webp");
    await page.getByTestId("file-input").setInputFiles(fixture(file));
    await expect(page.getByTestId("rejection")).toHaveAttribute(
      "data-code",
      code,
    );
    await expect(page.getByTestId("run")).toHaveCount(0);
  });
}

test("cancel stops a long job, the UI stays responsive, and the next job works", async ({
  page,
}, testInfo) => {
  await open(page, "large.jpg");
  await page.getByTestId("tool-compress-target").click();
  await page.getByText("Advanced settings").click();
  await page.getByLabel("Save as").selectOption("webp");
  await page.getByLabel("Target size").fill("50");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("progress")).toBeVisible();
  // The worker spawns once the 15 MB file has been read into memory.
  await expect.poll(() => page.workers().length).toBeGreaterThanOrEqual(1);

  // Main thread stays responsive while the worker is busy: 20 animation frames well under 2 s.
  const elapsed = await page.evaluate(async () => {
    const t0 = performance.now();
    for (let i = 0; i < 20; i++)
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    return performance.now() - t0;
  });
  expect(elapsed).toBeLessThan(2000);

  await page.getByTestId("cancel").click();
  await expect(page.getByTestId("notice")).toContainText("cancelled");
  await expect(page.getByTestId("progress")).toHaveCount(0);

  await page.getByRole("button", { name: /All actions/ }).click();
  await page.getByTestId("tool-resize").click();
  await page.getByLabel("Width").fill("500");
  const r = await runAndDownload(page, testInfo);
  expect(r.meta).toMatchObject({ format: "jpeg", width: 500, height: 350 });
});

test("adjust settings returns to the form and a second run works", async ({
  page,
}, testInfo) => {
  await open(page, "alpha.png");
  await (await offered(page, "convert-jpeg")).click();
  await runAndDownload(page, testInfo);
  await page.getByTestId("adjust").click();
  await page.getByRole("button", { name: /All actions/ }).click();
  await (await offered(page, "convert-png")).click();
  const r = await runAndDownload(page, testInfo);
  expect(r.meta.format).toBe("png");
});
