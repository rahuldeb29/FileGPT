import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { hash } from "@/worker/rust-image.json";
import { resizeWorkPixels } from "@/lib/imageTrial";

it("reserves both axes of a resize, including scratch for mixed scales", () => {
  expect(
    resizeWorkPixels(100, 2000, { mode: "exact", width: 3000, height: 100 }),
  ).toBe(6_000_000);
  expect(resizeWorkPixels(100, 200, { width: 200 })).toBe(80_000);
  expect(resizeWorkPixels(400, 200, { width: 100 })).toBe(80_000);
});

function kernel() {
  const binary = readFileSync("public/rust/image-" + hash + ".wasm");
  const wasm = new WebAssembly.Instance(new WebAssembly.Module(binary));
  return wasm.exports as unknown as {
    memory: WebAssembly.Memory;
    prepare(...params: number[]): number;
    execute(): number;
    input_ptr(): number;
    output_ptr(): number;
    retained_bytes(): number;
  };
}

it("checks ordered crop, mirror, rotation and matte across the compiled boundary", () => {
  const k = kernel();
  expect(k.prepare(3, 2, 1, 0, 2, 2, 2, 2, 3, 5, 0xffffff)).toBe(0);
  new Uint8Array(k.memory.buffer, k.input_ptr(), 24).set(
    [0, 1, 2, 3, 4, 5].flatMap((n) => [n, 0, 0, n === 1 ? 0 : 255]),
  );
  expect(k.execute()).toBe(0);
  expect(k.input_ptr()).toBe(0);
  expect([...new Uint8Array(k.memory.buffer, k.output_ptr(), 16)]).toEqual([
    5, 0, 0, 255, 2, 0, 0, 255, 4, 0, 0, 255, 255, 255, 255, 255,
  ]);
  expect(k.execute()).not.toBe(0);
  expect(k.output_ptr()).toBe(0);
});

it("invalidates a pending lease on malformed plans before allocating", () => {
  const k = kernel();
  const valid = [3, 2, 0, 0, 3, 2, 2, 1, 3, 0, 0x1000000];
  const before = k.memory.buffer.byteLength;
  let seed = 13;
  for (let i = 0; i < 1000; i++) {
    expect(k.prepare(...valid)).toBe(0);
    const plan = valid.slice();
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    plan[i % plan.length] = seed | 0x80000000;
    expect(k.prepare(...plan)).not.toBe(0);
    expect(k.input_ptr()).toBe(0);
    expect(k.execute()).not.toBe(0);
  }
  expect(k.memory.buffer.byteLength).toBeLessThanOrEqual(before + 131072);
});

it("plateaus after warm-up across 100 WASM resizes without leaking earlier pixels", () => {
  const k = kernel();
  let warm = 0;
  for (let i = 0; i < 100; i++) {
    expect(
      k.prepare(480, 360, 0, 0, 480, 360, 320, 240, i % 4, 0, 0x1000000),
    ).toBe(0);
    const pixels = new Uint32Array(k.memory.buffer, k.input_ptr(), 480 * 360);
    pixels.fill(0xff000000 | i);
    expect(k.execute()).toBe(0);
    const out = new Uint8Array(k.memory.buffer, k.output_ptr(), 320 * 240 * 4);
    expect(Math.abs(out[0]! - i)).toBeLessThanOrEqual(1);
    expect(out.at(-1)).toBe(255);
    if (i === 9) warm = k.memory.buffer.byteLength;
    if (i >= 10) expect(k.memory.buffer.byteLength).toBe(warm);
  }
  expect(warm).toBeLessThan(8 * 1024 * 1024);
  console.log({ warm, scratch: k.retained_bytes() });
});
