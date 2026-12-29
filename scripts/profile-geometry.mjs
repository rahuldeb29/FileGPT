// Compare ABI-compatible release images in one Node process. The measured
// interval includes both boundary copies, excludes codecs and verification.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import sharp from "sharp";

const { hash } = JSON.parse(readFileSync("src/worker/rust-image.json"));
const paths = [...process.argv.slice(2), "public/rust/image-" + hash + ".wasm"];
const { data, info } = await sharp("tests/fixtures/docs/photo.jpg")
  .resize(1600, 1100)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const raw = { width: info.width, height: info.height, channels: 4 };
console.log(process.version, process.platform, raw);
for (const crop of [false, true]) {
  const [x, y, w, h] = crop
    ? [103, 61, 1200, 850]
    : [0, 0, raw.width, raw.height];
  const region = await sharp(data, { raw })
    .extract({ left: x, top: y, width: w, height: h })
    .raw()
    .toBuffer();
  const reference = await sharp(region, {
    raw: { width: w, height: h, channels: 4 },
  })
    .rotate(90)
    .raw()
    .toBuffer();
  for (const path of paths) {
    const wasm = readFileSync(path);
    const { exports: api } = new WebAssembly.Instance(
      new WebAssembly.Module(wasm),
    );
    assert.equal(api.abi_version(), 1);
    const times = [];
    for (let i = 0; i < 6; i++) {
      const start = performance.now();
      assert.equal(
        api.prepare(raw.width, raw.height, x, y, w, h, w, h, 3, 1, 0x1000000),
        0,
      );
      new Uint8Array(api.memory.buffer, api.input_ptr(), data.length).set(data);
      assert.equal(api.execute(), 0);
      const out = new Uint8Array(
        api.memory.buffer,
        api.output_ptr(),
        4 * w * h,
      ).slice();
      times.push(performance.now() - start);
      assert(reference.equals(out), "Rotated pixels differ from Sharp");
    }
    console.log(
      JSON.stringify({
        sha256: createHash("sha256").update(wasm).digest("hex"),
        crop,
        firstMs: times[0],
        warmMedianMs: times.slice(1).sort((a, b) => a - b)[2],
        retained: api.retained_bytes(),
        linear: api.memory.buffer.byteLength,
      }),
    );
  }
}
