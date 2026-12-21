/**
 * Global drag-and-drop and compression acceptance tests.
 *
 * Drops are real DragEvents dispatched in Chromium with a DataTransfer that holds real File
 * objects built from the fixtures (Playwright can't drag from the OS file manager). That
 * exercises the same listeners an OS drop reaches: dragenter/dragover/drop on the page.
 */
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";

const FIX = path.resolve(__dirname, "../fixtures");
const DOCS = path.join(FIX, "docs");

type Spec = { name: string; mime: string; b64: string };
async function spec(file: string, mime = "application/octet-stream") {
  const bytes = await readFile(file);
  return { name: path.basename(file), mime, b64: bytes.toString("base64") };
}

/** Drag files in from "outside" and drop them on `selector` (default: page body). */
async function dropFiles(
  page: Page,
  files: Spec[],
  opts: { selector?: string; leave?: boolean } = {},
) {
  await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
  return page.evaluate(
    async ({ files, selector, leave }) => {
      const dt = new DataTransfer();
      for (const f of files) {
        const bin = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
        dt.items.add(new File([bin], f.name, { type: f.mime }));
      }
      const el =
        (selector && document.querySelector(selector)) || document.body;
      const fire = (type: string, init: DragEventInit = {}) =>
        el.dispatchEvent(
          new DragEvent(type, {
            bubbles: true,
            cancelable: true,
            dataTransfer: dt,
            ...init,
          }),
        );
      fire("dragenter");
      fire("dragover");
      await new Promise((r) => setTimeout(r, 50));
      const overlayShown = !!document.querySelector(
        "[data-testid=global-drop-overlay]",
      );
      if (leave) {
        fire("dragleave", { clientX: 0, clientY: 0, relatedTarget: null });
        return { overlayShown, prevented: false };
      }
      const prevented = !fire("drop");
      return { overlayShown, prevented };
    },
    { files, selector: opts.selector, leave: opts.leave ?? false },
  );
}

const overlay = (page: Page) => page.getByTestId("global-drop-overlay");

