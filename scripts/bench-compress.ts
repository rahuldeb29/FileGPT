/**
 * Times the compression engine alone, inside the browser worker that people really use:
 *   npx next build && npx next start -p 3200
 *   npx tsx --tsconfig tsconfig.json scripts/bench-compress.ts http://127.0.0.1:3200[,<another build>] [runs] [case regex]
 * Prints one JSON row per file and request: median milliseconds from the request reaching the
 * worker to its answer, how many trials that took, the result size and the quality it kept.
 * With two addresses the builds take turns, so whatever else the machine is doing slows both.
 * Every run is a fresh page, so nothing decoded earlier is reused. Run it on an idle machine.
 */
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { photoPdf } from "../tests/qaFixtures";

const bases = (process.argv[2] ?? "http://127.0.0.1:3200").split(",");
const RUNS = Number(process.argv[3] ?? 3);
const only = new RegExp(process.argv[4] ?? "");

/** Notes when a "run" goes to a worker and when its result comes back. Plain text on purpose. */
const HOOK = `(() => {
  const jobs = (window.jobs = []);
  const Real = window.Worker;
  window.Worker = class extends Real {
    constructor(...a) {
      super(...a);
      this.addEventListener("message", (e) => {
        const d = e.data, job = jobs.find((j) => j.w === this && !j.ms);
        if (job && d && (d.type === "result" || d.type === "error")) {
          job.ms = performance.now() - job.at;
          job.facts = d.result && d.result.facts;
          job.bytes = d.result && d.result.outputs && d.result.outputs[0].bytes.length;
          job.error = d.error && d.error.message;
        }
      });
    }
    postMessage(m, t) {
      if (m && m.type === "run" && /compress/.test(m.op))
        jobs.push({ w: this, at: performance.now(), op: m.op });
      return super.postMessage(m, t);
    }
  };
})()`;

async function main() {
  const photos = await photoPdf("ascii85-dct", { width: 2400, height: 1600 });
  const files = {
    "4 photos, digital PDF": photos,
    "2 large photos, PDF": readFileSync("tests/fixtures/docs/photos-2p.pdf"),
  };
  const cases: [keyof typeof files, string][] = Object.entries(files).flatMap(
    ([name, bytes]) =>
      [0.5, 0.25, 0.1].map((share): [keyof typeof files, string] => [
        name as keyof typeof files,
        `compress to ${Math.round((bytes.length * share) / 1024)} kb`,
      ]),
  );
  const browser = await chromium.launch();
  for (const [name, ask] of cases.filter((c) => only.test(c.join(" ")))) {
    const taken = bases.map(
      () =>
        [] as { ms: number; bytes: number; facts: Record<string, string> }[],
    );
    for (let i = 0; i < RUNS * bases.length; i++) {
      const base = bases[i % bases.length]!;
      const runs = taken[i % bases.length]!;
      const page = await (await browser.newContext()).newPage();
      await page.addInitScript(HOOK);
      await page.goto(base);
      await page.waitForSelector("html[data-drop-ready]", {
        state: "attached",
      });
      await page.locator('input[type="file"]').first().setInputFiles({
        name: "bench.pdf",
        mimeType: "application/pdf",
        buffer: files[name],
      });
      await page
        .getByText(/\d+ pages?/)
        .first()
        .waitFor();
      const field = page.getByTestId("command").first();
      await field.fill(ask);
      await field.press("Enter");
      await page.waitForFunction("window.jobs.some((j) => j.ms)", null, {
        timeout: 120_000,
      });
      runs.push(
        (await page.evaluate(
          "(({ ms, bytes, facts, error }) => ({ ms, bytes, facts, error }))(window.jobs.find((j) => j.ms))",
        )) as (typeof runs)[number],
      );
      await page.context().close();
    }
    for (const [n, runs] of taken.entries()) {
      const ms = runs.map((r) => Math.round(r.ms)).sort((a, b) => a - b);
      const { facts, bytes } = runs[0]!;
      console.log(
        JSON.stringify({
          ...(bases.length > 1 && { build: bases[n] }),
          file: name,
          fromKB: Math.round(files[name].length / 1024),
          ask,
          ms: ms[Math.floor(ms.length / 2)],
          runs: ms,
          trials: facts?.Attempts,
          kb: bytes && Math.round(bytes / 102.4) / 10,
          met: facts?.["Target met"],
          quality: facts?.Quality,
          side: facts?.["Image side limit"],
        }),
      );
    }
  }
  await browser.close();
}
void main();
