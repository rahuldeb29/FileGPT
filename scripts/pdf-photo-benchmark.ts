import assert from "node:assert/strict";
import { fixture, nodePlatform } from "../tests/unit/engines-helpers";
import { runDocOp } from "@/engines/run";
import { mkdirSync, writeFileSync } from "node:fs";

async function main() {
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  async function signature(bytes: Uint8Array) {
    const doc = await pdf.getDocument({ data: bytes.slice(), verbosity: 0 })
      .promise;
    try {
      const pages = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const { width, height } = page.getViewport({ scale: 1 });
        const text = (await page.getTextContent()).items
          .map((t) => ("str" in t ? t.str : ""))
          .join("");
        const ops = await page.getOperatorList();
        assert(ops.fnArray.includes(pdf.OPS.paintImageXObject));
        assert(text.trim().length);
        pages.push({ width, height, text });
      }
      return pages;
    } finally {
      await doc.loadingTask.destroy();
    }
  }
  mkdirSync(".model-cache", { recursive: true });
  const input = fixture("photos-2p.pdf");
  const before = await signature(input.bytes);
  for (const mode of ["lossless", "balanced", "max", 20, 49, 50, 100, 200]) {
    const result = await runDocOp(
      "pdf-compress",
      [input],
      typeof mode === "number"
        ? { preset: "custom", targetKB: mode }
        : { preset: mode },
      nodePlatform,
    );
    const bytes = result.outputs[0].bytes;
    assert.equal(result.outputBytes, bytes.length);
    assert.deepEqual(await signature(bytes), before);
    if (typeof mode === "number") assert(bytes.length <= mode * 1024);
    console.log(
      mode,
      bytes.length,
      result.durationMs,
      result.facts?.Reduction,
      result.facts?.["Target met"] ?? "preset",
    );
    writeFileSync(".model-cache/photos-" + mode + ".pdf", bytes);
  }
}
void main();
