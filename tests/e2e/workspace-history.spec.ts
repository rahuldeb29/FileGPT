import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { RESULT_HISTORY_LIMIT } from "../../src/app/components/workspaceHistory";

test("the original upload is available after its first undo checkpoint expires", async ({
  page,
}) => {
  const source = await sharp({
    create: { width: 320, height: 200, channels: 3, background: "#23519d" },
  })
    .png()
    .toBuffer();
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles({
    name: "source.png",
    mimeType: "image/png",
    buffer: source,
  });
  const dims = page.getByTestId("file-dims");
  const input = page.getByTestId("command");
  await expect(dims).toHaveText("320×200");
  for (let i = 0; i <= RESULT_HISTORY_LIMIT; i++) {
    const size = 160 - i;
    await input.fill(`Resize this image to ${size}x${size} and save it as PNG`);
    await input.press("Enter");
    await expect(dims).toHaveText(`${size}×${size}`);
  }
  await input.fill("Convert the original to WebP");
  await input.press("Enter");
  await expect(page.getByTestId("file-format")).toHaveText("WebP");
  await expect(dims).toHaveText("320×200");
});

test("workspace undo and redo restore exact generated files and a new branch drops redo", async ({
  page,
}) => {
  const source = await sharp({
    create: { width: 160, height: 140, channels: 3, background: "#23519d" },
  })
    .png()
    .toBuffer();
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles({
    name: "source.png",
    mimeType: "image/png",
    buffer: source,
  });
  const format = page.getByTestId("file-format");
  const undo = page.getByRole("button", { name: "Undo result", exact: true });
  const redo = page.getByRole("button", { name: "Redo result", exact: true });
  const convert = async (target: string) => {
    const input = page.getByTestId("command");
    await input.fill("Convert this image to " + target);
    await input.press("Enter");
    await expect(format).toHaveText(target);
  };
  const save = async () => {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByTestId("assistant-download").click(),
    ]);
    return readFile(await download.path());
  };
  await expect(format).toHaveText("PNG");
  await convert("WebP");
  const webp = await save();
  expect((await sharp(webp).metadata()).format).toBe("webp");
  await convert("PNG");
  const png = await save();
  expect((await sharp(png).metadata()).format).toBe("png");
  await undo.click();
  await expect(format).toHaveText("WebP");
  expect(await save()).toEqual(webp);
  await undo.click();
  await expect(format).toHaveText("PNG");
  await expect(page.getByTestId("assistant-download")).toHaveCount(0);
  await redo.click();
  await expect(format).toHaveText("WebP");
  expect(await save()).toEqual(webp);
  await redo.click();
  await expect(format).toHaveText("PNG");
  expect(await save()).toEqual(png);
  await undo.click();
  await expect(format).toHaveText("WebP");
  await convert("PNG");
  await expect(redo).toHaveCount(0);
});
