/**
 * Layout verification at large desktop, desktop, tablet and mobile sizes.
 * - asserts no horizontal overflow and no clipped interactive elements
 * - captures screenshots of every page and workbench state into test-results/screens/
 */
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const VIEWPORTS = [
  { name: "wide", width: 1920, height: 1080 },
  { name: "desktop", width: 1440, height: 900 },
  { name: "laptop", width: 1280, height: 800 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "mobile", width: 390, height: 844 },
  { name: "small", width: 360, height: 740 },
] as const;

const FIX = path.resolve(__dirname, "../fixtures");
const SHOTS = path.resolve(__dirname, "../../test-results/screens");
const UNSTICK = "header{position:static!important}";

async function assertNoOverflow(page: Page) {
  const report = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const offenders: string[] = [];
    // Content inside an intentional horizontal scroller (category pills, file queue) may extend past the edge.
    const inScroller = (el: HTMLElement) => {
      for (
        let a = el.parentElement;
        a && a !== document.body;
        a = a.parentElement
      ) {
        const o = getComputedStyle(a).overflowX;
        if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip")
          return true;
      }
      return false;
    };
    for (const el of Array.from(
      document.querySelectorAll<HTMLElement>("body *"),
    )) {
      const style = getComputedStyle(el);
      if (
        style.position === "fixed" ||
        el.closest(".sr-only") ||
        style.visibility === "hidden"
      )
        continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if ((r.right > vw + 1 || r.left < -1) && !inScroller(el)) {
        offenders.push(
          `${el.tagName.toLowerCase()}.${el.className.toString().slice(0, 60)} [${Math.round(r.left)}→${Math.round(r.right)}]`,
        );
      }
    }
    return {
      scrollWidth: document.documentElement.scrollWidth,
      vw,
      offenders: offenders.slice(0, 8),
    };
  });
  expect(
    report.offenders,
    `elements outside the ${report.vw}px viewport`,
  ).toEqual([]);
  expect(report.scrollWidth).toBeLessThanOrEqual(report.vw);
}

/** Buttons and links must not have their text clipped by their own box. */
async function assertNoClippedControls(page: Page) {
  const clipped = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>("button, a, [role=switch]"),
    )
      .filter((el) => {
        if (el.closest(".sr-only") || el.offsetParent === null) return false;
        const s = getComputedStyle(el);
        if (s.overflow === "visible" && s.textOverflow !== "ellipsis")
          return false;
        return (
          el.scrollWidth > el.clientWidth + 1 && !el.querySelector(".truncate")
        );
      })
      .map((el) => el.textContent?.trim().slice(0, 40)),
  );
  expect(clipped).toEqual([]);
}

async function check(page: Page) {
  await assertNoOverflow(page);
  await assertNoClippedControls(page);
}

const shot = (vp: string, name: string) =>
  path.join(SHOTS, `${vp}-${name}.png`);

