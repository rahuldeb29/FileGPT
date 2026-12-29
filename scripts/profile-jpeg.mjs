// Isolate the JPEG stage on exactly the same resampled RGBA bytes. All
// browser routes, including the independent Sharp checks, stay in memory.
import { chromium } from "playwright";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import sharp from "sharp";

const { hash } = JSON.parse(readFileSync("src/worker/rust-image.json"));
const bundle = await build({
  stdin: {
    contents:
      'export {resizeRust} from "./src/worker/rustImage"; export {encode} from "./src/worker/codecs"',
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: "esm",
  write: false,
});
const assets = new Map([
  ["/", ["text/html", "<title>JPEG probe</title>"]],
  [
    "/worker.js",
    ["text/javascript", Buffer.from(bundle.outputFiles[0].contents)],
  ],
  [
    "/rust/image-" + hash + ".wasm",
    ["application/wasm", readFileSync("public/rust/image-" + hash + ".wasm")],
  ],
  [
    "/mozjpeg_enc.wasm",
    [
      "application/wasm",
      readFileSync("node_modules/@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm"),
    ],
  ],
]);

// Five different inputs at each of four sizes. One high-detail texture,
// two photographs, a text page and translucent geometric artwork.
for (const width of [480, 640, 960, 1600]) {
  const height = (width * 3) / 4;
  const noise = Buffer.alloc(3 * width * height);
  let seed = width;
  for (let i = 0; i < noise.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    noise[i] = seed >>> 24;
  }
  const photo = sharp("tests/fixtures/docs/photo.jpg").resize(width, height);
  const svg = (body) =>
    sharp(
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480" width="' +
          width +
          '" height="' +
          height +
          '">' +
          body +
          "</svg>",
      ),
    );
  const lines = Array.from(
    { length: 21 },
    (_, i) =>
      '<text x="26" y="' +
      (28 + i * 21) +
      '" font-size="16">Report ' +
      i +
      " / FileGPT 2026 • 07:15 • 56 KB</text>",
  ).join("");
  for (const [kind, image] of Object.entries({
    noise: sharp(noise, { raw: { width, height, channels: 3 } }),
    photo: photo.clone(),
    grey: photo.clone().greyscale(),
    text: svg('<rect width="640" height="480" fill="white"/>' + lines),
    alpha: svg(
      '<circle cx="180" cy="220" r="142" fill="#235ee4" opacity="0.6"/><rect x="230" y="80" width="300" height="220" fill="#e57224" opacity="0.7"/>',
    ),
  }))
    assets.set("/input/" + kind + width, [
      "image/png",
      await image.png().toBuffer(),
    ]);
}

const refs = new Map();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route("**/*", async (route) => {
    const req = route.request();
    const key = new URL(req.url()).pathname;
    if (key.startsWith("/inspect/")) {
      const [, , name, mode] = key.split("/");
      const bytes = req.postDataBuffer();
      if (mode === "raw") {
        assert.equal(bytes.length, 320 * 240 * 4);
        refs.set(name, bytes);
        return route.fulfill({ body: "ok" });
      }
      const jpeg = sharp(bytes);
      const meta = await jpeg.metadata();
      assert.deepEqual(
        [meta.format, meta.width, meta.height],
        ["jpeg", 320, 240],
      );
      if (mode !== "browser")
        assert.equal(!!meta.isProgressive, mode === "progressive");
      const decoded = await jpeg.ensureAlpha().raw().toBuffer();
      const ref = refs.get(name);
      assert.equal(decoded.length, ref.length);
      let sse = 0;
      for (let i = 0; i < decoded.length; i++)
        if (i % 4 !== 3) sse += (ref[i] - decoded[i]) ** 2;
      // Mean local luminance SSIM in 8x8 windows (population moments).
      let sum = 0;
      const luma = (buf, i) =>
        0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
      for (let y = 0; y < 240; y += 8)
        for (let x = 0; x < 320; x += 8) {
          let a = 0,
            b = 0,
            aa = 0,
            bb = 0,
            ab = 0;
          for (let k = 0; k < 64; k++) {
            const at = 4 * ((y + (k >> 3)) * 320 + x + (k & 7));
            const u = luma(ref, at),
              v = luma(decoded, at);
            a += u;
            b += v;
            aa += u * u;
            bb += v * v;
            ab += u * v;
          }
          a /= 64;
          b /= 64;
          const c1 = 2.55 ** 2,
            c2 = 7.65 ** 2;
          sum +=
            ((2 * a * b + c1) * (2 * (ab / 64 - a * b) + c2)) /
            ((a * a + b * b + c1) * ((aa + bb) / 64 - a * a - b * b + c2));
        }
      return route.fulfill({
        json: { size: bytes.length, sse, ssim: sum / 1200 },
      });
    }
    const entry = assets.get(key);
    if (!entry) return route.abort();
    return route.fulfill({ contentType: entry[0], body: entry[1] });
  });
  await page.goto("http://127.0.0.1/");
  const paths = [...assets.keys()].filter((p) => p.startsWith("/input/"));
  const results = await page.evaluate(async (paths) => {
    const { resizeRust, encode } = await import("/worker.js");
    const rows = [];
    const options = {
      progressive: {},
      sequential: { sequential: true },
      browser: { effort: "fast" },
    };
    for (const [i, path] of paths.entries()) {
      const name = path.split("/").at(-1);
      const inspect = (mode, body) =>
        fetch("/inspect/" + name + "/" + mode, { method: "POST", body });
      const source = await createImageBitmap(await (await fetch(path)).blob());
      const result = await resizeRust(source, 320, 240, "#ffffff");
      source.close();
      if (!result) throw Error("Unexpected image fallback");
      const image = result.image;
      await inspect("raw", image.data);
      const modes = Object.keys(options);
      // Rotate order between inputs. Each codec sees exactly the same pixels.
      for (let j = 0; j < modes.length; j++) {
        const mode = modes[(i + j) % modes.length];
        const start = performance.now();
        const bytes = await encode(image, "jpeg", {
          quality: 85,
          ...options[mode],
        });
        const elapsed = performance.now() - start;
        rows.push({
          name,
          mode,
          elapsed,
          ...(await (await inspect(mode, bytes)).json()),
        });
      }
      result.release();
    }
    return rows;
  }, paths);
  assert.equal(results.length, 60);
  console.log(browser.version(), hash);
  for (const mode of ["progressive", "sequential", "browser"]) {
    const rows = results.filter((r) => r.mode === mode);
    const sum = (field) => rows.reduce((n, r) => n + r[field], 0);
    const warm = rows
      .slice(1)
      .map((r) => r.elapsed)
      .sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        mode,
        count: rows.length,
        firstMs: rows[0].elapsed,
        warmMedianMs: warm[9],
        totalMs: sum("elapsed"),
        bytes: sum("size"),
        lumaSSIM: sum("ssim") / rows.length,
        rgbPSNR:
          10 *
          Math.log10((255 ** 2 * 3 * 320 * 240 * rows.length) / sum("sse")),
      }),
    );
  }
} finally {
  await browser.close();
}
