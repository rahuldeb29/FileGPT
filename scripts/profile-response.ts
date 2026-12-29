/** Measure the actual status element and worker messages without changing the application. */
import { chromium } from "playwright";
import sharp from "sharp";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

async function profile() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on("pageerror", (err) => console.error(err.message));
    // Pass literal browser JS so the TypeScript runner cannot inject helpers.
    await page.addInitScript({
      content: `(() => {
      localStorage.setItem("forge.mode", "Instant");
      const times = {};
      Object.assign(window, { times });
      const stamp = (key) => {
        times[key] ??= performance.now();
      };
      const NativeWorker = window.Worker;
      window.Worker = class extends NativeWorker {
        constructor(url, options) {
          super(url, options);
          if (options?.name !== "filegpt-processing") return;
          stamp("constructed");
          this.addEventListener("message", ({ data }) => {
            stamp(data.progress?.stage ?? data.type);
          });
        }
      };
      document.addEventListener(
        "keydown",
        (e) => {
          if (e.key !== "Enter") return;
          for (const k of Object.keys(times)) delete times[k];
          stamp("submit");
          const check = () => {
            const status = document.querySelector(
              '[data-testid="job"] [role="status"]',
            );
            if (status?.getClientRects().length) stamp("statusFrame");
            else if (performance.now() - times.submit < 10000)
              requestAnimationFrame(check);
          };
          requestAnimationFrame(check);
        },
        true,
      );
    })();`,
    });
    await page.goto(process.argv[2] ?? "http://127.0.0.1:3120/");
    await page.locator("html[data-drop-ready]").waitFor({ state: "attached" });
    const name = "2023-03-28 (6).png";
    const buffer = await readFile("tests/fixtures/alpha.png");
    const original = await sharp(buffer).metadata();
    const t = performance.now();
    await page
      .getByTestId("file-input")
      .setInputFiles({ name, buffer, mimeType: "image/png" });
    await page.getByTestId("file-dims").waitFor();
    console.log("upload to visible dimensions", performance.now() - t);
    for (let run = 0; run < 3; run++) {
      const download = page.getByTestId("assistant-download");
      if (run) {
        await page
          .getByRole("button", { name: "Undo result", exact: true })
          .click();
        await download.waitFor({ state: "hidden" });
      }
      const command = page.getByTestId("command");
      await command.fill('@"' + name + '" convert it to webp');
      await command.press("Enter");
      await download.waitFor();
      const elapsed = await page.evaluate(() => {
        const { times } = window as unknown as {
          times: Record<string, number>;
        };
        return Object.fromEntries(
          Object.entries({ ...times, downloadVisible: performance.now() }).map(
            ([k, v]) => [k, Math.round(v - times.submit)],
          ),
        );
      });
      assert(Number.isFinite(elapsed.statusFrame), JSON.stringify(elapsed));
      const start = performance.now();
      const [d] = await Promise.all([
        page.waitForEvent("download"),
        download.evaluate((el: HTMLElement) => el.click()),
      ]);
      const bytes = await readFile(await d.path());
      const downloadMs = performance.now() - start;
      const { info } = await sharp(bytes)
        .raw()
        .toBuffer({ resolveWithObject: true });
      assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
      assert.deepEqual(
        [info.width, info.height],
        [original.width, original.height],
      );
      console.log(JSON.stringify({ run, elapsed, downloadMs }));
    }
  } finally {
    await browser.close();
  }
}
void profile();
