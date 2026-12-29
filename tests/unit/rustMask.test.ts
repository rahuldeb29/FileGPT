import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { hash } from "@/worker/rust-mask.json";
import { maskWorkspace, matte, normalize } from "@/engines/mask";

it("rounds at half alpha and clamps both edges without mutating predictions", () => {
  const raw = Float32Array.of(0, 0.25, 0.5, 0.75, 1);
  expect(Array.from(matte(raw, 1))).toEqual([0, 64, 128, 191, 255]);
  expect(Array.from(matte(raw, 2))).toEqual([0, 0, 128, 255, 255]);
  expect(Array.from(raw)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  expect(() => matte(Float32Array.of(1, NaN), 2)).toThrow("No distinct foreground");
});

const pixels = 320 * 320;
function kernel() {
  const instance = new WebAssembly.Instance(
    new WebAssembly.Module(readFileSync("public/rust/mask-" + hash + ".wasm")),
  );
  return {
    api: maskWorkspace(instance),
    memory: instance.exports.memory as WebAssembly.Memory,
  };
}

it("matches every normalized float and matte byte and keeps output independent", () => {
  const { api } = kernel();
  const rgba = Uint8ClampedArray.from(
    { length: pixels * 4 },
    (_, i) => (i * 29 + (i >> 2)) % 256,
  );
  const scores = Float32Array.from(
    { length: pixels },
    (_, i) => ((i * 19) % 131) / 130,
  );
  const expected = normalize(rgba);
  const actualPlanes = api.normalize(rgba);
  expect(actualPlanes.byteLength).toBe(expected.byteLength);
  expect(
    Buffer.from(
      actualPlanes.buffer,
      actualPlanes.byteOffset,
      actualPlanes.byteLength,
    ).equals(Buffer.from(expected.buffer)),
  ).toBe(true);
  for (const edge of [1, 1.5, 2]) {
    const actual = api.matte(scores, edge);
    api.normalize(rgba);
    expect(Buffer.from(actual).equals(matte(scores, edge))).toBe(true);
  }
});

it("reacquires detached pixel and tensor views after memory growth", () => {
  const { api, memory } = kernel();
  const rgba = new Uint8Array(pixels * 4).fill(175);
  const scores = Float32Array.from({ length: pixels }, (_, i) => (i % 13) / 12);
  api.normalize(rgba);
  memory.grow(1);
  expect(Buffer.from(api.matte(scores, 1.5)).equals(matte(scores, 1.5))).toBe(
    true,
  );
  expect(api.normalize(rgba)[0]).toBe(normalize(rgba)[0]);
});

it("rejects malformed predictions and reuses fixed buffers across 100 frames", () => {
  const { api, memory } = kernel();
  const before = memory.buffer.byteLength;
  const rgba = new Uint8Array(pixels * 4);
  const scores = new Float32Array(pixels);
  expect(() => api.normalize(rgba.subarray(1))).toThrow();
  expect(() => api.matte(scores.subarray(1), 1)).toThrow();
  expect(() => api.matte(scores, 2)).toThrow();
  scores[0] = NaN;
  expect(() => api.matte(scores, 1)).toThrow();
  scores[0] = 1;
  expect(() => api.matte(scores, 4)).toThrow();
  for (let i = 0; i < 100; i++) {
    rgba.fill(i);
    api.normalize(rgba);
    scores[1] = i / 100;
    expect(api.matte(scores, 1)[1]).toBe(Math.round(scores[1]! * 255));
    expect(memory.buffer.byteLength).toBe(before);
  }
});
