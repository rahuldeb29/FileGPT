import { describe, expect, it } from "vitest";
import {
  decodePDFRawStream,
  PDFArray,
  PDFDocument,
  PDFRawStream,
} from "pdf-lib";
import { runDocOp } from "@/engines/run";
import { ENCODINGS, photoPdf } from "../qaFixtures";
import { nodePlatform } from "./engines-helpers";

const compress = (bytes: Uint8Array, targetKB: number) =>
  runDocOp(
    "pdf-compress",
    [{ name: "photos.pdf", kind: "pdf", bytes }],
    { preset: "custom", targetKB },
    nodePlatform,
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
});
