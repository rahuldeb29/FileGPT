import { it, expect } from "vitest";
import { searchBudget, searchTargetSize } from "@/core/compress/targetSize";
import { DOC_LADDER, DOC_PRESETS, searchLevels } from "@/core/compress/levels";

it("rejects an infeasible full resolution in one probe", async () => {
  const calls: number[] = [];
  const result = await searchTargetSize(
    async (q) => {
      calls.push(q);
      return { bytes: new ArrayBuffer(0), size: q * 100 };
    },
    {
      targetBytes: 1000,
      allowResize: false,
      lossy: true,
      ...searchBudget(1000, 4000000, 30),
    },
  );
  expect(result.ok).toBe(false);
  expect(calls).toEqual([30]);
});

it("retains the best integer quality without repeated probes", async () => {
  for (const pixels of [100, 1000000]) {
    for (let q = 30; q <= 95; q++) {
      const calls = new Set<number>();
      const result = await searchTargetSize(
        async (quality) => {
          expect(calls.has(quality)).toBe(false);
          calls.add(quality);
          return { bytes: new ArrayBuffer(0), size: quality ** 2 };
        },
        {
          targetBytes: q ** 2,
          allowResize: false,
          lossy: true,
          ...searchBudget(q ** 2, pixels, 30),
        },
      );
      expect(result.ok && result.quality).toBe(q);
      expect(calls.size).toBeLessThanOrEqual(8);
    }
  }
});

it("finds each document ladder boundary with no duplicate trials", async () => {
  for (let i = 0; i < DOC_LADDER.length; i++) {
    const calls = new Set<number>();
    const result = await searchLevels(
      100 - i * 10,
      DOC_PRESETS.balanced,
      async (level) => {
        const index = DOC_LADDER.indexOf(level);
        expect(calls.has(index)).toBe(false);
        calls.add(index);
        return { bytes: new Uint8Array(100 - index * 10), images: 1 };
      },
    );
    expect(result.index).toBe(i);
    expect(calls.size).toBeLessThanOrEqual(6);
  }
});
