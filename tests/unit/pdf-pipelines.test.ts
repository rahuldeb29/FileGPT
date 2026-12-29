import { beforeAll, describe, test, expect } from "vitest";
import { PDFDocument, PDFName } from "pdf-lib";
import { nodePlatform } from "../../mcp/platform";
import { runDocOp } from "@/engines/run";
import { pdfCase } from "../pdfCases";
import { inventory } from "@/engines/pdfAnalysis";
import { parseCommand } from "@/core/assistant";
test("signed documents block structural rewriting", async () => {
  const doc = await PDFDocument.load(await pdfCase("resume"));
  doc.catalog.set(
    PDFName.of("Perms"),
    doc.context.obj({ Type: "Sig", ByteRange: [0, 20, 40, 10] }),
  );
  const bytes = await doc.save();
  await expect(
    runDocOp(
      "pdf-compress",
      [{ name: "signed.pdf", bytes, kind: "pdf" }],
      {},
      nodePlatform,
    ),
  ).rejects.toMatchObject({
    error: { message: expect.stringMatching(/signature/) },
  });
});
describe("nested PDF", () => {
  let bytes: Uint8Array;
  beforeAll(async () => {
    // Fixture synthesis includes SVG rasterization, PNG encoding and embedding.
    bytes = await pdfCase("nested");
  });
  test("Flate pixels inside Form XObjects can be recoded", async () => {
    const d = await PDFDocument.load(bytes);
    const info = inventory(d, bytes);
    expect(info.sizes.forms).toBeGreaterThan(0);
    expect(info.sizes.images).toBeGreaterThan(0);
    const r = await runDocOp(
      "pdf-compress",
      [{ name: "nested.pdf", bytes, kind: "pdf" }],
      { preset: "quality", quality: 30, maxDim: 400 },
      nodePlatform,
    );
    expect(r.facts?.["Images re-encoded"]).toBe("1 / 1");
  });
});
test("assistant commands map to preservation defaults", () => {
  expect(
    parseCommand(
      "Compress this resume below 100 KB without losing selectable text",
    ),
  ).toEqual([{ op: "compress", targetKB: 100 }]);
  expect(
    parseCommand("Convert this document to Word and preserve its formatting"),
  ).toEqual([{ op: "word" }]);
  expect(
    parseCommand(
      "Compress this PDF as much as possible while preserving readability",
    ),
  ).toEqual([{ op: "compress", level: "strong" }]);
});
