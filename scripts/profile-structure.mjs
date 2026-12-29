// Compare identical RGBA frames. All codecs and the independent render stay local.
// Pass an optional path to a screenshot for another workload.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import {
  initSync,
  optimise_raw,
} from "@jsquash/oxipng/codec/pkg/squoosh_oxipng.js";
import jpeg, { init as initJpeg } from "@jsquash/jpeg/encode.js";
import webp, { init as initWebp } from "@jsquash/webp/encode.js";
import { simd } from "wasm-feature-detect";

const { hash } = JSON.parse(readFileSync("src/worker/rust-structure.json"));
const engine = readFileSync("public/rust/structure-" + hash + ".wasm");
const kernel = new WebAssembly.Module(engine);
const codec = (path) => readFileSync("node_modules/@jsquash/" + path + ".wasm");
initSync(codec("oxipng/codec/pkg/squoosh_oxipng_bg"));
await initJpeg(new WebAssembly.Module(codec("jpeg/codec/enc/mozjpeg_enc")));
await initWebp(
  new WebAssembly.Module(
    codec("webp/codec/enc/webp_enc" + ((await simd()) ? "_simd" : "")),
  ),
);
const elapsed = (start) => +(performance.now() - start).toFixed(2);
const rgba = (image) =>
  image
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
const graphic = (body) =>
  sharp(
    Buffer.from(
      '<svg width="960" height="640" xmlns="http://www.w3.org/2000/svg">' +
        body +
        "</svg>",
    ),
  );
function pixels(width, height, fn) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      data.writeUInt32BE(fn(x, y) >>> 0, (y * width + x) * 4);
  return sharp(data, { raw: { width, height, channels: 4 } });
}
let seed = 57;
const workloads = {
  logo: sharp("public/filegpt-logo.webp"),
  diagram: graphic(
    '<rect width="960" height="640" fill="white"/><path stroke="#167059" stroke-width="8" d="M80 320H880"/><path fill="#167059" d="M40 200h200v240H40zM400 200h160v240H400zM720 200h200v240H720z"/>',
  ),
  illustration: graphic(
    '<circle cx="270" cy="280" r="220" fill="#e67019"/><circle cx="580" cy="340" r="250" fill="#0372af" opacity=".65"/>',
  ),
  pattern: pixels(960, 640, (x, y) =>
    ((x >> 3) + (y >> 3)) % 2 ? 0x255da7ff : 0xffccb4ff,
  ),
  weave: pixels(
    160,
    100,
    (x, y) => (((((x >> 3) + (y >> 2)) % 15) * 1304217 + 3900304) << 8) | 255,
  ),
  gradient: pixels(
    1024,
    512,
    (x) => (Math.round((x * 255) / 1023) << 24) | 0x003878ff,
  ),
  plane: pixels(
    1024,
    512,
    (x, y) =>
      (Math.round((x * 255) / 1023) << 24) |
      (Math.round((y * 255) / 511) << 16) |
      0x0078ff,
  ),
  photo: sharp("tests/fixtures/docs/photo.jpg"),
  noise: pixels(
    640,
    480,
    () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) | 255,
  ),
};
if (process.argv[2]) workloads.screenshot = sharp(process.argv[2]);

