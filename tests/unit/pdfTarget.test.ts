import { describe, expect, it } from "vitest";
import {
  decodePDFRawStream,
  PDFArray,
  PDFDocument,
  PDFRawStream,
} from "pdf-lib";
import { measureCompressLevel, runDocOp, type Platform } from "@/engines/run";
import { PDF_STRONGEST } from "@/core/compress/levels";
import { ENCODINGS, photoPdf } from "../qaFixtures";
import { nodePlatform } from "./engines-helpers";

const compress = (
  bytes: Uint8Array,
  targetKB: number,
  platform: Platform = nodePlatform,
) =>
  runDocOp(
    "pdf-compress",
    [{ name: "photos.pdf", kind: "pdf", bytes }],
    { preset: "custom", targetKB },
    platform,
  );
/** Drawing instructions of a page: its text and vectors, and where pictures go. */
function content(doc: PDFDocument, n: number) {
  const list = doc.getPage(n).node.Contents();
  return (list instanceof PDFArray ? list.asArray() : [list])
    .map((o) =>
      Buffer.from(
        decodePDFRawStream(doc.context.lookup(o) as PDFRawStream).decode(),
      ).toString("latin1"),
    )
    .join("\n");
}

describe("PDF size targets", () => {
  // Every way a real producer embeds a photo has to be something the search can shrink.
  it.each([...ENCODINGS])(
    "meets 35%% of the original for %s photos and keeps the page content",
    async (encoding) => {
      const input = new Uint8Array(await photoPdf(encoding));
      const limit = Math.floor((input.length * 0.35) / 1024);
      const result = await compress(input, limit);
      const [out] = result.outputs;
      expect(out!.bytes.length).toBeLessThanOrEqual(limit * 1024);
      expect(result.facts?.["Target met"]).toBe("Yes");
      const before = await PDFDocument.load(input),
        after = await PDFDocument.load(out!.bytes);
      expect(after.getPageCount()).toBe(before.getPageCount());
      for (let n = 0; n < before.getPageCount(); n++) {
        expect(content(after, n)).toBe(content(before, n));
        expect(after.getPage(n).getSize()).toEqual(before.getPage(n).getSize());
      }
    },
    120_000,
  );
  it("says so when a limit can't be met, and returns the smallest valid file", async () => {
    const input = new Uint8Array(await photoPdf(ENCODINGS[0]!));
    const result = await compress(input, 1);
    expect(result.facts?.["Target met"]).toBe("No");
    expect(result.outputs[0]!.bytes.length).toBeGreaterThan(1024);
    expect(result.outputs[0]!.bytes.length).toBeLessThan(input.length);
    await PDFDocument.load(result.outputs[0]!.bytes);
  }, 120_000);
  it("needs at most three full passes and doesn't waste a generous limit", async () => {
    const input = new Uint8Array(await photoPdf(ENCODINGS[0]!));
    for (const share of [0.6, 0.2]) {
      const limit = Math.floor((input.length * share) / 1024) * 1024;
      const result = await compress(input, limit / 1024);
      const size = result.outputs[0]!.bytes.length;
      expect(size).toBeLessThanOrEqual(limit);
      expect(size).toBeGreaterThan(limit * 0.75);
      expect(Number(result.facts?.Attempts)).toBeLessThanOrEqual(3);
    }
  }, 120_000);
  it("meets a limit that only the strongest level can meet", async () => {
    const input = new Uint8Array(await photoPdf(ENCODINGS[0]!));
    const file = { name: "photos.pdf", kind: "pdf" as const, bytes: input };
    const strongest = await measureCompressLevel(
      "pdf",
      file,
      PDF_STRONGEST,
      nodePlatform,
    );
    const result = await compress(input, Math.ceil(strongest.bytes / 1024) + 1);
    expect(result.facts?.["Target met"]).toBe("Yes");
  }, 120_000);
  // Limits that need gentle, medium and resized pictures. The search used to stop at 67% of them.
  it("uses at least 85% of the limit in at most two passes", async () => {
    const input = new Uint8Array(
      await photoPdf("ascii85-dct", { width: 2400, height: 1600 }),
    );
    for (const share of [0.5, 0.25, 0.1]) {
      const limit = Math.floor((input.length * share) / 1024) * 1024;
      const result = await compress(input, limit / 1024);
      const size = result.outputs[0]!.bytes.length;
      expect(size).toBeLessThanOrEqual(limit);
      expect(size).toBeGreaterThan(limit * 0.85);
      expect(Number(result.facts?.Attempts)).toBeLessThanOrEqual(2);
    }
  }, 120_000);
  // Far smaller pictures leave fewer blocks per square. The first full pass corrects the rest.
  it("samples a resized photo close to its real size", async () => {
    const doc = await PDFDocument.load(
      await photoPdf("dct", { width: 2400, height: 1600 }),
    );
    const photo = doc.context
      .enumerateIndirectObjects()
      .map(([, o]) => o)
      .find(
        (o): o is PDFRawStream =>
          o instanceof PDFRawStream && o.contents.length > 100_000,
      )!.contents;
    for (const [quality, side, error] of [
      [75, null, 0.05],
      [65, 2171, 0.1],
      [60, 1500, 0.1],
      [50, 900, 0.2],
    ] as const) {
      const real = await nodePlatform.recodeJpeg(
        photo,
        quality,
        side,
        undefined,
        true,
      );
      const guess = await nodePlatform.sampleJpeg!(
        photo,
        quality,
        side,
        undefined,
        600_000,
      );
      const ratio = guess! / real!.bytes.length;
      expect(
        Math.abs(ratio - 1),
        `quality ${quality}, side ${side}`,
      ).toBeLessThan(error);
    }
  }, 120_000);
  // The samples only choose where to look. The finished file decides.
  it.each([
    ["a quarter too small", 0.75],
    ["a quarter too big", 1.3],
    ["useless", 0],
  ])(
    "still meets the limit when the samples are %s",
    async (_, bias) => {
      const input = new Uint8Array(await photoPdf(ENCODINGS[0]!));
      const limit = Math.floor((input.length * 0.3) / 1024);
      const result = await compress(input, limit, {
        ...nodePlatform,
        sampleJpeg: async (...args) => {
          if (!bias) throw Error("No sample");
          const size = await nodePlatform.sampleJpeg!(...args);
          return size && size * bias;
        },
      });
      expect(result.facts?.["Target met"]).toBe("Yes");
      expect(result.outputs[0]!.bytes.length).toBeLessThanOrEqual(limit * 1024);
    },
    120_000,
  );
});
