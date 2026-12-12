import { describe, expect, it } from "vitest";
import type { DetectedFile } from "@/core/contracts/file";
import { OPERATION_IDS } from "@/core/contracts/operation";
import {
  compactParams,
  initialParams,
  isFieldVisible,
} from "@/core/registry/defaults";
import { computeResize, convertJpeg } from "@/core/registry/operations";
import {
  OperationRegistry,
  createDefaultRegistry,
  registry,
} from "@/core/registry/registry";

const file: DetectedFile = {
  name: "p.jpg",
  size: 200 * 1024,
  format: "jpeg",
  mime: "image/jpeg",
  label: "JPEG",
  width: 1600,
  height: 900,
  warnings: [],
};

describe("registry", () => {
  it("registers every built-in operation exactly once", () => {
    expect(
      registry
        .list()
        .map((o) => o.id)
        .sort(),
    ).toEqual([...OPERATION_IDS].sort());
  });

  it("rejects duplicate registration", () => {
    const r = new OperationRegistry().register(convertJpeg as never);
    expect(() => r.register(convertJpeg as never)).toThrow(
      /already registered/,
    );
  });

  it("lists operations for a format", () => {
    expect(createDefaultRegistry().forFormat("png")).toHaveLength(5);
  });

  it("every field refers to a key of its schema", () => {
    for (const op of registry.list()) {
      const keys = Object.keys(initialParams(op, file));
      for (const f of op.fields)
        expect(keys, `${op.id}.${f.name}`).toContain(f.name);
    }
  });

  it("initial params are valid for every operation", () => {
    for (const op of registry.list()) {
      const parsed = op.params.safeParse(
        compactParams(initialParams(op, file)),
      );
      expect(parsed.success, op.id).toBe(true);
    }
  });
});

describe("parseParams", () => {
  it("applies schema defaults and resolves the output format", () => {
    const r = registry.parseParams("convert-webp", "png", {});
    expect(r.ok && r.params).toEqual({ quality: 82, lossless: false });
    expect(r.ok && r.output).toBe("webp");
  });

  it("resolves 'same' to the input format", () => {
    const r = registry.parseParams("resize", "png", { width: 10 });
    expect(r.ok && r.output).toBe("png");
    const r2 = registry.parseParams("compress-target", "webp", {
      targetKB: 10,
      format: "jpeg",
    });
    expect(r2.ok && r2.output).toBe("jpeg");
  });

  it.each([
    ["convert-jpeg", { quality: 0 }, "quality"],
    ["convert-jpeg", { quality: 101 }, "quality"],
    ["convert-jpeg", { quality: 50.5 }, "quality"],
    ["convert-jpeg", { background: "red" }, "background"],
    ["resize", {}, "width"],
    ["resize", { mode: "exact", width: 10 }, "width"],
    ["resize", { width: 0 }, "width"],
    ["resize", { width: 20000 }, "width"],
    ["compress-target", {}, "targetKB"],
    ["compress-target", { targetKB: 0 }, "targetKB"],
  ] as const)("%s rejects %j", (id, params, field) => {
    const r = registry.parseParams(id, "jpeg", params);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("INVALID_PARAMS");
    expect(r.error.details?.field).toBe(field);
  });

  it("rejects unknown operations", () => {
    const r = registry.parseParams("explode", "jpeg", {});
    expect(!r.ok && r.error.code).toBe("UNKNOWN_OPERATION");
  });

  it("rejects operations that don't accept the input format", () => {
    const r = new OperationRegistry().register({
      ...convertJpeg,
      accepts: ["png"],
    } as never);
    const res = r.parseParams("convert-jpeg", "webp", {});
    expect(!res.ok && res.error.code).toBe("OPERATION_NOT_APPLICABLE");
  });
});

describe("computeResize", () => {
  const src = { width: 1600, height: 900 };
  it("fit by width keeps aspect", () =>
    expect(computeResize(src, { mode: "fit", width: 800 })).toEqual({
      width: 800,
      height: 450,
    }));
  it("fit by height keeps aspect", () =>
    expect(computeResize(src, { mode: "fit", height: 300 })).toEqual({
      width: 533,
      height: 300,
    }));
  it("fit inside a box", () =>
    expect(
      computeResize(src, { mode: "fit", width: 500, height: 500 }),
    ).toEqual({ width: 500, height: 281 }));
  it("fit inside a tall box", () =>
    expect(
      computeResize(src, { mode: "fit", width: 1600, height: 450 }),
    ).toEqual({ width: 800, height: 450 }));
  it("exact ignores aspect", () =>
    expect(
      computeResize(src, { mode: "exact", width: 100, height: 100 }),
    ).toEqual({ width: 100, height: 100 }));
  it("never returns zero", () =>
    expect(
      computeResize({ width: 5000, height: 2 }, { mode: "fit", width: 10 }),
    ).toEqual({ width: 10, height: 1 }));
  it("upscales when asked", () =>
    expect(
      computeResize({ width: 10, height: 5 }, { mode: "fit", width: 40 }),
    ).toEqual({ width: 40, height: 20 }));
  it("no dims returns source", () =>
    expect(computeResize(src, { mode: "fit" })).toEqual(src));
});

describe("form helpers", () => {
  it("compactParams drops empty values", () => {
    expect(
      compactParams({ a: 1, b: undefined, c: "", d: Number.NaN, e: false }),
    ).toEqual({ a: 1, e: false });
  });
  it("isFieldVisible honours showWhen", () => {
    expect(isFieldVisible(undefined, {})).toBe(true);
    expect(
      isFieldVisible({ field: "lossless", in: [false] }, { lossless: false }),
    ).toBe(true);
    expect(
      isFieldVisible({ field: "lossless", in: [false] }, { lossless: true }),
    ).toBe(false);
  });
  it("compress default target is half the input size", () => {
    const op = registry.get("compress-target")!;
    expect(initialParams(op, file).targetKB).toBe(100);
  });
});
