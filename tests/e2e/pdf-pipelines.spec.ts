import { test, expect, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { pdfCase } from "../pdfCases";
import { unzipSync, strFromU8 } from "fflate";
import { PDFDocument } from "pdf-lib";
test("local twelve-page advertisement keeps editable recruitment and serial tables", async ({
  page,
}, info) => {
  const file = process.env.FILEFORGE_TEST_ADVERTISEMENT;
  test.skip(
    !file,
    "Set FILEFORGE_TEST_ADVERTISEMENT to the local regression PDF.",
  );
  test.setTimeout(600000);
  await page.goto("/tools/pdf-to-word");
  await page.getByTestId("file-input").setInputFiles(file!);
  await expect(page.getByTestId("word-pair")).toContainText(
    "12 pages checked",
    {
      timeout: 90000,
    },
  );
  await expect(page.getByLabel("Conversion mode")).toHaveValue("layout");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("download").first()).toBeVisible({
    timeout: 420000,
  });
  const downloaded = await download(page);
  await writeFile(info.outputPath("converted.docx"), downloaded);
  const parts = unzipSync(downloaded);
  const xml = strFromU8(parts["word/document.xml"]);
  const tables = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? [];
  expect(tables.length).toBeGreaterThanOrEqual(6);
  expect(tables[0]).toContain("COMMISSION");
  expect(tables[0]).toContain("02/2026");
  expect(tables[0]).toContain("pic:pic");
  expect(tables[1]).toContain("220 Nos.");
  expect(tables[1]).toContain("w:vMerge");
  const body = xml.replace(/<[^>]+>/g, "").replace(/\s/g, "");
  for (const expected of ["Onlineapplications", "SelectionProcess"])
    expect(body).toContain(expected);
  for (const expected of ["<w:u ", "<wp:anchor "])
    expect(xml).toContain(expected);
  for (const table of tables.slice(3, 5)) {
    const rows = table.match(/<w:tr>[\s\S]*?<\/w:tr>/g)!;
    expect(rows[2].match(/<w:tc>[\s\S]*?<\/w:tc>/)?.[0]).toContain(">2<");
  }
  await expect(
    page.getByTestId("word-output").locator("section.docx"),
  ).toHaveCount(12);
});
async function load(
  page: Page,
  url: string,
  kind: Parameters<typeof pdfCase>[0] | "latex" | "photos",
) {
  await page.goto(url);
  const buffer =
    kind === "photos"
      ? await readFile("tests/fixtures/docs/photos-2p.pdf")
      : kind === "latex"
        ? await readFile("tests/fixtures-resume.pdf")
        : Buffer.from(await pdfCase(kind));
  await page.getByTestId("file-input").setInputFiles({
    name: "example.pdf",
    mimeType: "application/pdf",
    buffer,
  });
}
async function download(page: Page, id = "download") {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId(id).first().click(),
  ]);
  return new Uint8Array(await readFile(await file.path()));
}
for (const kind of ["latex", "rotated", "resume", "mixed", "scan"] as const)
  test("Word " + kind, async ({ page }) => {
    if (kind === "mixed")
      await page.setViewportSize({ width: 390, height: 844 });
    await load(page, "/tools/pdf-to-word", kind);
    await expect(page.getByTestId("word-pair")).toContainText("checked");
    if (kind === "resume")
      await page.getByLabel("Conversion mode").selectOption("flow");
    if (kind === "scan")
      await page.getByLabel("Conversion mode").selectOption("ocr");
    await page.getByTestId("run").click();
    const text = {
      latex: "Agartala",
      rotated: "Rotated developer",
      resume: "Example University",
      mixed: "Engineering",
      scan: "Engineering",
    }[kind];
    await expect(page.getByTestId("word-output")).toContainText(text);
    if (kind === "resume" || kind === "mixed")
      await page
        .getByTestId("word-pair")
        .screenshot({ path: ".model-cache/" + kind + "-pair.png" });
    const xml = strFromU8(unzipSync(await download(page))["word/document.xml"]);
    expect(xml).toContain(text);
    if (kind === "mixed") expect(xml).toContain("Native heading");
    if (kind === "scan") expect(xml).not.toContain("w:drawing");
  });
