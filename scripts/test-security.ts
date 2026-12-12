import { securePdf } from "@/engines/security";
import { fixture } from "../tests/unit/engines-helpers";
import { qpdf } from "../mcp/qpdf";
import assert from "node:assert/strict";
async function verify() {
  const input = fixture("text-3p.pdf");
  const {
    outputs: [locked],
  } = await securePdf(
    "pdf-protect",
    input,
    { password: "SamplePass!", print: false },
    qpdf,
  );
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const open = (password?: string) =>
    pdf.getDocument({ data: locked.bytes.slice(), password }).promise;
  await assert.rejects(open(), { name: "PasswordException" });
  const reader = await open("SamplePass!");
  assert.equal(reader.numPages, 3);
  assert.ok(!(await reader.getPermissions())?.has(pdf.PermissionFlag.PRINT));
  await reader.loadingTask.destroy();
  await assert.rejects(
    securePdf("pdf-unlock", locked, { password: "bad" }, qpdf),
    /Incorrect password/,
  );
  const {
    outputs: [plain],
  } = await securePdf("pdf-unlock", locked, { password: "SamplePass!" }, qpdf);
  const result = await pdf.getDocument({ data: plain.bytes.slice() }).promise;
  assert.equal(result.numPages, 3);
  await result.loadingTask.destroy();
  console.log(
    "PDF.js verified encryption, permissions, wrong password and unlock",
  );
}
void verify();
