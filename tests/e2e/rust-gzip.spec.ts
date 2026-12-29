import { test, expect } from "@playwright/test";
import { gzipSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import { hash } from "../../src/worker/rust-compression.json";

for (const damaged of [false, true]) {
  test(
    "GZIP assistant " +
      (damaged ? "rejects bad checksums" : "exports every member byte"),
    async ({ page }) => {
      await page.addInitScript(() => {
        sessionStorage.setItem("filegpt.gzipTrial", "rust");
        localStorage.setItem("forge.mode", "Instant");
      });
      const requests: string[] = [];
      page.on("request", (r) => {
        if (r.url().includes("/rust/")) requests.push(r.url());
      });
      await page.goto("/");
      await page.waitForSelector("html[data-drop-ready]", {
        state: "attached",
      });
      const buffer = Buffer.concat([
        gzipSync("first line\n"),
        gzipSync("second line\n"),
      ]);
      if (damaged) buffer[buffer.length - 8] ^= 1;
      await page.getByTestId("file-input").setInputFiles({
        name: "notes.txt.gz",
        mimeType: "application/gzip",
        buffer,
      });
      await expect(page.getByTestId("doc-file-kind")).not.toContainText(
        "Checking",
      );
      expect(requests).toEqual([]);
      const field = page.getByTestId("command");
      await field.fill('Extract @"notes.txt.gz"');
      await field.press("Enter");
      const job = page.getByTestId("job");
      await expect(job).toHaveAttribute(
        "data-phase",
        damaged ? "failed" : "completed",
      );
      expect(requests).toHaveLength(1);
      expect(requests[0]).toContain("compression-" + hash + ".wasm");
      if (damaged) {
        await expect(page.getByTestId("assistant-download")).toHaveCount(0);
        await expect(
          page
            .getByText(/GZIP decompression or checksum validation failed/)
            .first(),
        ).toBeVisible();
      } else {
        const [file] = await Promise.all([
          page.waitForEvent("download"),
          page.getByTestId("assistant-download").click(),
        ]);
        expect(file.suggestedFilename()).toBe("notes.txt");
        expect(await readFile(await file.path(), "utf8")).toBe(
          "first line\nsecond line\n",
        );
      }
    },
  );
}
