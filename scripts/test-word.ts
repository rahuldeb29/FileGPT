import { fixture } from "../tests/unit/engines-helpers";
import { pdfWord } from "@/engines/pdfWord";
import { validateOutputs } from "@/engines/run";
import { readPkg, getXml } from "@/engines/ooxml";
import assert from "node:assert/strict";
async function test() {
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  for (const name of ["text-3p.pdf", "photos-2p.pdf"]) {
    const input = fixture(name);
    const doc = await pdf.getDocument({ data: input.bytes.slice() }).promise;
    const file = await pdfWord(
      input,
      doc,
      [0, 1],
      () => {},
      new AbortController().signal,
    );
    await validateOutputs("pdf-to-word", { outputs: [file], notes: [] });
    const pkg = readPkg(file.bytes, file.name);
    const xml = getXml(pkg, "word/document.xml")!;
    assert.ok(xml.includes("page 2") && xml.includes("<w:br"));
    if (name.startsWith("photos")) assert.ok(pkg.has("word/media/1.jpg"));
    console.log(name, "editable DOCX passed");
    await doc.loadingTask.destroy();
  }
}
void test();
