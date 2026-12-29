import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { hash } from "@/worker/rust-image.json";
import { resizeWorkPixels } from "@/lib/imageTrial";
import { sourceRegion } from "@/worker/rustImage";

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

it("crops the rotated preview across every quarter turn and flip", () => {
  for (const angle of [Infinity, NaN, -90, 45, 360]) {
    expect(() => sourceRegion(9, 6, angle, "none")).toThrow(RangeError);
  }
  // Independent forward reference: flip the full source, turn, then crop.
  const pixels = Array.from({ length: 6 }, (_, y) =>
    Array.from({ length: 9 }, (_, x) => y * 9 + x),
  );
  const bytes = Uint8Array.from(pixels.flat().flatMap((n) => [n, 0, 0, 255]));
  for (const flip of ["none", "horizontal", "vertical"] as const) {
    let frame = pixels.map((row) => row.slice());
    if (flip === "horizontal") frame.forEach((row) => row.reverse());
    if (flip === "vertical") frame.reverse();
    for (const turn of [0, 90, 180, 270]) {
      const crop = { left: 1, top: 2, width: 4, height: 3 };
      const area = sourceRegion(9, 6, turn, flip, crop);
      const k = kernel();
      expect(
        k.prepare(
          9,
          6,
          area.left,
          area.top,
          area.width,
          area.height,
          area.width,
          area.height,
          3,
          area.flags,
          0x1000000,
        ),
      ).toBe(0);
      new Uint8Array(k.memory.buffer, k.input_ptr(), bytes.length).set(bytes);
      expect(k.execute()).toBe(0);
      const result = new Uint8Array(k.memory.buffer, k.output_ptr(), 48);
      expect([...result.filter((_, i) => i % 4 === 0)]).toEqual(
        frame.slice(2, 5).flatMap((row) => row.slice(1, 5)),
      );
      expect(k.retained_bytes()).toBe(bytes.length + result.length);
      frame = frame[0]!.map((_, i) => frame.map((row) => row[i]!).reverse());
    }
  }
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