test.describe("global drag and drop", () => {
  test("one image: overlay shows, drop imports it once, overlay goes, no navigation", async ({
    page,
  }) => {
    await page.goto("/");
    const r = await dropFiles(page, [
      await spec(path.join(FIX, "photo.jpg"), "image/jpeg"),
    ]);
    expect(r.overlayShown).toBe(true);
    expect(r.prevented).toBe(true); // the browser did not open the file
    await expect(overlay(page)).toHaveCount(0);
    await expect(page.getByTestId("file-format")).toHaveText("JPEG");
    expect(page.url()).toMatch(/\/$/);
  });

  test("drop on the drop zone itself also clears the overlay (the original bug)", async ({
    page,
  }) => {
    await page.goto("/");
    const r = await dropFiles(
      page,
      [await spec(path.join(DOCS, "text-3p.pdf"), "application/pdf")],
      { selector: "[data-testid=dropzone] h2" },
    );
    expect(r.overlayShown).toBe(true);
    await expect(overlay(page)).toHaveCount(0);
    await expect(page.getByTestId("doc-files").locator("li")).toHaveCount(1);
    await expect(page.getByTestId("doc-files")).toContainText("PDF");
  });

  test("several images import every file exactly once", async ({ page }) => {
    await page.goto("/");
    await dropFiles(page, [
      await spec(path.join(FIX, "photo.jpg"), "image/jpeg"),
      await spec(path.join(FIX, "alpha.png"), "image/png"),
      await spec(path.join(FIX, "photo.webp"), "image/webp"),
    ]);
    const queue = page.getByTestId("file-queue");
    await expect(
      queue.getByRole("button", { name: /^photo\.jpg/ }),
    ).toHaveCount(1);
    await expect(
      queue.getByRole("button", { name: /^alpha\.png/ }),
    ).toHaveCount(1);
    await expect(
      queue.getByRole("button", { name: /^photo\.webp/ }),
    ).toHaveCount(1);
  });

  test("two PPTX files offer Merge PowerPoint", async ({ page }) => {
    await page.goto("/");
    await dropFiles(page, [
      await spec(path.join(DOCS, "deck-a.pptx")),
      await spec(path.join(DOCS, "deck-b.pptx")),
    ]);
    await expect(page.getByTestId("doc-files").locator("li")).toHaveCount(2);
    await expect(
      page.getByRole("button", { name: /Merge PowerPoint/ }).first(),
    ).toBeVisible({ timeout: 30_000 });
  });

  test("an unsupported file shows an error and the overlay is gone", async ({
    page,
  }) => {
    await page.goto("/");
    await dropFiles(page, [
      {
        name: "mystery.bin",
        mime: "application/octet-stream",
        b64: Buffer.from([0, 1, 2, 3, 250, 251, 252, 253]).toString("base64"),
      },
    ]);
    await expect(overlay(page)).toHaveCount(0);
    await expect(page.getByTestId("doc-files")).toContainText(
      /not supported|isn.t supported|unsupported|recognis/i,
    );
  });

  test("dragging out of the window, or a stalled drag, hides the overlay", async ({
    page,
  }) => {
    await page.goto("/");
    const r = await dropFiles(
      page,
      [await spec(path.join(FIX, "photo.jpg"), "image/jpeg")],
      { leave: true },
    );
    expect(r.overlayShown).toBe(true);
    await expect(overlay(page)).toHaveCount(0);
    // A drag that stops sending dragover (e.g. Escape outside the page) times out.
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(["x"], "a.txt"));
      document.body.dispatchEvent(
        new DragEvent("dragenter", {
          bubbles: true,
          cancelable: true,
          dataTransfer: dt,
        }),
      );
    });
    await expect(overlay(page)).toHaveCount(1);
    await expect(overlay(page)).toHaveCount(0, { timeout: 3000 });
  });

  test("a drag that starts on the page never shows the import overlay", async ({
    page,
  }) => {
    await page.goto("/");
    await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
    const shown = await page.evaluate(async () => {
      const dt = new DataTransfer();
      dt.items.add(new File(["x"], "img.png", { type: "image/png" }));
      const el = document.querySelector("h1")!;
      el.dispatchEvent(
        new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }),
      );
      el.dispatchEvent(
        new DragEvent("dragenter", {
          bubbles: true,
          cancelable: true,
          dataTransfer: dt,
        }),
      );
      el.dispatchEvent(
        new DragEvent("dragover", {
          bubbles: true,
          cancelable: true,
          dataTransfer: dt,
        }),
      );
      await new Promise((r) => setTimeout(r, 100));
      const s = !!document.querySelector("[data-testid=global-drop-overlay]");
      el.dispatchEvent(
        new DragEvent("dragend", { bubbles: true, dataTransfer: dt }),
      );
      return s;
    });
    expect(shown).toBe(false);
  });

  test("internal slide and page dragging in the organizer never shows the overlay", async ({
    page,
  }) => {
    await page.goto("/tools/merge-pdf");
    await page
      .getByTestId("file-input")
      .setInputFiles([
        path.join(DOCS, "text-3p.pdf"),
        path.join(DOCS, "text-5p.pdf"),
      ]);
    const items = page.getByTestId("org-item");
    await expect(items).toHaveCount(8, { timeout: 60_000 });
    const a = (await page.getByTestId("org-card").nth(0).boundingBox())!;
    const b = (await page.getByTestId("org-card").nth(4).boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 8, {
      steps: 4,
    });
    await expect(page.getByTestId("org-drag-overlay")).toBeVisible();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 20 });
    await expect(overlay(page)).toHaveCount(0);
    await page.mouse.up();
    await expect(overlay(page)).toHaveCount(0);
  });

  test("a drop on a page without a workspace opens the files on the home page", async ({
    page,
  }) => {
    await page.goto("/mcp");
    await dropFiles(page, [
      await spec(path.join(FIX, "photo.jpg"), "image/jpeg"),
    ]);
    await expect(page).toHaveURL(/\/#workbench$/);
    await expect(page.getByTestId("file-format")).toHaveText("JPEG");
  });

  test("the file picker still works", async ({ page }) => {
    await page.goto("/");
    await page
      .getByTestId("file-input")
      .setInputFiles(path.join(FIX, "photo.jpg"));
    await expect(page.getByTestId("file-format")).toHaveText("JPEG");
  });
});

async function save(page: Page, info: TestInfo, testId = "download") {
  const [dl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId(testId).first().click(),
  ]);
  const out = info.outputPath(dl.suggestedFilename());
  await dl.saveAs(out);
  return {
    name: dl.suggestedFilename(),
    path: out,
    size: (await stat(out)).size,
  };
}

