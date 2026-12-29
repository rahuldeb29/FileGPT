// Isolate U²-Net preparation and matte, including the WASM boundary copies.
// No model, network, Canvas or encoder in these kernel timings.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const { hash } = JSON.parse(readFileSync("src/worker/rust-mask.json"));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const assets = new Map([
    ["/", ["text/html", "<title>Mask profile</title>"]],
    ["/mask.js", ["text/javascript", readFileSync("public/mask-core/mask.js")]],
    [
      "/rust/mask-" + hash + ".wasm",
      ["application/wasm", readFileSync("public/rust/mask-" + hash + ".wasm")],
    ],
  ]);
  await page.route("**/*", (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    return asset
      ? route.fulfill({ contentType: asset[0], body: asset[1] })
      : route.abort();
  });
  await page.goto("http://127.0.0.1/");
  console.log(browser.version(), hash);
  console.log(
    await page.evaluate(async () => {
      const js = await import("/mask.js");
      const t0 = performance.now();
      const { instance } = await WebAssembly.instantiateStreaming(
        fetch(js.maskAsset),
      );
      const rust = js.maskWorkspace(instance);
      const setup = performance.now() - t0,
        linear = instance.exports.memory.buffer.byteLength;
      const rgba = new Uint8ClampedArray(320 * 320 * 4);
      const raw = Float32Array.from(
        { length: 320 * 320 },
        (_, i) => (i % 347) / 346,
      );
      const times = { js: [], rust: [] };
      for (let n = 0; n < 100; n++) {
        for (let j = 0; j < rgba.length; j++) rgba[j] = (j * 13 + n) & 255;
        raw[n] = n / 100;
        const results = [];
        for (const key of n % 2 ? ["js", "rust"] : ["rust", "js"]) {
          const engine = key === "js" ? js : rust;
          const start = performance.now();
          const planes = engine.normalize(rgba);
          const pre = performance.now();
          const check = planes.slice();
          const mid = performance.now();
          const matte = engine.matte(raw, [1, 1.5, 2][n % 3]);
          const end = performance.now();
          times[key].push(pre - start + end - mid);
          results.push([check, matte]);
        }
        for (let j = 0; j < 2; j++)
          if (!results[0][j].every((v, i) => v === results[1][j][i]))
            throw Error("Pixel mismatch");
        if (instance.exports.memory.buffer.byteLength !== linear)
          throw Error("Growing heap");
      }
      const stats = (a) => {
        const warm = a.slice(1).sort((x, y) => x - y);
        return { first: a[0], median: warm[49], p95: warm[94] };
      };
      return { setup, linear, js: stats(times.js), rust: stats(times.rust) };
    }),
  );
} finally {
  await browser.close();
}
