import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const PDF = path.join(__dirname, "../fixtures/docs/text-3p.pdf");
const ready = async (page: Page, url = "/") => {
  await page.goto(url);
  await page
    .locator("html[data-drop-ready]")
    .waitFor({ state: "attached", timeout: 60_000 });
};
const side = (page: Page) => page.locator("aside.sidebar");

test("collapsing keeps every entry, widens the document and is remembered", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page);
  await page.getByTestId("file-input").setInputFiles(PDF);
  const preview = page.getByTestId("document-preview");
  await expect(preview.locator("canvas").first()).toBeVisible();
  const items = await side(page).locator(".side-item").count();
  const before = (await preview.boundingBox())!.width;
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect
    .poll(async () => (await preview.boundingBox())!.width)
    .toBeGreaterThan(before + 100);
  expect(await side(page).evaluate((e) => (e as HTMLElement).offsetWidth)).toBe(
    60,
  );
  // Icons keep their names for screen readers, and show them beside the pointer.
  await expect(side(page).locator(".side-item:visible")).toHaveCount(items);
  await side(page).getByRole("link", { name: "Assistant" }).hover();
  await expect(page.locator(".side-tip")).toHaveText("Assistant");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Expand sidebar" }),
  ).toBeVisible();
  await page.locator("html[data-drop-ready]").waitFor({ state: "attached" });
  await page.keyboard.press("Control+b");
  await expect(
    page.getByRole("button", { name: "Collapse sidebar" }),
  ).toBeVisible();
});

test("a tool group opens beside the sidebar and keeps the loaded file", async ({
  page,
}) => {
  await ready(page);
  await page.getByTestId("file-input").setInputFiles(PDF);
  await expect(page.getByTestId("tool-pdf-compress")).toBeVisible();
  const group = side(page).getByRole("button", { name: "PDF", exact: true });
  await group.focus();
  await page.keyboard.press("ArrowRight");
  const panel = page.getByRole("region", { name: "PDF tools" });
  await expect(panel.getByRole("link").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(group).toBeFocused();
  await group.click();
  await panel.getByRole("link", { name: "Compress PDF" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("doc-compress")).toBeVisible();
});

test("files survive a visit to another page, and a new workspace asks first", async ({
  page,
}) => {
  await ready(page);
  await page.getByTestId("file-input").setInputFiles(PDF);
  await expect(page.getByTestId("file-queue")).toContainText("text-3p.pdf");
  await page.getByTestId("nav-mcp").click();
  await expect(page).toHaveURL(/\/mcp$/);
  await side(page)
    .getByRole("link", { name: "Workspace", exact: true })
    .click();
  await expect(page.getByTestId("file-queue")).toContainText("text-3p.pdf");
  await side(page).getByRole("link", { name: "New workspace" }).click();
  const ask = page.getByRole("dialog", { name: "New workspace" });
  await ask.getByRole("button", { name: "Keep working" }).click();
  await expect(page.getByTestId("file-queue")).toContainText("text-3p.pdf");
  // Asked from another page, it waits until the workspace is back.
  await page.getByTestId("nav-mcp").click();
  await expect(page).toHaveURL(/\/mcp$/);
  await side(page).getByRole("link", { name: "New workspace" }).click();
  await ask.getByRole("button", { name: "Start new" }).click();
  await expect(page.getByTestId("dropzone")).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test("the drawer closes by swipe, backdrop and Escape", async ({ page }) => {
    await ready(page);
    const menu = page.getByRole("dialog", { name: "Menu" });
    const open = () => page.getByTestId("menu-open").click();
    await open();
    await menu.getByRole("button", { name: "Images" }).click();
    await expect(
      menu.getByRole("link", { name: "Resize Image" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await open();
    await page.mouse.click(375, 400);
    await expect(menu).toBeHidden();
    await open();
    const cdp = await page.context().newCDPSession(page);
    for (const [type, x] of [
      ["touchStart", 250],
      ["touchMove", 150],
      ["touchMove", 60],
      ["touchEnd", 0],
    ] as const)
      await cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y: 400 }],
      });
    await expect(menu).toBeHidden();
    await expect(page.getByTestId("menu-open")).toBeFocused();
  });
});
