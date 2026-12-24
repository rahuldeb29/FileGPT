/**
 * How long files take to be identified and shown after they are added, and what the page is busy
 * with meanwhile. Usage: tsx scripts/bench-open.ts <baseURL> [runs]
 */
import { chromium } from "@playwright/test";
import path from "node:path";

const base = process.argv[2] ?? "http://localhost:3200";
const runs = Number(process.argv[3] ?? 5);
const at = (p: string) => path.join("tests/fixtures", p);
const sets: [string, string[]][] = [
  ["one 5-page PDF", ["docs/text-5p.pdf"]],
  ["photo PDF", ["docs/photos-2p.pdf"]],
  [
    "two PDFs and an image",
    ["docs/text-5p.pdf", "photo.jpg", "docs/text-3p.pdf"],
  ],
];
const middle = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;

async function main() {
  const browser = await chromium.launch();
  for (const [name, files] of sets) {
    const known: number[] = [],
      shown: number[] = [],
      busy: number[] = [];
    for (let i = 0; i < runs; i++) {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
      });
      // tsx names functions through a helper that the page doesn't have.
      await page.addInitScript("globalThis.__name = (f) => f");
      await page.goto(base, { waitUntil: "load" });
      await page.waitForSelector("html[data-drop-ready]", {
        state: "attached",
      });
      await page.waitForTimeout(400);
      await page.evaluate(() => {
        const w = window as unknown as Record<string, number>;
        w.longest = 0;
        new PerformanceObserver((l) => {
          for (const e of l.getEntries())
            w.longest = Math.max(w.longest!, e.duration);
        }).observe({ type: "longtask" });
        document.addEventListener(
          "change",
          () => {
            w.t0 ??= performance.now();
            const look = () => {
              if (!w.known && document.querySelector("[data-testid^=tool-pdf]"))
                w.known = performance.now() - w.t0!;
              if (document.querySelector(".rendered-page canvas")) {
                w.shown = performance.now() - w.t0!;
                return;
              }
              requestAnimationFrame(look);
            };
            look();
          },
          { capture: true, once: true },
        );
      });
      await page.getByTestId("file-input").first().setInputFiles(files.map(at));
      await page.waitForFunction(
        () => (window as unknown as Record<string, number>).shown,
        null,
        { timeout: 15000 },
      );
      const r = await page.evaluate(() => {
        const w = window as unknown as Record<string, number>;
        return [w.known ?? 0, w.shown!, w.longest!];
      });
      known.push(r[0]!);
      shown.push(r[1]!);
      busy.push(r[2]!);
      await page.close();
    }
    console.log(
      JSON.stringify({
        name,
        suggestionsMs: Math.round(middle(known)),
        pageShownMs: Math.round(middle(shown)),
        worstShownMs: Math.round(Math.max(...shown)),
        longestTaskMs: Math.round(middle(busy)),
      }),
    );
  }
  await browser.close();
}
void main();
