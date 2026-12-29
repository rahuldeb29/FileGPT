// Run with a production server on 127.0.0.1. One tab, repeated real exports
// and Undo. CDP heap belongs to the page isolate, not its workers or GPU.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import sharp from "sharp";

const base = process.env.PROFILE_URL ?? "http://127.0.0.1:3120/";
assert.equal(new URL(base).hostname, "127.0.0.1");
const count = Number(process.argv[2] ?? 50);
assert(Number.isSafeInteger(count) && count > 0);
const commands = [
  ["Resize this image to 480x320", 480, 320, "png"],
  ["Rotate this photo 90 degrees", 640, 960, "png"],
  ["Flip this image horizontally", 960, 640, "png"],
  ["Crop this image to 480x320", 480, 320, "png"],
  ["Convert this image to WebP", 960, 640, "webp"],
];
const buffer = await sharp(
  Buffer.from(
    '<svg width="960" height="640" xmlns="http://www.w3.org/2000/svg"><rect x="130" y="41" width="620" height="484" rx="75" fill="#1454ba"/><circle cx="496" cy="326" r="113" fill="#eeb941" /></svg>',
  ),
)
  .png()
  .toBuffer();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const cdp = await page.context().newCDPSession(page);
  const results = new Map();
  let workers = 0;
  page.on("worker", () => workers++);
  const assets = new Set();
  page.on("request", (r) => assets.add(new URL(r.url()).pathname));
  await page.addInitScript(() => {
    sessionStorage.setItem("filegpt.imageTrial", "rust");
    localStorage.setItem("forge.mode", "Instant");
    window.measurements = [];
    const attached = new WeakSet();
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (...args) {
      if (!attached.has(this)) {
        attached.add(this);
        this.addEventListener("message", ({ data }) => {
          const profile = data?.result?.stats?.profile ?? data?.transforms;
          if (profile) window.measurements.push(profile);
        });
      }
      return Reflect.apply(post, this, args);
    };
  });
  await page.goto(base);
  await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
  await page.waitForLoadState("networkidle");
  const heavy = [...assets].filter((p) =>
    /\.wasm$|\/(?:mask-core|media-core|pdf-core|ocr|qpdf|models)\//.test(p),
  );
  const home = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .filter((r) => new URL(r.name).pathname.endsWith(".js"))
      .reduce(
        (s, r) => ({
          scripts: s.scripts + 1,
          encoded: s.encoded + r.encodedBodySize,
          decoded: s.decoded + r.decodedBodySize,
        }),
        { scripts: 0, encoded: 0, decoded: 0 },
      ),
  );
  console.log(JSON.stringify({ browser: browser.version(), home, heavy }));
  assert.deepEqual(heavy, []);
  await page
    .getByTestId("file-input")
    .setInputFiles({ name: "sample.png", mimeType: "image/png", buffer });
  const dims = page.getByTestId("file-dims");
  await dims
    .getByText("960×640", { exact: true })
    .or(page.getByText("960×640", { exact: true }))
    .first()
    .waitFor();
  async function sample(step) {
    const { usedSize, totalSize, backingStorageSize } = await cdp.send(
      "Runtime.getHeapUsage",
    );
    console.log(
      JSON.stringify({
        step,
        usedSize,
        totalSize,
        backingStorageSize,
        workers,
        live: page.workers().length,
      }),
    );
  }
  await sample(0);
  const times = [];
  for (let n = 0; n < count; n++) {
    const [command, w, h, format] = commands[n % commands.length];
    const field = page.getByTestId("command");
    await field.fill(command);
    const t = performance.now();
    await field.press("Enter");
    const button = page.getByTestId("assistant-download");
    await button.waitFor({ timeout: 90000 });
    times.push(Math.round(performance.now() - t));
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      button.click(),
    ]);
    const { data, info } = await sharp(readFileSync(await file.path()))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.equal(file.suggestedFilename().split(".").pop(), format);
    assert.deepEqual([info.width, info.height], [w, h]);
    assert.equal(data[4 * ((h >> 1) * w + (w >> 1)) + 3], 255);
    const digest = createHash("sha256").update(data).digest("hex");
    if (results.has(command)) assert.equal(digest, results.get(command));
    results.set(command, digest);
    await file.delete();
    await page
      .getByRole("button", { name: "Undo result", exact: true })
      .click();
    await button.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="file-dims"]')?.textContent ===
        "960×640",
    );
    if ((n + 1) % 5 === 0) await sample(n + 1);
  }
  const measures = await page.evaluate(() => window.measurements);
  const resize = measures.filter((m) => m.engine === "rust");
  const transforms = measures.reduce((sum, m) => sum + (m.rust ?? 0), 0);
  console.log(
    JSON.stringify({
      times,
      resize: resize.length,
      transforms,
      linear: Math.max(0, ...resize.map((m) => m.linear)),
      out: resize.reduce((s, m) => s + m.copiedOut, 0),
    }),
  );
  assert.equal(resize.length, Math.ceil(count / 5));
  assert.equal(
    transforms,
    Array.from({ length: count }, (_, i) => i % 5).filter(
      (i) => i >= 1 && i <= 3,
    ).length,
  );
  for (const delay of [3000, 29000]) {
    await page.waitForTimeout(delay);
    await sample(delay === 3000 ? "3s idle" : "32s idle");
  }
} finally {
  await browser.close();
}
