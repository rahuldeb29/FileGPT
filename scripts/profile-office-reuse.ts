// node --expose-gc --import tsx scripts/profile-office-reuse.ts prepare|baseline|reuse|render
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import ExcelJS from "exceljs";
import { hash } from "@/worker/rust-compression.json";
import { readOfficePackage, readZipEntries } from "@/worker/rustCompression";
import { compressOfficeOnce, type OfficeKind } from "@/engines/officeCompress";
import { checkPackage, readPkg } from "@/engines/ooxml";
import { nodePlatform, fixture } from "../tests/unit/engines-helpers";
import { officePdf } from "../mcp/office";

const dir = ".model-cache/office-continue";
const file = dir + "/large.xlsx";
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const wasm = new WebAssembly.Module(readFileSync("public/rust/compression-" + hash + ".wasm"));
const kernel = () => new WebAssembly.Instance(wasm).exports as unknown as
  Parameters<typeof readZipEntries>[0];
const lossless = { quality: null, maxDim: null };

// Use one Word instance for both trusted fixtures. A fresh directory prevents
// a prior PDF from passing the comparison after a failed export.
function wordRenders(before: Uint8Array, after: Uint8Array) {
  const folder = mkdtempSync(dir + "/word-");
  writeFileSync(folder + "/before.docx", before);
  writeFileSync(folder + "/after.docx", after);
  execFileSync("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-File", "scripts/word-pdf.ps1", "-Directory", folder,
  ], { windowsHide: true, stdio: "inherit" });
  return {
    before: new Uint8Array(readFileSync(folder + "/before.word.pdf")),
    after: new Uint8Array(readFileSync(folder + "/after.word.pdf")),
  };
}

async function renderSheetOrDeck(name: string, kind: OfficeKind, bytes: Uint8Array, second: boolean) {
  // Excel can be shutting down after a successful first export. Keep the
  // adapter's no-running-Office guard, and retry only that specific failure.
  for (let attempt = 0; ; attempt++) {
    try {
      return (await officePdf({ name, kind, bytes }, {})).bytes;
    } catch (error) {
      if (!second || attempt >= 3 || !String(error).includes("Close the corresponding Office application")) throw error;
      await delay(2000);
    }
  }
}

async function main() {
  mkdirSync(dir, { recursive: true });
  const mode = process.argv[2];
  if (mode === "prepare") {
    const book = new ExcelJS.Workbook();
    book.created = book.modified = new Date("2001-01-01T00:00:00Z");
    const sheet = book.addWorksheet("Measurements");
    for (let i = 1; i <= 36000; i++) {
      sheet.addRow([i, "Group " + (i % 100), i * 71, i % 91, i * i,
        { formula: "A" + i + "+C" + i, result: 72 * i }]);
    }
    book.addWorksheet("Reference").state = "hidden";
    await book.xlsx.writeFile(file);
    return;
  }
  if (mode === "render") {
    const { renderPdf } = await import("../tests/pdfStructureCases");
    let failures = 0;
    for (const name of ["report-a.docx", "deck-a.pptx", "sales.xlsx"]) {
      const kind = name.split(".")[1] as OfficeKind;
      const input = fixture(name);
      const baseline = await compressOfficeOnce(input, kind, lossless, nodePlatform);
      const trial = await compressOfficeOnce(input, kind, lossless, {
        ...nodePlatform,
        openOfficeZip: async (bytes) => readOfficePackage(kernel(), bytes),
      });
      const expected = readPkg(baseline.bytes, name);
      const actual = readPkg(trial.bytes, name);
      assert.deepEqual(checkPackage(actual), []);
      assert.deepEqual([...expected.keys()].sort(), [...actual.keys()].sort());
      for (const [key, blob] of actual) assert.equal(digest(blob), digest(expected.get(key)!));
      console.log({ name, original: input.bytes.length, baseline: baseline.bytes.length, trial: trial.bytes.length, parts: actual.size });
      writeFileSync(dir + "/" + name, trial.bytes);
      try {
        const word = kind === "docx" ? wordRenders(input.bytes, trial.bytes) : undefined;
        const pages = [];
        for (const [prefix, bytes] of [["before", input.bytes], ["after", trial.bytes]] as const) {
          const pdf = word ? word[prefix] : await renderSheetOrDeck(name, kind, bytes, prefix === "after");
          writeFileSync(dir + "/" + prefix + "-" + name + ".pdf", pdf);
          const frames = await renderPdf(pdf, 1.5);
          assert.ok(frames.length > 0);
          pages.push(frames.map(frame => ({
            text: frame.text,
            rgba: digest(frame.data),
            pixels: frame.data.length / 4,
          })));
        }
        assert.deepEqual(pages[1], pages[0]);
        console.log({
          name, pages: pages[0]!.length,
          matchingPixels: pages[0]!.reduce((sum, page) => sum + page.pixels, 0),
        });
      } catch (error) {
        console.error(name, error);
        failures++;
      }
    }
    if (failures) process.exitCode = 1;
    return;
  }
  assert.ok(mode === "baseline" || mode === "reuse");
  const input = { name: "large.xlsx", bytes: new Uint8Array(readFileSync(file)) };
  const original = digest(input.bytes);
  let visible = 0, linear = 0, opens = 0;
  const codec = {
    ...nodePlatform,
    openOfficeZip: async (bytes: Uint8Array) => {
      const api = kernel();
      opens++;
      if (mode === "baseline") {
        const pkg = readZipEntries(api, bytes, "package")!;
        visible = Object.values(pkg).reduce((sum, part) => sum + part.length, 0);
        linear = api.memory.buffer.byteLength;
        return pkg;
      }
      const pkg = readOfficePackage(api, bytes)!;
      visible = [...pkg.parts.values()].reduce((sum, part) => sum + part.length, 0);
      return {parts: pkg.parts, write(parts: Map<string, Uint8Array>) {
        const result = pkg.write(parts);
        linear = api.memory.buffer.byteLength;
        return result;
      }};
    },
  };
  global.gc?.();
  const rss = process.memoryUsage.rss();
  const times = [];
  let result;
  for (let i = 0; i < 4; i++) {
    const start = performance.now();
    result = await compressOfficeOnce(input, "xlsx", lossless, codec);
    times.push(performance.now() - start);
  }
  const peak = process.resourceUsage().maxRSS * 1024;
  global.gc?.();
  const retained = process.memoryUsage.rss();
  assert.ok(result);
  assert.equal(opens, 1);
  assert.equal(original, digest(input.bytes));
  console.log({ mode, original, input: input.bytes.length, output: result.bytes.length, visible, linear, times, rss, peak, retained });
  const before = readPkg(input.bytes, input.name);
  const after = readPkg(result.bytes, input.name);
  assert.deepEqual([...before.keys()].sort(), [...after.keys()].sort());
  for (const [name, blob] of before) assert.equal(digest(after.get(name)!), digest(blob));
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(new Uint8Array(result.bytes).buffer);
  assert.equal(book.getWorksheet("Reference")!.state, "hidden");
  const sheet = book.getWorksheet("Measurements")!;
  assert.equal(sheet.rowCount, 36000);
  assert.deepEqual(sheet.getCell("F36000").value, { formula: "A36000+C36000", result: 2592000 });
  console.log("Verified parts, formulas, row count and hidden sheet");
}

void main();
