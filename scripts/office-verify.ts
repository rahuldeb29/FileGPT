/**
 * Writes FileForge's Office outputs (merges, conversions) to test-results/office so they can be
 * opened in independent Office applications by scripts/office-verify.ps1.
 * Usage: npx tsx scripts/office-verify.ts && powershell -File scripts/office-verify.ps1
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sniffUniversal } from "@/core/docs/kinds";
import { runDocOp, type Platform } from "@/engines/run";

const fx = (n: string) => {
  const bytes = new Uint8Array(
    readFileSync(join("tests", "fixtures", "docs", n)),
  );
  return { name: n, bytes, kind: sniffUniversal(bytes, n) };
};
const none = {} as Platform; // Office operations need no image platform
const outDir = join("test-results", "office");
mkdirSync(outDir, { recursive: true });

const jobs: [string, string, string[], Record<string, unknown>][] = [
  ["merged.pptx", "pptx-merge", ["deck-a.pptx", "deck-b.pptx"], {}],
  [
    "selected.pptx",
    "pptx-merge",
    ["deck-a.pptx", "deck-b.pptx"],
    { slides: "2:1, 1:2, 1:2" },
  ],
  // The visual organizer's export: 12 + 12 slides from two themes and sizes, B07 moved to
  // position 3, A10 deleted, A02 duplicated, two blank slides inserted.
  [
    "organizer.pptx",
    "pptx-merge",
    ["deck-12a.pptx", "deck-12b.pptx"],
    {
      plan: [
        { file: 0, slide: 0 },
        { file: 0, slide: 1 },
        { file: 1, slide: 6 },
        { file: 0, slide: 1 },
        ...[2, 3, 4, 5, 6].map((slide) => ({ file: 0, slide })),
        { file: 0, slide: 0, blank: true },
        ...[7, 8, 10, 11].map((slide) => ({ file: 0, slide })),
        ...[0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11].map((slide) => ({
          file: 1,
          slide,
        })),
        { file: 0, slide: 0, blank: true },
      ],
      name: "organizer",
    },
  ],
  [
    "merged-original.docx",
    "docx-merge",
    ["report-a.docx", "report-b.docx"],
    { formatting: "original" },
  ],
  [
    "merged-first.docx",
    "docx-merge",
    ["report-a.docx", "report-b.docx"],
    { formatting: "first", pageBreak: true },
  ],
  ["clean.docx", "docx-clean", ["report-a.docx"], { comments: true }],
  ["from-text.docx", "txt-to-docx", ["notes.txt"], {}],
  ["merged.xlsx", "xlsx-merge", ["sales.xlsx", "sales-east.xlsx"], {}],
  [
    "consolidated.xlsx",
    "xlsx-consolidate",
    ["sales.xlsx", "sales-east.xlsx"],
    {},
  ],
  ["from-csv.xlsx", "csv-to-xlsx", ["people.csv"], {}],
];
async function main() {
  for (const [file, id, inputs, params] of jobs) {
    const r = await runDocOp(id, inputs.map(fx), params, none);
    writeFileSync(join(outDir, file), r.outputs[0]!.bytes);
    console.log(
      `${file}: ${r.outputs[0]!.bytes.length} bytes, ${r.validation.checks.filter((c) => c.passed).length}/${r.validation.checks.length} checks`,
    );
  }
}

void main();
