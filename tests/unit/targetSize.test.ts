import { describe, expect, it, vi } from "vitest";
import { mosaic, sampleCell, trimSquares } from "@/core/compress/estimate";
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

describe("searchTargetSize with samples", () => {
  const targets = [22_000, 37_000, 50_000, 71_000, 88_000];
  it.each(targets)(
    "finds the same quality for %i in a few encodes",
    async (targetBytes) => {
      const opts = { targetBytes, lossy: true, allowResize: true };
      const plain = await searchTargetSize(fakeEncoder(100_000), opts);
      const enc = fakeEncoder(100_000);
      // Samples that are 18% off and bend a little with quality.
      const guided = await searchTargetSize(enc, {
        ...opts,
        sampler: (s) => async (q) =>
          100_000 * (0.1 + 0.9 * (q / 100) ** 2) * s * s * (0.82 + q / 5000),
      });
      expect(guided.ok && plain.ok && guided.quality).toBe(
        plain.ok && plain.quality,
      );
      expect(guided.attempts).toBeLessThanOrEqual(3);
    },
  );

  it("never lowers the resolution on the word of a sample", async () => {
    const enc = fakeEncoder(100_000);
    const r = await searchTargetSize(enc, {
      targetBytes: 30_000,
      lossy: true,
      allowResize: true,
      sampler: () => async (q) => 400_000 * (0.1 + 0.9 * (q / 100) ** 2),
    });
    expect(r.ok && r.scale).toBe(1);
    expect(r.ok && r.size).toBeLessThanOrEqual(30_000);
    expect(r.ok && r.quality).toBeGreaterThan(40);
  });

  it("reports the real smallest size on a miss", async () => {
    const r = await searchTargetSize(fakeEncoder(1_000_000), {
      targetBytes: 50_000,
      lossy: true,
      allowResize: false,
      sampler: () => async () => 10,
    });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.closest.size).toBe(181_000);
  });
});

describe("mosaic", () => {
  it("takes whole blocks from all over the image", () => {
    const width = 2048,
      height = 1536;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        data[4 * (y * width + x)] = x / 8;
        data[4 * (y * width + x) + 1] = y / 8;
      }
    const m = mosaic({ data, width, height }, 400_000)!;
    expect(m.width * m.height).toBeLessThan(600_000);
    const seen = new Set<string>();
    for (let y = 0; y < m.height; y += 128)
      for (let x = 0; x < m.width; x += 128) {
        const i = 4 * (y * m.width + x);
        seen.add(m.data[i] + "," + m.data[i + 1]);
        expect(m.data[i]! % 16).toBe(0);
        expect(m.data[i + 1]! % 16).toBe(0);
      }
    expect(seen.size).toBe((m.width / 128) * (m.height / 128));
    expect(mosaic({ data, width: 100, height: 100 }, 400_000)).toBeNull();
  });
});

describe("sampleCell", () => {
  it("keeps every square on whole codec blocks at any scale", () => {
    for (let scale = 0.13; scale < 1; scale += 0.01) {
      const { from, to } = sampleCell(scale, 64)!;
      expect(from).toBeLessThanOrEqual(64);
      expect(to % 8).toBe(0);
      expect(Math.abs(to / from / scale - 1)).toBeLessThan(0.03);
    }
    expect(sampleCell(1, 64)).toEqual({ from: 64, to: 64 });
    expect(sampleCell(0.1, 64)).toBeNull();
  });
  it("packs the middle of each square without gaps", () => {
    const width = 128,
      height = 128,
      data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        data[4 * (y * width + x)] = x;
        data[4 * (y * width + x) + 1] = y;
      }
    const cut = trimSquares({ data, width, height }, 40, 64);
    expect([cut.width, cut.height]).toEqual([80, 80]);
    const at = (x: number, y: number) =>
      [...cut.data.subarray(4 * (y * 80 + x))].slice(0, 2);
    expect(at(0, 0)).toEqual([12, 12]);
    expect(at(39, 39)).toEqual([51, 51]);
    expect(at(40, 0)).toEqual([76, 12]);
    expect(at(79, 79)).toEqual([115, 115]);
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
