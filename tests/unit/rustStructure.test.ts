import { readFileSync } from "node:fs";
import sharp from "sharp";
import { expect, it } from "vitest";
import { hash } from "@/worker/rust-structure.json";
import { candidate, type Structure } from "@/worker/rustStructure";

const moduleBytes = readFileSync("public/rust/structure-" + hash + ".wasm");
const wasm = new WebAssembly.Module(moduleBytes);

function frame(w: number, h: number, pixel: (i: number) => number[]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(pixel(i), 4 * i);
  return { width: w, height: h, data, colorSpace: "srgb" } satisfies ImageData;
}

it("decodes all four indexed depths independently with odd widths, alpha and hidden RGB", async () => {
  const api = new WebAssembly.Instance(wasm).exports as unknown as Structure;
  for (const [n, bits] of [
    [2, 1],
    [4, 2],
    [15, 4],
    [256, 8],
  ]) {
    const image = frame(257, 19, (i) => [i % n, 31, 99, ((i % n) * 37) % 256]);
    const png = candidate(api, image, "png", 100000)!;
    expect(png[24]).toBe(bits);
    expect(png[25]).toBe(3);
    expect(candidate(api, image, "png", png.length)).toBeUndefined();
    const decoded = await sharp(png).ensureAlpha().raw().toBuffer();
    expect(decoded.equals(Buffer.from(image.data))).toBe(true);
  }
  expect(
    candidate(
      api,
      frame(257, 1, (i) => [i & 255, i >> 8, 0, 255]),
      "png",
      1e5,
    ),
  ).toBeUndefined();
  expect(api.output_len()).toBe(0);
});

it("renders repeated colour ramps exactly and leaves independent outputs usable across calls", async () => {
  const api = new WebAssembly.Instance(wasm).exports as unknown as Structure;
  const image = frame(8, 4, (i) => [(i % 4) * 85, 0, 0, 255]);
  const svg = candidate(api, image, "svg", 4096)!;
  expect(api.execute(3, 0, 0)).toBe(1);
  expect(api.execute(4, 0, 0)).toBe(1);
  expect(
    Buffer.from(api.memory.buffer, api.output_ptr(), api.output_len()).equals(
      Buffer.from(image.data),
    ),
  ).toBe(true);
  const decoded = await sharp(svg).ensureAlpha().raw().toBuffer();
  expect(decoded.equals(Buffer.from(image.data))).toBe(true);
  expect(api.prepare(0, 1)).not.toBe(0);
  expect(api.output_len()).toBe(0);
});
