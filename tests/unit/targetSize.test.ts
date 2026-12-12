import { describe, expect, it, vi } from "vitest";
import {
  searchTargetSize,
  type SearchEncoder,
} from "@/core/compress/targetSize";

/** Synthetic encoder: size grows with quality and with pixel count (scale²). */
function fakeEncoder(
  bytesAtQ100Scale1: number,
  floor = 0,
): SearchEncoder & { calls: [number, number][] } {
  const calls: [number, number][] = [];
  const fn = (async (q: number, s: number) => {
    calls.push([q, s]);
    const size = Math.round(
      floor + bytesAtQ100Scale1 * (0.1 + 0.9 * (q / 100) ** 2) * s * s,
    );
    return { bytes: new ArrayBuffer(size), size };
  }) as SearchEncoder & { calls: [number, number][] };
  fn.calls = calls;
  return fn;
}

describe("searchTargetSize — lossy", () => {
  it("returns the highest quality under the target", async () => {
    const enc = fakeEncoder(100_000);
    const r = await searchTargetSize(enc, {
      targetBytes: 50_000,
      lossy: true,
      allowResize: true,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.size).toBeLessThanOrEqual(50_000);
    expect(r.scale).toBe(1);
    // q=71 → 100000*(0.1+0.9*0.5041)=55369 > 50000; q=67 fits.
    const next = await enc(r.quality + 1, 1);
    expect(next.size).toBeGreaterThan(50_000);
    expect(r.attempts).toBeLessThanOrEqual(8);
  });

  it("returns max quality when everything fits", async () => {
    const r = await searchTargetSize(fakeEncoder(1000), {
      targetBytes: 50_000,
      lossy: true,
      allowResize: true,
    });
    expect(r.ok && r.quality).toBe(95);
  });

  it("downscales when min quality is still too big", async () => {
    const enc = fakeEncoder(1_000_000);
    const r = await searchTargetSize(enc, {
      targetBytes: 50_000,
      lossy: true,
      allowResize: true,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.scale).toBeLessThan(1);
    expect(r.size).toBeLessThanOrEqual(50_000);
  });

  it("fails with the closest result when resizing is not allowed", async () => {
    const r = await searchTargetSize(fakeEncoder(1_000_000), {
      targetBytes: 50_000,
      lossy: true,
      allowResize: false,
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.closest.quality).toBe(30);
    expect(r.closest.scale).toBe(1);
    expect(r.closest.size).toBeGreaterThan(50_000);
  });

  it("fails when a fixed overhead makes the target impossible", async () => {
    const r = await searchTargetSize(fakeEncoder(100_000, 60_000), {
      targetBytes: 50_000,
      lossy: true,
      allowResize: true,
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.attempts).toBeGreaterThan(8);
  });

  it("stops before going under minScale", async () => {
    const enc = fakeEncoder(10_000_000, 0);
    const r = await searchTargetSize(enc, {
      targetBytes: 10,
      lossy: true,
      allowResize: true,
      minScale: 0.5,
    });
    expect(r.ok).toBe(false);
    for (const [, s] of enc.calls) expect(s).toBeGreaterThanOrEqual(0.5);
  });

  it("reports progress for every attempt", async () => {
    const onAttempt = vi.fn();
    const r = await searchTargetSize(fakeEncoder(100_000), {
      targetBytes: 50_000,
      lossy: true,
      allowResize: true,
      onAttempt,
    });
    expect(onAttempt).toHaveBeenCalledTimes(r.attempts);
  });
});

describe("searchTargetSize — lossless", () => {
  it("encodes once when it fits", async () => {
    const enc = fakeEncoder(10_000);
    const r = await searchTargetSize(enc, {
      targetBytes: 50_000,
      lossy: false,
      allowResize: true,
    });
    expect(r.ok && r.quality).toBe(100);
    expect(enc.calls).toHaveLength(1);
  });

  it("shrinks dimensions to fit", async () => {
    const r = await searchTargetSize(fakeEncoder(500_000), {
      targetBytes: 50_000,
      lossy: false,
      allowResize: true,
    });
    expect(r.ok).toBe(true);
    expect(r.ok && r.scale).toBeLessThan(0.5);
  });

  it("fails without resize", async () => {
    const r = await searchTargetSize(fakeEncoder(500_000), {
      targetBytes: 50_000,
      lossy: false,
      allowResize: false,
    });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.attempts).toBe(1);
  });
});
