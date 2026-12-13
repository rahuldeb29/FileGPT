// Compare independent renders produced by word-render.ps1 against the same
// unmodified PDF.js reference. All inputs stay under the supplied review tree.
import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { compare } from "./word-score";
import { auditGeometry } from "../src/engines/wordAudit";
import { getXml, readPkg } from "../src/engines/ooxml";
import sharp from "sharp";
import type { LayoutDocument } from "../src/engines/wordLayout";

const [dir, before, name] = process.argv.slice(2);
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));
const model: LayoutDocument = read("layout.json");
const report = read("report.json");
const selected = report.reports[report.bestIndex];
const mean = (nums: number[]) => nums.reduce((s, n) => s + n, 0) / nums.length;
const normalize = (s: string) => s.normalize("NFKC").replace(/\s/g, "");
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, c] of [...a].entries()) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++)
      next.push(
        Math.min(row[j] + Number(b[j] !== c), next[j] + 1, row[j + 1] + 1),
      );
    row = next;
  }
  return row[b.length];
}
function summary(ms: Awaited<ReturnType<typeof compare>>[]) {
  return {
    ssim: mean(ms.map((m) => m.ssim)),
    inkDice: mean(ms.map((m) => m.dice)),
    bandErrorPt: mean(ms.map((m) => m.bandError)),
    deviationWindows: ms.reduce((n, m) => n + m.largeDeviations, 0),
  };
}
async function main() {
  const initial = [];
  const actual = [];
  const pkg = readPkg(
    new Uint8Array(readFileSync(join(dir, "validated.docx"))),
    "review.docx",
  );
  const xml = getXml(pkg, "word/document.xml")!;
  const text = normalize(
    [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)]
      .map((m) => m[1])
      .join("")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"'),
  );
  const ordered: string[] = [];
  let overflow = 0,
    overlap = 0;
  for (const [i, p] of model.pages.entries()) {
    const audit = auditGeometry(p);
    overflow += audit.overflow;
    overlap += audit.overlaps;
    for (const b of p.blocks) {
      if (b.kind === "picture") continue;
      for (const par of b.kind === "table"
        ? b.cells.flatMap((c) => c.paragraphs)
        : [b])
        for (const line of par.lines)
          ordered.push(
            ...(line.source ?? line.runs).map((r) => normalize(r.text)),
          );
    }
    const source = join(dir, "source-" + (i + 1) + ".png");
    const old = join(before, name, String(i + 1) + ".png");
    initial.push(await compare(source, old, p));
    actual.push(
      await compare(
        source,
        join(dir, "pass-" + report.bestIndex, "result", String(i + 1) + ".png"),
        p,
      ),
    );
    if ([0, 1, 5, 7, 9].includes(i)) {
      const files = [
        source,
        old,
        join(dir, "pass-" + report.bestIndex, "result", String(i + 1) + ".png"),
      ];
      const w = 795,
        h = Math.round((w * p.height) / p.width);
      const tiles = await Promise.all(
        files.map(async (file, k) => ({
          left: 12 + k * (w + 12),
          top: 52,
          input: await sharp(file).resize(w, h).png().toBuffer(),
        })),
      );
      const width = (w + 12) * 3 + 12;
      const label = Buffer.from(
        '<svg width="' +
          width +
          '" height="52">' +
          ["Original PDF", "Previous DOCX · Word", "Revised DOCX · Word"]
            .map(
              (s, k) =>
                '<text x="' +
                (k * (w + 12) + 15) +
                '" y="34" font-family="Arial" font-size="20" fill="#ffffff">' +
                s +
                "</text>",
            )
            .join("") +
          "</svg>",
      );
      await sharp({
        create: { width, height: h + 64, channels: 3, background: "#202838" },
      })
        .composite([...tiles, { left: 0, top: 0, input: label }])
        .png()
        .toFile(join(dir, "comparison-" + (i + 1) + ".png"));
    }
  }
  // A bullet is represented by numbering.xml, not a literal character.
  // Align the complete sequence so one skipped token never cascades into
  // hundreds of false mismatches. Two rows bound memory use.
  const sourceText = ordered.join("");
  const row = new Uint32Array(text.length + 1);
  if (sourceText.length * text.length > 700000000)
    throw Error("Sequence too large for this audit.");
  for (let i = 0; i < sourceText.length; i++) {
    let diagonal = 0;
    for (let j = 1; j <= text.length; j++) {
      const old = row[j];
      row[j] =
        sourceText[i] === text[j - 1]
          ? diagonal + 1
          : Math.max(old, row[j - 1]);
      diagonal = old;
    }
  }
  // An optional independently transcribed excerpt, with unique start/end
  // markers. It must never be inferred from an OCR result.
  const reference = process.argv[5];
  let sample;
  if (reference) {
    const truth = normalize(readFileSync(reference, "utf8"));
    const start = text.indexOf(truth.slice(0, 12));
    const finish = text.indexOf(truth.slice(-10), start);
    if (start < 0 || finish < 0)
      throw Error("Ground truth excerpt could not be located.");
    const errors = distance(truth, text.slice(start, finish + 10));
    sample = { errors, characters: truth.length, cer: errors / truth.length };
  }
  const metrics = {
    before: summary(initial),
    after: summary(actual),
    runs: ordered.length,
    sourceCharacters: sourceText.length,
    inOrder: row[text.length],
    overflow,
    overlap,
    characters: text.length,
    dimensions: selected.word.sizes,
    pictures: selected.word.pictures,
    tables: selected.word.tables,
    sample,
  };
  console.log(metrics);
  writeFileSync(
    join(dir, "regions.json"),
    JSON.stringify(
      {
        before: initial.map((m) => m.regions),
        after: actual.map((m) => m.regions),
      },
      null,
      2,
    ),
  );
  writeFileSync(join(dir, "metrics.json"), JSON.stringify(metrics, null, 2));
}
void main();
