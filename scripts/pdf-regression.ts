import { pdfCase } from "../tests/pdfCases";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { nodePlatform } from "../mcp/platform";
import { runDocOp } from "@/engines/run";
import { pdfWord } from "@/engines/pdfWord";
import { analyzePage } from "@/engines/pdfAnalysis";
import { readPkg, getXml } from "@/engines/ooxml";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
async function main() {
  mkdirSync(".model-cache", { recursive: true });
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const sample = await PDFDocument.create();
  for (let i = 0; i < 2; i++) {
    const p = sample.addPage([612, 792]);
    p.drawText("Engineering", { x: 40, y: 760, size: 11 });
    p.drawText("Member " + (i + 1), { x: 40, y: 680, size: 16 });
    p.drawLine({
      start: { x: 40, y: 674 },
      end: { x: 560, y: 674 },
      thickness: 1,
    });
    p.drawText("Internal report", { x: 40, y: 28, size: 10 });
  }
  const data = await sample.save();
  const reader = await pdf.getDocument({ data: data.slice(), verbosity: 0 })
    .promise;
  const result = await pdfWord(
    { name: "repeated.pdf", bytes: data },
    reader,
    [0, 1],
    () => {},
    new AbortController().signal,
  );
  const parts = readPkg(result.bytes, result.name);
  assert(getXml(parts, "word/header.xml")?.includes("Engineering"));
  assert(getXml(parts, "word/footer.xml")?.includes("Internal report"));
  assert(getXml(parts, "word/document.xml")?.includes("w:pBdr"));
  writeFileSync(".model-cache/repeated-verified.docx", result.bytes);
  await reader.loadingTask.destroy();
  for (const kind of [
    "latex",
    "rotated",
    "resume",
    "structure",
    "scan",
    "mixed",
    "nested",
  ] as const) {
    const bytes =
      kind === "latex"
        ? new Uint8Array(readFileSync("tests/fixtures-resume.pdf"))
        : await pdfCase(kind);
    const input = { kind: "pdf" as const, name: kind + ".pdf", bytes };
    const reader = await pdf.getDocument({ data: bytes.slice(), verbosity: 0 })
      .promise;
    const a = await analyzePage(bytes, reader, 0);
    console.log(kind, a.kind, a.runs.length, a.forms, a.images.length);
    if (kind === "rotated")
      assert(
        !a.runs.some(
          (r) => r.matrix && Math.abs(r.matrix[1]) <= 0.01 && r.matrix[0] > 0,
        ),
      );
    if (kind === "nested") assert(a.forms && a.kind === "scan");
    if (["scan", "mixed", "nested"].includes(kind)) {
      assert(a.images.length);
      await reader.loadingTask.destroy();
      continue;
    }
    const out = await pdfWord(
      input,
      reader,
      [0],
      () => {},
      new AbortController().signal,
    );
    const xml = getXml(readPkg(out.bytes, out.name), "word/document.xml")!;
    writeFileSync(".model-cache/" + kind + "-verified.docx", out.bytes);
    if (kind === "resume")
      for (const s of [
        "Alex Example",
        "Education",
        "Example University",
        "Skills",
        "TypeScript",
        "<w:b/>",
        "<w:i/>",
        "w:tab",
        "w:hyperlink",
        "w:numPr",
        "w:tbl",
      ])
        assert(xml.includes(s), s);
    if (kind === "latex")
      assert(xml.includes("Agartala") && xml.includes("Latin Modern Roman"));
    if (kind === "rotated") assert(xml.includes("Rotated developer"));
    await reader.loadingTask.destroy();
    if (kind !== "structure" && kind !== "latex") continue;
    console.log(
      "original",
      bytes.length,
      "old",
      Math.min(
        bytes.length,
        (
          await (
            await PDFDocument.load(bytes, { updateMetadata: false })
          ).save()
        ).length,
      ),
    );
    for (const mode of ["lossless", "balanced", "max", 20, 49, 50, 100, 200]) {
      const r = await runDocOp(
        "pdf-compress",
        [input],
        typeof mode === "number"
          ? { preset: "custom", targetKB: mode }
          : { preset: mode },
        nodePlatform,
      );
      const check = await pdf.getDocument({
        data: r.outputs[0].bytes.slice(),
        verbosity: 0,
      }).promise;
      const b = await analyzePage(r.outputs[0].bytes, check, 0);
      assert.deepEqual(
        b.runs.map((t) => t.text),
        a.runs.map((t) => t.text),
      );
      assert.equal(b.width, a.width);
      assert.equal(b.height, a.height);
      if (kind === "structure") {
        assert(r.outputBytes < 20000);
        assert(b.runs.some((t) => t.url));
        assert(
          (await PDFDocument.load(r.outputs[0].bytes))
            .getForm()
            .getField("example"),
        );
      }
      console.log(
        mode,
        r.outputBytes,
        r.durationMs,
        r.facts?.Strategy,
        r.facts?.Reduction,
        r.facts?.["Target met"],
      );
      await check.loadingTask.destroy();
    }
  }
}
void main();