// Block SSIM on luma, population moments, non-overlapping 8 by 8 windows.
function fidelity(a, b, width, height) {
  assert.equal(a.length, b.length);
  let max = 0,
    changed = 0,
    score = 0,
    blocks = 0;
  for (let top = 0; top < height; top += 8)
    for (let left = 0; left < width; left += 8) {
      let n = 0,
        s = 0,
        t = 0,
        ss = 0,
        tt = 0,
        st = 0;
      for (let y = top; y < Math.min(height, top + 8); y++)
        for (let x = left; x < Math.min(width, left + 8); x++) {
          const i = 4 * (y * width + x);
          if (a.readUInt32LE(i) !== b.readUInt32LE(i)) changed++;
          for (let c = 0; c < 4; c++)
            max = Math.max(max, Math.abs(a[i + c] - b[i + c]));
          const luma = (v) =>
            (77 * v[i] + 150 * v[i + 1] + 29 * v[i + 2]) / 256;
          const p = luma(a),
            q = luma(b);
          s += p;
          t += q;
          ss += p * p;
          tt += q * q;
          st += p * q;
          n++;
        }
      s /= n;
      t /= n;
      score +=
        ((2 * s * t + 6.5025) * (2 * (st / n - s * t) + 58.5225)) /
        ((s * s + t * t + 6.5025) *
          (ss / n - s * s + tt / n - t * t + 58.5225));
      blocks++;
    }
  return { changed, max, ssim: +(score / blocks).toFixed(6) };
}
for (const [name, source] of Object.entries(workloads)) {
  const {
    data: input,
    info: { width, height },
  } = await rgba(source);
  const image = { width, height, data: new Uint8ClampedArray(input) };
  const old = optimise_raw(image.data, width, height, 2, false, true);
  const oldDiff = fidelity(input, (await rgba(sharp(old))).data, width, height);
  const start = performance.now();
  const png = Buffer.from(
    optimise_raw(image.data, width, height, 2, false, false),
  );
  const pngMs = elapsed(start);
  const before = performance.now();
  const api = new WebAssembly.Instance(kernel).exports;
  assert.equal(api.prepare(width, height), 0);
  new Uint8Array(api.memory.buffer, api.input_ptr(), input.length).set(input);
  function run(op, limit = 524288, error = 0) {
    const ok = api.execute(op, limit, error);
    assert.notEqual(ok, -1);
    return ok
      ? Buffer.from(
          new Uint8Array(api.memory.buffer, api.output_ptr(), api.output_len()),
        )
      : undefined;
  }
  const indexed = run(1, png.length);
  const linear = api.memory.buffer.byteLength;
  let best = png;
  if (indexed) {
    assert(indexed.length < png.length);
    assert((await rgba(sharp(indexed))).data.equals(input));
    best = indexed;
  }
  const extraMs = elapsed(before);
  const check = await rgba(sharp(best));
  assert.equal(check.info.width, width);
  assert.equal(check.info.height, height);
  assert(check.data.equals(input));
  const web = Buffer.from(await webp(image, { lossless: 1, quality: 82 }));
  const webDiff = fidelity(input, (await rgba(sharp(web))).data, width, height);
  const opaque = await sharp(input, { raw: { width, height, channels: 4 } })
    .flatten({ background: "white" })
    .ensureAlpha()
    .raw()
    .toBuffer();
  const jpg = Buffer.from(
    await jpeg(
      { ...image, data: new Uint8ClampedArray(opaque) },
      { quality: 85 },
    ),
  );
  const jpegQuality = fidelity(
    opaque,
    (await rgba(sharp(jpg))).data,
    width,
    height,
  );
  const svg = run(2);
  let vector;
  if (svg) {
    const raster = await rgba(sharp(svg));
    const exact =
      raster.info.width === width &&
      raster.info.height === height &&
      raster.data.equals(input);
    vector = {
      bytes: svg.length,
      exact,
      smaller:
        exact &&
        svg.length <
          Math.min(best.length, webDiff.changed ? Infinity : web.length),
    };
  }
  const residual = [];
  for (const error of [0, 2]) {
    const began = performance.now();
    const packet = run(3, 0, error);
    const encodeMs = elapsed(began);
    const read = performance.now();
    const decoded = run(4, 0, error);
    const decodeMs = elapsed(read);
    const quality = fidelity(input, decoded, width, height);
    assert(quality.max <= error);
    for (let i = 3; i < input.length; i += 4)
      assert.equal(decoded[i], input[i]);
    residual.push({
      error,
      packet: packet.length,
      includingDecoder: packet.length + engine.length,
      encodeMs,
      decodeMs,
      ...quality,
    });
  }
  console.log(
    JSON.stringify({
      name,
      width,
      height,
      prior: old.length,
      oldDiff,
      png: png.length,
      pngMs,
      selected: best.length,
      extraMs,
      linear,
      webp: web.length,
      webDiff,
      jpeg: jpg.length,
      jpegQuality,
      vector,
      residual,
    }),
  );
}
