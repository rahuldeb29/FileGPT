import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync, strFromU8, zipSync } from "fflate";
import { hash } from "../../src/worker/rust-compression.json";

for (const [name, part] of [
  ["deck-a.pptx", "ppt/slides/slide2.xml"],
  ["report-a.docx", "word/document.xml"],
  ["sales.xlsx", "xl/worksheets/sheet1.xml"],
  ["stored.xlsx", "xl/worksheets/sheet1.xml"],
] as const) {
  test(
    "Office compression opens the package with the ZIP trial for " + name,
    async ({ page }) => {
      await page.addInitScript(() => {
        sessionStorage.setItem("filegpt.zipTrial", "rust");
        localStorage.setItem("forge.mode", "Instant");
      });
      let loads = 0;
      page.on("request", (request) => {
        if (request.url().endsWith("/rust/compression-" + hash + ".wasm"))
          loads++;
      });
      await page.goto("/");
      await page.waitForSelector("html[data-drop-ready]", {
        state: "attached",
      });
      expect(loads).toBe(0);
      const stored = name === "stored.xlsx";
      const path = "tests/fixtures/docs/" + (stored ? "sales.xlsx" : name);
      const input = unzipSync(await readFile(path));
      // The original workbook is already compact. The same editable parts
      // stored without DEFLATE exercise the smaller-download path as well.
      const source = stored
        ? Buffer.from(zipSync(input, { level: 0 }))
        : await readFile(path);
      await page.getByTestId("file-input").setInputFiles(
        stored
          ? {
              name,
              buffer: source,
              mimeType:
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            }
          : path,
      );
      await expect(page.getByTestId("doc-file-kind")).not.toContainText(
        "Checking",
      );
      const field = page.getByTestId("command");
      await field.fill('Compress @"' + name + '"');
      await field.press("Enter");
      await expect(page.getByTestId("job")).toHaveAttribute(
        "data-phase",
        "completed",
      );
      expect(loads).toBe(1);
      if (name === "sales.xlsx") {
        await expect(page.getByTestId("job")).toContainText("left unchanged");
        await expect(page.getByTestId("assistant-download")).toHaveCount(0);
        await expect(
          page.getByRole("combobox", { name: "Worksheet" }),
        ).toHaveValue("0");
        await expect(
          page.getByRole("cell", { name: "260", exact: true }),
        ).toBeVisible();
        return;
      }
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        page.getByTestId("assistant-download").click(),
      ]);
      const downloaded = await readFile(await file.path());
      expect(downloaded.byteLength).toBeLessThan(source.byteLength);
      const result = unzipSync(downloaded);
      if (stored) {
        expect(Object.keys(result).sort()).toEqual(Object.keys(input).sort());
        for (const key of Object.keys(input)) {
          expect(Buffer.from(result[key]).equals(input[key])).toBe(true);
        }
      }
      expect(strFromU8(result[part])).toBe(strFromU8(input[part]));
      expect(file.suggestedFilename().split(".").pop()).toBe(
        name.split(".").pop(),
      );
    },
  );
}