for (const vp of VIEWPORTS) {
  test.describe(`${vp.name} ${vp.width}×${vp.height}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
    });

    test("home and workbench states", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByTestId("dropzone")).toBeVisible();
      // Phones keep the navigation behind a menu button.
      await expect(
        page.getByTestId(vp.width < 768 ? "menu-open" : "nav-mcp"),
      ).toBeVisible();
      await check(page);
      await page.screenshot({ path: shot(vp.name, "01-home-fold") });
      await page.screenshot({
        path: shot(vp.name, "02-home-full"),
        fullPage: true,
      });

      await page
        .getByTestId("file-input")
        .setInputFiles([
          path.join(FIX, "photo.jpg"),
          path.join(FIX, "alpha.png"),
        ]);
      await expect(page.getByTestId("file-format")).toBeVisible();
      await expect(page.getByTestId("file-queue")).toContainText("PNG");
      await check(page);
      await page
        .locator("#workbench")
        .screenshot({ path: shot(vp.name, "03-loaded"), style: UNSTICK });

      await page.getByRole("button", { name: /^photo\.jpg/ }).click();
      await page.getByTestId("tool-compress-target").click();
      await check(page);
      await page
        .locator("#workbench")
        .screenshot({ path: shot(vp.name, "04-compress"), style: UNSTICK });

      await page.getByRole("button", { name: /All actions/ }).click();
      await page.getByTestId("tool-convert-webp").click();
      await page.getByTestId("run").click();
      await expect(page.getByTestId("result")).toBeVisible({ timeout: 60_000 });
      await check(page);
      await page
        .locator("#workbench")
        .screenshot({ path: shot(vp.name, "05-result"), style: UNSTICK });

      await page.goto("/tools/resize-image");
      await page
        .getByTestId("file-input")
        .setInputFiles(path.join(FIX, "anim.gif"));
      await expect(page.getByTestId("rejection")).toBeVisible();
      await check(page);
      await page
        .locator("#workbench")
        .screenshot({ path: shot(vp.name, "06-rejected"), style: UNSTICK });
    });

    test("document workspace: files, page organiser, results", async ({
      page,
    }) => {
      const DOCS = path.join(FIX, "docs");
      await page.goto("/tools/organize-pdf");
      await page
        .getByTestId("file-input")
        .setInputFiles([
          path.join(DOCS, "text-3p.pdf"),
          path.join(DOCS, "text-5p.pdf"),
        ]);
      await expect(page.getByTestId("org-item")).toHaveCount(8, {
        timeout: 30_000,
      });
      await check(page);
      await page
        .locator("#workbench")
        .screenshot({ path: shot(vp.name, "11-organize"), style: UNSTICK });

      await page.goto("/tools/split-pdf");
      await page
        .getByTestId("file-input")
        .setInputFiles(path.join(DOCS, "text-5p.pdf"));
      await page
        .getByTestId("doc-workbench")
        .getByLabel("Split")
        .selectOption("each");
      await page.getByTestId("run").click();
      await expect(page.getByTestId("result")).toBeVisible({ timeout: 60_000 });
      await check(page);
      await page
        .locator("#workbench")
        .screenshot({ path: shot(vp.name, "12-doc-result"), style: UNSTICK });

      await page.goto("/");
      await page
        .getByTestId("file-input")
        .setInputFiles([
          path.join(DOCS, "deck-a.pptx"),
          path.join(DOCS, "deck-b.pptx"),
        ]);
      await expect(page.getByTestId("tool-pptx-merge")).toBeVisible();
      await check(page);
      await page
        .locator("#workbench")
        .screenshot({ path: shot(vp.name, "13-doc-suggest"), style: UNSTICK });
    });

    test("compression workspaces: image estimates and document presets", async ({
      page,
    }) => {
      await page.goto("/");
      await page
        .getByTestId("file-input")
        .setInputFiles(path.join(FIX, "photo.jpg"));
      await page.getByTestId("tool-compress-target").click();
      await page.getByLabel("Target size").fill("150");
      await expect(page.getByTestId("min-achievable")).toBeVisible({
        timeout: 60_000,
      });
      await expect(page.getByTestId("preview-after")).toBeVisible({
        timeout: 60_000,
      });
      await check(page);
      await page.locator("#workbench").screenshot({
        path: shot(vp.name, "14-compress-image"),
        style: UNSTICK,
      });

      await page.getByTestId("mode-quality").click();
      await check(page);
      await page.locator("#workbench").screenshot({
        path: shot(vp.name, "15-compress-quality"),
        style: UNSTICK,
      });

      await page.goto("/tools/compress-pdf");
      await page
        .getByTestId("file-input")
        .setInputFiles(path.join(FIX, "docs", "photos-2p.pdf"));
      await page.getByTestId("doc-preset-max").check();
      await expect(page.getByTestId("doc-preset-size-max")).not.toHaveAttribute(
        "data-bytes",
        "",
        { timeout: 60_000 },
      );
      await check(page);
      await page
        .locator("#workbench")
        .screenshot({ path: shot(vp.name, "16-compress-pdf"), style: UNSTICK });
    });

    test("tool page, MCP page, menus and dark mode", async ({ page }) => {
      await page.goto("/tools/compress-image");
      await expect(page.getByTestId("dropzone")).toBeVisible();
      await check(page);
      await page.screenshot({
        path: shot(vp.name, "07-tool-page"),
        fullPage: true,
      });

      await page.goto("/mcp");
      await check(page);
      await page.screenshot({ path: shot(vp.name, "08-mcp"), fullPage: true });

      await page.goto("/");
      if (vp.width >= 1200) {
        await page.getByRole("button", { name: "All tools" }).click();
        await expect(page.locator("#mega-all")).toBeVisible();
        await check(page);
        await page.screenshot({ path: shot(vp.name, "09-mega-menu") });
        await page.keyboard.press("Escape");
        await expect(page.locator("#mega-all")).toHaveCount(0);
      } else {
        await page
          .getByTestId(vp.width < 768 ? "menu-open" : "nav-toggle")
          .click();
        await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
        await page.screenshot({ path: shot(vp.name, "09-drawer") });
        await page.keyboard.press("Escape");
      }

      await page.evaluate(() => document.documentElement.classList.add("dark"));
      await check(page);
      await page.screenshot({ path: shot(vp.name, "10-dark") });
    });
  });
}
