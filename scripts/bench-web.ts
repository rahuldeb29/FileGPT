/**
 * Measures page loads and interactions on a running production build:
 *   npx next build && npx next start -p 3200
 *   npx tsx scripts/bench-web.ts http://127.0.0.1:3200
 * Prints one JSON row per route, CPU rate and cache state. Every figure is the median of RUNS.
 * CPU throttling stands in for a slow device; it doesn't predict a particular phone.
 */
import { chromium, type Page } from "@playwright/test";

const base = process.argv[2] ?? "http://127.0.0.1:3200";
const RUNS = 3;
const ROUTES = [
  "/",
  "/assistant",
  "/tools/compress-pdf",
  "/tools/merge-pdf",
  "/tools/compress-image",
  "/mcp",
];

interface Vitals {
  lcp: number;
  cls: number;
  longest: number;
  blocking: number;
  inp: number;
}
const median = (n: number[]) =>
  [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)]!;

/** Runs in the page before any of its own scripts. Plain text, so no build helper leaks in. */
const OBSERVE = `(() => {
  const v = (window.vitals = { lcp: 0, cls: 0, longest: 0, blocking: 0, inp: 0 });
  const watch = (type, read, extra) =>
    new PerformanceObserver((list) => list.getEntries().forEach(read)).observe(
      Object.assign({ type, buffered: true }, extra));
  watch("largest-contentful-paint", (e) => { v.lcp = e.startTime; });
  watch("layout-shift", (e) => { if (!e.hadRecentInput) v.cls += e.value; });
  watch("longtask", (e) => {
    v.longest = Math.max(v.longest, e.duration);
    v.blocking += Math.max(0, e.duration - 50);
  });
  watch("event", (e) => { if (e.interactionId) v.inp = Math.max(v.inp, e.duration); },
    { durationThreshold: 16 });
})()`;
const vitals = (page: Page) =>
  page.evaluate(() => ({
    ...(window as unknown as { vitals: Vitals }).vitals,
  }));

/** Typing and the tool search: what people do before adding a file. */
async function interact(page: Page) {
  const field = page.getByTestId("command").first();
  if (await field.count()) {
    await field.click();
    await field.pressSequentially("merge these and make it under 2 mb", {
      delay: 25,
    });
  }
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(250);
  await page.keyboard.type("compress", { delay: 25 });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
}

async function main() {
  const browser = await chromium.launch();
  for (const rate of [1, 4])
    for (const route of ROUTES) {
      const rows = {
        cold: [] as Record<string, number>[],
        warm: [] as Record<string, number>[],
      };
      for (let run = 0; run < RUNS; run++) {
        const tab = await browser.newContext({
          viewport: { width: 1440, height: 900 },
        });
        await tab.addInitScript(OBSERVE);
        for (const cache of ["cold", "warm"] as const) {
          const page = await tab.newPage();
          const cdp = await tab.newCDPSession(page);
          await cdp.send("Network.enable");
          await cdp.send("Emulation.setCPUThrottlingRate", { rate });
          let scripts = 0,
            total = 0;
          const kinds = new Map<string, string>();
          cdp.on("Network.responseReceived", (e) =>
            kinds.set(e.requestId, e.type),
          );
          cdp.on("Network.loadingFinished", (e) => {
            total += e.encodedDataLength;
            if (kinds.get(e.requestId) === "Script")
              scripts += e.encodedDataLength;
          });
          await page.goto(base + route, { waitUntil: "networkidle" });
          await page.waitForTimeout(200);
          const fcp = await page.evaluate(
            () =>
              performance.getEntriesByName("first-contentful-paint")[0]
                ?.startTime ?? 0,
          );
          const loaded = await vitals(page);
          const weight = { scriptsKB: scripts / 1024, totalKB: total / 1024 };
          await interact(page);
          const after = await vitals(page);
          rows[cache].push({
            ...weight,
            fcp,
            lcp: loaded.lcp,
            cls: after.cls,
            longest: loaded.longest,
            blocking: loaded.blocking,
            inp: after.inp,
          });
          await page.close();
        }
        await tab.close();
      }
      for (const cache of ["cold", "warm"] as const) {
        const list = rows[cache];
        const row = Object.fromEntries(
          Object.keys(list[0]!).map((k) => {
            const m = median(list.map((r) => r[k]!));
            return [k, k === "cls" ? Number(m.toFixed(4)) : Math.round(m)];
          }),
        );
        console.log(JSON.stringify({ route, rate, cache, ...row }));
      }
    }
  await browser.close();
}
void main();
