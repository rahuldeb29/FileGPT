/**
 * Times the conversational workspace against a running production build:
 *   npx next build && npx next start -p 3200
 *   npx tsx scripts/bench-workspace.ts http://localhost:3200
 * Run it on an otherwise idle machine. Every figure is the median of the runs it lists.
 */
import { chromium, type Page } from "@playwright/test";
import { interpret } from "../src/core/language/interpret";
import { photoPdf, qaBlue, qaRed } from "../tests/qaFixtures";

const base = process.argv[2] ?? "http://localhost:3200";
const RUNS = 3;
const median = (n: number[]) =>
  [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)]!;
const ms = (n: number[]) =>
  `${Math.round(median(n))} ms (${n.map(Math.round).join(", ")})`;
const ASK =
  "Put the blue image as the second page of the PDF and the red image as page 5, then make the finished PDF less than 700 KB.";

async function ready(page: Page) {
  await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
}

async function main() {
  const [pdf, blue, red] = await Promise.all([
    photoPdf("ascii85-dct", { width: 1200, height: 800 }),
    qaBlue(),
    qaRed(),
  ]);
  const files = [
    { name: "qa-A.pdf", mimeType: "application/pdf", buffer: pdf },
    { name: "qa-blue.jpg", mimeType: "image/jpeg", buffer: blue },
    { name: "qa-red.jpg", mimeType: "image/jpeg", buffer: red },
  ];

  // Reading an instruction, in Node. The first call is separate because it includes compilation.
  const context = {
    files: [
      { id: "p", name: "qa-A.pdf", kind: "pdf" as const, pages: 4 },
      { id: "b", name: "qa-blue.jpg", kind: "jpeg" as const },
      { id: "r", name: "qa-red.jpg", kind: "jpeg" as const },
    ],
    focus: ["p", "b", "r"],
  };
  const times: number[] = [];
  for (let i = 0; i < 201; i++) {
    const t = performance.now();
    if (interpret(ASK, context).status !== "ready") throw Error("Not read.");
    times.push(performance.now() - t);
  }
  const rest = times.slice(1).sort((a, b) => a - b);
  console.log(
    `interpret: first ${times[0]!.toFixed(1)} ms, then median ${rest[100]!.toFixed(2)} ms, 95th percentile ${rest[190]!.toFixed(2)} ms`,
  );

  const browser = await chromium.launch();
  console.log("Chromium", browser.version());
  const load: number[] = [],
    scripts: number[] = [],
    identify: number[] = [],
    cold: number[] = [],
    warm: number[] = [],
    tries: number[] = [],
    blocked: number[] = [],
    heap: number[] = [];
  const heavy = new Set<string>();
  for (let run = 0; run < RUNS; run++) {
    const tab = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await tab.newPage();
    const session = await tab.newCDPSession(page);
    await session.send("Performance.enable");
    await session.send("Profiler.enable");
    await session.send("Network.enable");
    let bytes = 0;
    const types = new Map<string, string>();
    session.on("Network.responseReceived", (e) =>
      types.set(e.requestId, e.type + " " + e.response.url),
    );
    session.on("Network.loadingFinished", (e) => {
      const type = types.get(e.requestId) ?? "";
      if (type.startsWith("Script")) bytes += e.encodedDataLength;
      if (/\.(?:wasm|onnx|traineddata)/.test(type)) heavy.add(type);
    });
    await page.addInitScript(() => {
      localStorage.setItem("forge.mode", "Instant");
      const w = window as unknown as { long: number };
      w.long = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries())
          w.long = Math.max(w.long, e.duration);
      }).observe({ type: "longtask", buffered: true });
    });
    let t = performance.now();
    await page.goto(base);
    await ready(page);
    load.push(performance.now() - t);
    await page.waitForLoadState("networkidle");
    scripts.push(bytes / 1024);
    if (heavy.size)
      throw Error("Loaded before a file was added: " + [...heavy].join(", "));

    t = performance.now();
    await page.getByTestId("file-input").setInputFiles(files);
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[data-testid="doc-file-kind"]')].filter(
          (e) => !e.textContent!.includes("Checking"),
        ).length === 3,
    );
    identify.push(performance.now() - t);
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      (window as unknown as { long: number }).long = 0;
    });

    for (const list of [cold, warm]) {
      const field = page.getByTestId("command");
      await field.fill(ASK);
      await session.send("Profiler.start");
      const metrics = async () =>
        (await session.send("Performance.getMetrics")).metrics.find(
          (m) => m.name === "TaskDuration",
        )!.value;
      const startCPU = await metrics();
      let peak = 0;
      t = performance.now();
      await field.press("Enter");
      const seen = new Set<string>();
      for (;;) {
        peak = Math.max(
          peak,
          (await session.send("Runtime.getHeapUsage")).usedSize,
        );
        for (const label of await page
          .locator("[data-compression] small")
          .allInnerTexts())
          if (label.includes("Trying")) seen.add(label);
        if (
          (await field.inputValue()) === "" &&
          (await page.getByTestId("live-download").count())
        )
          break;
        if (performance.now() - t > 120_000) throw Error("Timed out.");
        await page.waitForTimeout(25);
      }
      list.push(performance.now() - t);
      const { profile } = await session.send("Profiler.stop");
      console.log(list === cold ? "cold" : "repeat", {
        pageCPUms: Math.round(((await metrics()) - startCPU) * 1000),
        sampledPageHeapMiB: Math.round(peak / 1048576),
        hot: profile.nodes
          .filter((n) => n.callFrame.functionName !== "(idle)")
          .sort((a, b) => (b.hitCount ?? 0) - (a.hitCount ?? 0))
          .slice(0, 4)
          .map((n) => [n.callFrame.functionName, n.hitCount]),
      });
      if (list === cold) {
        tries.push(seen.size);
        await field.fill("Undo");
        await field.press("Enter");
        await page.waitForTimeout(1500);
      }
    }
    blocked.push(
      await page.evaluate(() => (window as unknown as { long: number }).long),
    );
    const { usedSize } = (await session.send("Runtime.getHeapUsage")) as {
      usedSize: number;
    };
    heap.push(usedSize / 1024 / 1024);
    await tab.close();
  }
  await browser.close();
  console.log("home ready to use:", ms(load));
  console.log("scripts on first load:", Math.round(median(scripts)), "KB");
  console.log("three files identified:", ms(identify));
  console.log("two inserts + 700 KB limit, first run:", ms(cold));
  console.log("same request again after undo:", ms(warm));
  console.log("image settings tried:", tries.join(", "));
  console.log("longest main-thread task while working:", ms(blocked));
  console.log("page heap afterwards:", Math.round(median(heap)), "MB");
}
void main();
