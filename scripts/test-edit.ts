import { fixture } from "../tests/unit/engines-helpers";
import { editPdf, editable } from "../src/engines/pdfEdit";
import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import assert from "node:assert/strict";
async function test() {
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  for (const file of ["text-3p.pdf", "photos-2p.pdf", "pages-12a.pdf"]) {
    const bytes = fixture(file).bytes;
    const doc = await PDFDocument.load(bytes);
    const first = editable(doc, 0)[0];
    assert.ok(first, file);
    const output = await editPdf(bytes, [{ ...first, text: "New" }]);
    const copy = await PDFDocument.load(output);
    assert.equal(copy.getPageCount(), doc.getPageCount());
    const old = doc
      .embedStandardFont(first.font)
      .encodeText(first.text)
      .toString();
    for (const [, value] of copy.context.enumerateIndirectObjects()) {
      if (
        value instanceof PDFRawStream &&
        !value.dict.toString().includes("/Image")
      )
        assert.ok(
          !Buffer.from(decodePDFRawStream(value).decode())
            .toString()
            .includes(old),
        );
    }
    const reader = await pdf.getDocument({ data: output.slice() }).promise;
    const strings = async (i: number) =>
      (await (await reader.getPage(i)).getTextContent()).items.map((t) =>
        "str" in t ? t.str : "",
      );
    const text = await strings(1);
    assert.ok(text.includes("New") && !text.includes(first.text));
    assert.ok((await strings(2)).includes(editable(doc, 1)[0].text));
    await reader.loadingTask.destroy();
    console.log(file, "edited and verified");
  }
}
void test();
