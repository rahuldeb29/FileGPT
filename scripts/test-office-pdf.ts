import { officePdf } from "../mcp/office";
import { fixture } from "../tests/unit/engines-helpers";
import { PDFDocument } from "pdf-lib";
async function test() {
  for (const name of ["sales.xlsx", "report-a.docx", "deck-a.pptx"]) {
    try {
      const out = await officePdf(fixture(name), { orientation: "landscape" });
      const doc = await PDFDocument.load(out.bytes);
      console.log(name, doc.getPageCount(), doc.getPage(0).getSize());
    } catch (e) {
      console.error(
        name,
        e instanceof Error ? e.message.slice(-300) : "export failure",
      );
      process.exitCode = 1;
    }
  }
}
void test();
