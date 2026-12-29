import { readFile, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

const name = "2023-03-28 (6).png";
const instruction = '@"2023-03-28 (6).png" convert it to webp';

async function png(width: number, height: number) {
  return sharp({
    create: { width, height, channels: 3, background: "#185acd" },
  })
    .png()
    .toBuffer();
}

async function open(page: Page) {
  await page.goto("/");
  await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
}

async function exportWebp(page: Page, width: number, height: number) {
  const job = page.getByTestId("job");
  await expect(job).toHaveAttribute("data-phase", "completed");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    job.getByTestId("assistant-download").click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.webp$/i);
  const bytes = await readFile(await download.path());
  expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
  expect(bytes.toString("ascii", 8, 12)).toBe("WEBP");
  expect(bytes.readUInt32LE(4) + 8).toBe(bytes.length);
  const { info } = await sharp(bytes)
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect(info).toMatchObject({ width, height });
  return bytes;
}

test("quoted PNG mention converts to a real WebP and undo restores the original", async ({
  page,
}, testInfo) => {
  const original = await png(128, 90);
  const source = testInfo.outputPath(name);
  await sharp(original).toFile(source);
  const before = await readFile(source);
  await open(page);
  await page.getByTestId("file-input").setInputFiles(source);
  await expect(page.getByTestId("file-dims")).toHaveText("128×90");
  const field = page.getByTestId("command");
  await field.fill("@");
  await page.getByRole("option", { name, exact: true }).click();
  await field.press("End");
  await field.pressSequentially("convert it to webp");
  await expect(field).toHaveValue(instruction);
  await expect(
    page.getByRole("button", { name: "Change reference to " + name }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("mention.png") });
  await field.press("Enter");
  const output = await exportWebp(page, 128, 90);
  await writeFile(testInfo.outputPath("verified.webp"), output);
  expect(await readFile(source)).toEqual(before);
  await page.getByRole("button", { name: "Undo result" }).click();
  const preview = page.getByRole("img", { name: "Preview of " + name });
  const restored = await preview.evaluate(async (image: HTMLImageElement) => {
    const response = await fetch(image.src);
    return Array.from(new Uint8Array(await response.arrayBuffer()));
  });
  expect(Buffer.from(restored)).toEqual(before);
});

test("a missing target can be supplied without retyping the source", async ({
  page,
}) => {
  await open(page);
  await page
    .getByTestId("file-input")
    .setInputFiles({ name, mimeType: "image/png", buffer: await png(131, 77) });
  await expect(page.getByTestId("file-dims")).toHaveText("131×77");
  const field = page.getByTestId("command");
  const partial = 'Convert @"' + name + '"';
  await field.fill(partial);
  await field.press("Enter");
  await expect(field).toHaveValue(partial);
  await page
    .getByTestId("question")
    .getByRole("button", { name: "WebP" })
    .click();
  await exportWebp(page, 131, 77);
});

test("a resize followed by conversion can use the original on the next request", async ({
  page,
}) => {
  await open(page);
  await page
    .getByTestId("file-input")
    .setInputFiles({
      name,
      mimeType: "image/png",
      buffer: await png(320, 200),
    });
  await expect(page.getByTestId("file-dims")).toHaveText("320×200");
  const field = page.getByTestId("command");
  await field.fill("Resize this image to 192x108 and save it as WebP");
  await field.press("Enter");
  await exportWebp(page, 192, 108);
  await expect(field).toHaveValue("");
  await field.fill("Convert the original to WebP");
  await field.press("Enter");
  await expect(page.getByTestId("job")).toContainText(
    "Convert the original to WebP",
  );
  await exportWebp(page, 320, 200);
});

async function duplicates(page: Page) {
  await open(page);
  await page.getByTestId("file-input").setInputFiles([
    { name, mimeType: "image/png", buffer: await png(160, 100) },
    { name, mimeType: "image/png", buffer: await png(110, 71) },
  ]);
  await expect(page.getByTestId("doc-file-kind")).toHaveText([/PNG/, /PNG/]);
  const field = page.getByTestId("command");
  await field.fill("@");
  await page.getByRole("option", { name: name + " · 2" }).click();
  await field.press("End");
  await field.pressSequentially("convert it to webp");
  await expect(field).toHaveValue(instruction);
  return field;
}

test("the second of two identically named uploads keeps its identity", async ({
  page,
}) => {
  const field = await duplicates(page);
  await field.press("Enter");
  await exportWebp(page, 110, 71);
});

test("a removed mention never rebinds to its namesake and can be repaired in place", async ({
  page,
}) => {
  const field = await duplicates(page);
  await page
    .getByRole("button", { name: "Remove " + name, exact: true })
    .last()
    .click();
  await field.press("Enter");
  await expect(page.getByTestId("question")).toBeVisible();
  await expect(field).toHaveValue(instruction);
  await expect(page.getByTestId("assistant-download")).toHaveCount(0);
  await page.getByRole("button", { name: /^Change reference to / }).click();
  await page.getByRole("option", { name, exact: true }).click();
  await expect(field).toHaveValue(instruction);
  await field.press("Enter");
  await exportWebp(page, 160, 100);
});