test.describe("image compression workspace", () => {
  test("quality slider shows a measured estimate that matches the real output", async ({
    page,
  }, info) => {
    await page.goto("/");
    await page
      .getByTestId("file-input")
      .setInputFiles(path.join(FIX, "alpha.png"));
    await page.getByTestId("tool-compress-target").click();
    await page.getByTestId("mode-quality").click();
    await page.getByText("Advanced settings").click();
    await page.getByLabel("Save as").selectOption("webp");
    const slider = page.getByTestId("quality");
    // Rapid changes: only the last setting's estimate may be shown.
    for (const q of ["20", "90", "40", "60"]) await slider.fill(q);
    await expect(page.getByTestId("quality-value")).toHaveText("60%");
    const est = page.getByTestId("estimated-size");
    await expect(page.getByTestId("estimate-kind")).toHaveText(
      "Measured size",
      {
        timeout: 30_000,
      },
    );
    const estimated = Number(await est.getAttribute("data-bytes"));
    expect(estimated).toBeGreaterThan(0);
    await expect(page.getByTestId("preview-after")).toBeVisible();
    await page.getByTestId("run").click();
    await expect(page.getByTestId("result")).toBeVisible({ timeout: 60_000 });
    const out = await save(page, info);
    expect((await sharp(out.path).metadata()).format).toBe("webp");
    // A whole-image trial encode with the same codec and settings: the same bytes.
    expect(out.size).toBe(estimated);
  });

  test("custom KB target with smallest-size estimate and a verified result", async ({
    page,
  }, info) => {
    await page.goto("/");
    await page
      .getByTestId("file-input")
      .setInputFiles(path.join(FIX, "photo.jpg"));
    await page.getByTestId("tool-compress-target").click();
    await page.getByLabel("Target size").fill("200");
    await expect(page.getByTestId("min-achievable")).toContainText(
      "Smallest estimated output",
      {
        timeout: 30_000,
      },
    );
    await page.getByTestId("run").click();
    await expect(page.getByTestId("result")).toBeVisible({ timeout: 60_000 });
    const out = await save(page, info);
    expect(out.size).toBeLessThanOrEqual(200 * 1024);
    await expect(page.getByTestId("output-size")).toBeVisible();
  });

  test("custom MB target", async ({ page }, info) => {
    test.setTimeout(240_000);
    await page.goto("/");
    await page
      .getByTestId("file-input")
      .setInputFiles(path.join(FIX, "large.jpg"));
    await page.getByTestId("tool-compress-target").click();
    await page.getByTestId("target-unit").selectOption("MB");
    await page.getByLabel("Target size").fill("1.5");
    await page.getByTestId("run").click();
    await expect(page.getByTestId("result")).toBeVisible({ timeout: 200_000 });
    const out = await save(page, info);
    expect(out.size).toBeLessThanOrEqual(1.5 * 1024 * 1024);
  });

  test("an impossible target is flagged before compressing, with alternatives", async ({
    page,
  }) => {
    await page.goto("/");
    await page
      .getByTestId("file-input")
      .setInputFiles(path.join(FIX, "photo.jpg"));
    await page.getByTestId("tool-compress-target").click();
    await page.getByLabel("Target size").fill("3");
    const warn = page.getByTestId("target-warning");
    await expect(warn).toContainText("below what these settings can reach", {
      timeout: 30_000,
    });
    await expect(
      warn.getByRole("button", { name: /Use the smallest/ }),
    ).toBeVisible();
  });
});

test.describe("document compression", () => {
  test("PDF presets show measured sizes and the download matches", async ({
    page,
  }, info) => {
    await page.goto("/tools/compress-pdf");
    await page
      .getByTestId("file-input")
      .setInputFiles(path.join(DOCS, "photos-2p.pdf"));
    const size = page.getByTestId("doc-preset-size-max");
    // Nothing is compressed until a setting is chosen.
    await expect(size).toHaveAttribute("data-bytes", "");
    await page.getByTestId("doc-preset-max").check();
    await expect(size).not.toHaveAttribute("data-bytes", "", {
      timeout: 60_000,
    });
    const measured = Number(await size.getAttribute("data-bytes"));
    await page.getByTestId("run").click();
    await expect(page.getByTestId("result")).toBeVisible({ timeout: 90_000 });
    const out = await save(page, info);
    expect(out.size).toBe(measured);
    expect(
      (await PDFDocument.load(await readFile(out.path))).getPageCount(),
    ).toBe(2);
  });

  test("PowerPoint compression keeps the deck editable and smaller", async ({
    page,
  }, info) => {
    const before = (await stat(path.join(DOCS, "deck-b.pptx"))).size;
    await page.goto("/tools/compress-powerpoint");
    await page
      .getByTestId("file-input")
      .setInputFiles(path.join(DOCS, "deck-b.pptx"));
    await page.getByTestId("doc-preset-custom").check();
    await expect(page.getByTestId("min-achievable")).toBeVisible({
      timeout: 60_000,
    });
    await page.getByLabel("Target size", { exact: true }).fill("500");
    await page.getByTestId("run").click();
    await expect(page.getByTestId("result")).toBeVisible({ timeout: 90_000 });
    const out = await save(page, info);
    expect(out.name).toBe("deck-b-compressed.pptx");
    expect(out.size).toBeLessThanOrEqual(500 * 1024);
    expect(out.size).toBeLessThan(before);
  });
});

for (const effort of ["fast", "maximum"]) {
  test(
    "JPEG compression effort " + effort + " matches downloaded output",
    async ({ page }, info) => {
      await page.goto("/");
      await page
        .getByTestId("file-input")
        .setInputFiles(path.join(FIX, "alpha.png"));
      await page.getByTestId("tool-compress-target").click();
      await expect(page.getByTestId("mode-balanced")).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await page.getByTestId("mode-quality").click();
      await page.getByText("Advanced settings").click();
      await page.getByTestId("mode-" + effort).click();
      await page.getByLabel("Save as").selectOption("jpeg");
      await expect(page.getByTestId("estimate-kind")).toHaveText(
        "Measured size",
      );
      const expected = Number(
        await page.getByTestId("estimated-size").getAttribute("data-bytes"),
      );
      await page.getByTestId("run").click();
      await expect(page.getByTestId("result")).toBeVisible();
      const out = await save(page, info);
      expect((await sharp(out.path).metadata()).format).toBe("jpeg");
      expect(out.size).toBe(expected);
    },
  );
}
