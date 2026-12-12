import { describe, expect, it } from "vitest";
import {
  JobFailure,
  isJobError,
  jobError,
  toJobError,
} from "@/core/contracts/job";
import { isWorkerRequest, isWorkerResponse } from "@/core/contracts/protocol";
import { formatBytes } from "@/core/limits";
import { baseName, outputFileName } from "@/core/naming";
import { validateOutput, withCheck } from "@/core/validate/validateOutput";
import { makeImage } from "./helpers";

describe("validateOutput", () => {
  it("passes a correct output", async () => {
    const data = await makeImage("webp", 64, 32);
    const r = validateOutput(data, {
      format: "webp",
      width: 64,
      height: 32,
      maxBytes: data.length,
    });
    expect(r.ok).toBe(true);
    expect(r.checks.map((c) => c.name)).toEqual([
      "Not empty",
      "Format signature",
      "Dimensions",
      "Within target size",
    ]);
  });

  it("fails on wrong format", async () => {
    const data = await makeImage("png", 10, 10);
    const r = validateOutput(data, { format: "jpeg", width: 10, height: 10 });
    expect(r.ok).toBe(false);
    expect(r.checks.find((c) => c.name === "Format signature")?.detail).toMatch(
      /Expected JPEG, found PNG/,
    );
  });

  it("fails on wrong dimensions", async () => {
    const data = await makeImage("jpeg", 10, 12);
    const r = validateOutput(data, { format: "jpeg", width: 10, height: 10 });
    expect(r.ok).toBe(false);
  });

  it("fails over budget", async () => {
    const data = await makeImage("jpeg", 10, 10);
    expect(validateOutput(data, { format: "jpeg", maxBytes: 10 }).ok).toBe(
      false,
    );
  });

  it("fails on empty output", () => {
    expect(validateOutput(new Uint8Array(), { format: "png" }).ok).toBe(false);
  });

  it("checks header readability when dimensions are not specified", async () => {
    const data = await makeImage("png", 3, 4);
    expect(
      validateOutput(data, { format: "png" }).checks.find(
        (c) => c.name === "Header readable",
      )?.passed,
    ).toBe(true);
  });

  it("withCheck recomputes ok", async () => {
    const data = await makeImage("png", 3, 4);
    const r = withCheck(validateOutput(data, { format: "png" }), {
      name: "Decodes",
      passed: false,
      detail: "",
    });
    expect(r.ok).toBe(false);
  });
});

describe("naming", () => {
  it.each([
    ["photo.jpg", "convert-webp", "webp", "photo.webp"],
    ["photo.final.PNG", "convert-jpeg", "jpeg", "photo.final.jpg"],
    ["photo.jpg", "resize", "jpeg", "photo-800x600.jpg"],
    ["photo.webp", "compress-target", "webp", "photo-compressed.webp"],
    ["noext", "convert-png", "png", "noext.png"],
  ] as const)("%s + %s → %s", (input, op, fmt, expected) => {
    expect(outputFileName(input, op, fmt, { width: 800, height: 600 })).toBe(
      expected,
    );
  });

  it("sanitises unsafe characters and empty stems", () => {
    expect(baseName('a<b>:"c?.png')).toBe("a_b___c_");
    expect(baseName(".png")).toBe(".png");
    expect(baseName("   .jpg")).toBe("image");
  });
});

describe("contracts", () => {
  it("toJobError unwraps JobFailure and wraps unknown errors", () => {
    const e = jobError("CANCELLED", "c");
    expect(toJobError(new JobFailure(e))).toBe(e);
    expect(toJobError(e)).toBe(e);
    expect(toJobError(new Error("boom"))).toMatchObject({
      code: "INTERNAL",
      message: expect.stringMatching(/boom/),
    });
    expect(toJobError("str").code).toBe("INTERNAL");
  });

  it("isJobError rejects unknown codes", () => {
    expect(isJobError({ code: "NOPE", message: "x" })).toBe(false);
    expect(isJobError(null)).toBe(false);
  });

  it("protocol guards check version, type and id", () => {
    expect(
      isWorkerResponse({ v: 1, type: "progress", id: "a", progress: {} }),
    ).toBe(true);
    expect(isWorkerResponse({ v: 2, type: "progress", id: "a" })).toBe(false);
    expect(isWorkerResponse({ v: 1, type: "other", id: "a" })).toBe(false);
    expect(isWorkerResponse("x")).toBe(false);
    expect(isWorkerRequest({ v: 1, type: "run", id: "a", job: {} })).toBe(true);
    expect(isWorkerRequest({ v: 1, type: "run", id: "a" })).toBe(false);
    expect(isWorkerRequest(null)).toBe(false);
  });

  it("formatBytes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(200 * 1024)).toBe("200 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.00 MB");
    expect(formatBytes(30 * 1024 * 1024)).toBe("30.0 MB");
    expect(formatBytes(-1)).toBe("—");
  });
});
