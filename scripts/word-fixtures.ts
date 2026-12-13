import { pdfCase } from "../tests/pdfCases";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
async function main() {
  mkdirSync(dir, { recursive: true });
  for (const kind of [
    "form",
    "resume",
    "structure",
    "scan",
    "mixed",
    "rotated",
    "nested",
  ] as const)
    writeFileSync(join(dir, kind + ".pdf"), await pdfCase(kind));
}
void main();
