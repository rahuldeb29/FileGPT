import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { zipSync, strToU8 } from "fflate";
import { hash } from "../../src/worker/rust-compression.json";

for (const mode of ["rust", "unavailable", "corrupt"] as const) {
  test("ZIP extraction through the assistant " + mode, async ({page}) => {
    await page.addInitScript(() => {
      localStorage.setItem("forge.mode", "Instant");
      sessionStorage.setItem("filegpt.zipTrial","rust");
    });
    const path = "/rust/compression-" + hash + ".wasm";
    if (mode === "unavailable") await page.route("**"+path, r => r.abort());
    const text = "local data\n".repeat(48);
    const archive = zipSync({"résumé.txt": strToU8(text),"../skip.txt": strToU8("skip")});
    if (mode === "corrupt") archive[14] ^= 1; // mismatched local CRC
    let loads = 0;
    page.on("request", r => { if (r.url().endsWith(path)) loads++; });
    await page.goto("/");
    await page.waitForSelector("html[data-drop-ready]", {state:"attached"});
    await page.getByTestId("file-input").setInputFiles({name:"reports.zip",mimeType:"application/zip",buffer:Buffer.from(archive)});
    await expect(page.getByTestId("doc-file-kind")).not.toContainText("Checking");
    expect(loads).toBe(0);
    const command = page.getByTestId("command");
    await command.fill('Extract @"reports.zip"');
    await command.press("Enter");
    await expect(page.getByTestId("job")).toHaveAttribute("data-phase",mode === "corrupt" ? "failed" : "completed");
    expect(loads).toBe(1);
    const button = page.getByTestId("assistant-download");
    if (mode === "corrupt") {
      await expect(button).toHaveCount(0);
      return;
    }
    await expect(button).toHaveCount(1);
    const [file] = await Promise.all([page.waitForEvent("download"),button.click()]);
    expect(file.suggestedFilename()).toMatch(/résumé\.txt$/);
    expect(await readFile(await file.path(),"utf8")).toBe(text);
  });
}
