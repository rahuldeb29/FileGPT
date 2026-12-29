import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { hash } from "../../src/worker/rust-compression.json";

for (const mode of ["default", "rust", "unavailable"] as const) {
  test(
    "TAR.GZ keeps the extracted file contents with " + mode,
    async ({ page }) => {
      await page.addInitScript((trial) => {
        localStorage.setItem("forge.mode", "Instant");
        if (trial) sessionStorage.setItem("filegpt.gzipTrial", "rust");
      }, mode !== "default");
      const path = "/rust/compression-" + hash + ".wasm";
      if (mode === "unavailable")
        await page.route("**" + path, (route) => route.abort());
      const requests: string[] = [];
      page.on("request", (request) => {
        if (request.url().includes("/rust/"))
          requests.push(new URL(request.url()).pathname);
      });
      await page.goto("/");
      await page.waitForSelector("html[data-drop-ready]", {
        state: "attached",
      });
      await page
        .getByTestId("file-input")
        .setInputFiles("tests/fixtures/docs/archive.tar.gz");
      await expect(page.getByTestId("doc-file-kind")).not.toContainText(
        "Checking",
      );
      expect(requests).toEqual([]);
      const command = page.getByTestId("command");
      await command.fill('Extract @"archive.tar.gz"');
      await command.press("Enter");
      await expect(page.getByTestId("job")).toHaveAttribute(
        "data-phase",
        "completed",
      );
      expect(requests).toEqual(mode === "default" ? [] : [path]);
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        page.getByTestId("assistant-download").click(),
      ]);
      expect(file.suggestedFilename()).toMatch(/inside\.txt$/);
      expect(await readFile(await file.path(), "utf8")).toBe("tar content\n");
    },
  );
}