test("Word form keeps anchored PNGs, merged cells and a real comparison", async ({
  page,
}) => {
  await load(page, "/tools/pdf-to-word", "form");
  await page.getByTestId("run").click();
  const output = page.getByTestId("word-output");
  await expect(output).toContainText("Department of Records");
  const parts = unzipSync(await download(page));
  const xml = strFromU8(parts["word/document.xml"]);
  expect(xml).toContain("w:gridSpan");
  expect(xml).toContain("w:vMerge");
  expect(
    Object.keys(parts).filter((s) => s.startsWith("word/media/")),
  ).toHaveLength(2);
  expect(xml).toContain('relativeFrom="page"');
  await expect(output.locator("img")).toHaveCount(2);
  await page.getByRole("button", { name: "Divider", exact: true }).click();
  await page.getByLabel("Comparison divider").fill("32");
  await page.getByRole("button", { name: "Overlay", exact: true }).click();
  await page.getByLabel("Word opacity").fill("60");
  await page.getByRole("button", { name: "Difference", exact: true }).click();
  await expect(page.getByText("Bright areas", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Side by side", exact: true }).click();
  await page
    .getByTestId("word-pair")
    .screenshot({ path: ".model-cache/fidelity/form-preview.png" });
});
test("Word visual copy previews only the exported source page", async ({
  page,
}) => {
  await load(page, "/tools/pdf-to-word", "photos");
  await page.getByLabel("Conversion mode").selectOption("visual");
  await page.getByPlaceholder("1-3, 5, 8-").fill("2");
  await page.getByTestId("run").click();
  const pair = page.getByTestId("word-pair");
  await expect(pair.getByTestId("word-output").locator("img")).toHaveCount(1);
  await expect(pair.getByAltText("Page 2").locator("..")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(pair.getByAltText("Page 1")).toHaveCount(0);
  const parts = unzipSync(await download(page));
  const xml = strFromU8(parts["word/document.xml"]);
  expect(xml.match(/<w:drawing/g)).toHaveLength(1);
  expect(xml).not.toContain("<w:t ");
  expect(parts["word/media/1.jpg"].length).toBeGreaterThan(1000);
});
for (const kind of ["structure", "photos", "latex"] as const)
  test("Compression " + kind, async ({ page }) => {
    await load(page, "/tools/compress-pdf", kind);
    if (kind === "photos") {
      await page.getByTestId("doc-preset-max").check();
      await page.getByText("Advanced preservation settings").click();
      await page.getByTestId("allow-raster").check();
    } else {
      await page.getByTestId("doc-preset-custom").check();
      await page
        .getByLabel("Target size", { exact: true })
        .fill(kind === "latex" ? "1" : "49");
      await expect(page.getByTestId("min-achievable")).toBeVisible();
    }
    await page.getByTestId("run").click();
    await expect(page.getByTestId("pdf-comparison")).toBeVisible();
    await expect(
      page.getByTestId("pdf-comparison").getByLabel("Zoom"),
    ).toBeVisible();
    await expect(
      page.getByTestId("pdf-comparison").getByAltText("Page 1"),
    ).toHaveAttribute("src", /^blob:/);
    if (kind === "photos")
      await page
        .getByTestId("pdf-comparison")
        .screenshot({ path: ".model-cache/photos-pair.png" });
    const bytes = await download(page);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(
      kind === "photos" ? 2 : 1,
    );
    console.log(
      kind,
      bytes.length,
      await page.getByTestId("result-facts").innerText(),
    );
    await expect(page.getByTestId("result-facts")).toContainText(
      String(bytes.length),
    );
    if (kind === "structure") expect(bytes.length).toBeLessThan(49 * 1024);
    if (kind === "latex")
      await expect(page.getByTestId("result")).toContainText(
        "Original unchanged",
      );
  });
for (const command of [
  "Convert this PDF to an editable Word document",
  "Convert this scanned PDF to Word using OCR",
  "Compress this PDF below 49 KB",
])
  test(command, async ({ page }) => {
    await load(
      page,
      "/assistant",
      command.includes("scanned") ? "scan" : "structure",
    );
    await page.getByTestId("command").fill(command);
    await page.getByTestId("command-run").click();
    await expect(page.getByTestId("assistant-download").first()).toBeVisible();
    const bytes = await download(page, "assistant-download");
    if (command.startsWith("Convert"))
      expect(strFromU8(unzipSync(bytes)["word/document.xml"])).toContain(
        command.includes("scanned") ? "Engineering" : "Alex Example",
      );
    else expect(bytes.length).toBeLessThan(49 * 1024);
  });
test("mobile quality estimates update after changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await load(page, "/tools/compress-pdf", "photos");
  await page.getByTestId("doc-preset-quality").check();
  await expect(page.getByTestId("estimate-kind")).toHaveText("result size");
  const estimate = page.getByTestId("estimated-size");
  const old = await estimate.innerText();
  await page.getByTestId("doc-quality").press("Home");
  await expect(estimate).not.toHaveText(old);
  await expect(page.getByTestId("estimate-kind")).toHaveText("result size");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("pdf-comparison")).toBeVisible();
  const bytes = await download(page);
  await expect(page.getByTestId("result-facts")).toContainText(
    String(bytes.length),
  );
});
test("cancel and retry", async ({ page }) => {
  await load(page, "/tools/compress-pdf", "photos");
  await page.getByTestId("run").click();
  await page.getByTestId("cancel").click();
  await page.getByTestId("doc-preset-lossless").check();
  await page.getByTestId("run").click();
  await expect(page.getByTestId("result")).toBeVisible();
});
