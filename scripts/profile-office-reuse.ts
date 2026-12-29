// node --expose-gc --import tsx scripts/profile-office-reuse.ts prepare|baseline|reuse|render|worksheets|extra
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
const digest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const wasm = new WebAssembly.Module(
  readFileSync("public/rust/compression-" + hash + ".wasm"),
);
const kernel = () =>
  new WebAssembly.Instance(wasm).exports as unknown as Parameters<
    typeof readZipEntries
  >[0];
const lossless = { quality: null, maxDim: null };

async function compareOffice(name: string, bytes: Uint8Array) {
  const kind = name.split(".")[1] as OfficeKind;
  const input = { name, bytes };
  const source = digest(bytes);
  const baseline = await compressOfficeOnce(
    input,
    kind,
    lossless,
    nodePlatform,
  );
  const trial = await compressOfficeOnce(input, kind, lossless, {
    ...nodePlatform,
    openOfficeZip: async (data) => {
      const session = readOfficePackage(kernel(), data);
      assert.ok(session, "WASM package trial must run");
      return session;
    },
  });
  assert.equal(digest(bytes), source);
  const expected = readPkg(baseline.bytes, name);
  const actual = readPkg(trial.bytes, name);
  assert.deepEqual(checkPackage(actual), []);
  assert.deepEqual([...expected.keys()].sort(), [...actual.keys()].sort());
  for (const [key, blob] of actual)
    assert.equal(digest(blob), digest(expected.get(key)!));
  console.log({
    name,
    original: bytes.length,
    baseline: baseline.bytes.length,
    trial: trial.bytes.length,
    parts: actual.size,
    deduped: trial.deduped,
  });
  return trial;
}

async function placements() {
  const book = new ExcelJS.Workbook();
  const photo = fixture("photo.jpg").bytes;
  for (const name of ["Summary", "Detail"]) {
    const page = book.addWorksheet(name);
    page.getColumn(1).width = 18;
    page.getColumn(2).width = 18;
    page.addRow([name, "Amount"]);
    page.addRow([
      "Total",
      {
        formula:
          name === "Summary" ? "Detail!B2*Rates!B2" : "Inputs!B2+Inputs!B3",
        result: name === "Summary" ? 60 : 30,
      },
    ]);
    page.getCell("B2").numFmt = "#,##0.00";
    page.getRow(1).font = { bold: true };
    const id = book.addImage({
      buffer: new Uint8Array(photo).buffer,
      extension: "jpeg",
    });
    page.addImage(id, name === "Summary" ? "A4:B11" : "B4:D12");
  }
  const inputs = book.addWorksheet("Inputs");
  inputs.state = "hidden";
  inputs.addRows([
    ["Item", "Qty"],
    ["A", 10],
    ["B", 20],
  ]);
  const rates = book.addWorksheet("Rates");
  rates.state = "veryHidden";
  rates.addRows([
    ["Rate", "Value"],
    ["Unit", 2],
  ]);
  return new Uint8Array(await book.xlsx.writeBuffer());
}

async function inspectWorkbook(bytes: Uint8Array) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(new Uint8Array(bytes).buffer);
  return book.worksheets.map((page) => {
    const cells: unknown[] = [];
    page.eachRow((row) =>
      row.eachCell((c) => cells.push([c.address, c.value, c.style])),
    );
    return {
      name: page.name,
      state: page.state,
      cells,
      images: page.getImages().map((image) => {
        const { tl, br } = image.range;
        return [tl.nativeCol, tl.nativeRow, br.nativeCol, br.nativeRow];
      }),
    };
  });
}

async function worksheets() {
  const { renderPdf } = await import("../tests/pdfStructureCases");
  const folder = mkdtempSync(dir + "/worksheets-");
  const fixtures = ["sales", "sales-east", "placements"];
  console.log(folder);
  for (const name of fixtures) {
    const before =
      name === "placements"
        ? await placements()
        : fixture(name + ".xlsx").bytes;
    const { bytes: after, deduped } = await compareOffice(
      name + ".xlsx",
      before,
    );
    const expected = await inspectWorkbook(before);
    assert.deepEqual(await inspectWorkbook(after), expected);
    if (name === "placements") {
      assert.equal(deduped, 1);
      assert.deepEqual(
        expected.map((s) => s.state),
        ["visible", "visible", "hidden", "veryHidden"],
      );
      assert.deepEqual(
        expected.map((s) => s.images.length),
        [1, 1, 0, 0],
      );
    }
    writeFileSync(folder + "/" + name + "-before.xlsx", before);
    writeFileSync(folder + "/" + name + "-after.xlsx", after);
  }
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      "scripts/office-worksheets.ps1",
      "-Directory",
      folder,
    ],
    { windowsHide: true, stdio: "inherit" },
  );
  for (const name of fixtures) {
    const base = folder + "/" + name + "-";
    const pages = await inspectWorkbook(readFileSync(base + "after.xlsx"));
    const native: { name: string; visible: number; shapes: number }[] =
      JSON.parse(readFileSync(base + "after.json", "utf8"));
    const visibility = { visible: -1, hidden: 0, veryHidden: 2 };
    assert.equal(native.length, pages.length);
    const edited = new ExcelJS.Workbook();
    await edited.xlsx.load(
      new Uint8Array(readFileSync(base + "edited.xlsx")).buffer,
    );
    assert.equal(edited.worksheets[0]!.getCell("A1").value, "Edit proof");
    assert.deepEqual(
      edited.worksheets.map((s) => [s.name, s.state]),
      pages.map((s) => [s.name, s.state]),
    );
    if (name === "placements") {
      assert.equal(edited.getWorksheet("Summary")!.getCell("B2").result, 60);
      assert.equal(edited.getWorksheet("Detail")!.getCell("B2").result, 30);
    }
    for (const [i, page] of pages.entries()) {
      assert.equal(native[i]!.name, page.name);
      assert.equal(native[i]!.visible, visibility[page.state]);
      assert.equal(native[i]!.shapes, page.images.length);
      const frames = [];
      for (const version of ["before", "after"]) {
        const pdf = readFileSync(base + version + "-" + (i + 1) + ".pdf");
        const images = await renderPdf(new Uint8Array(pdf), 1.5);
        assert.ok(
          images.length > 0 &&
            images.some((image) => image.text.trim().length > 0),
        );
        frames.push(
          images.map(
            (image) =>
              [image.text, digest(image.data), image.data.length / 4] as const,
          ),
        );
      }
      assert.deepEqual(frames[1], frames[0]);
      console.log(
        name,
        page.name,
        page.state,
        page.cells.length,
        "cells",
        frames[0]!.length,
        "pages",
        frames[0]!.reduce((n, f) => n + f[2], 0),
        "matching pixels",
      );
    }
  }
}

// Use one Word instance for both trusted fixtures. A fresh directory prevents
// a prior PDF from passing the comparison after a failed export.
function wordRenders(before: Uint8Array, after: Uint8Array) {
  const folder = mkdtempSync(dir + "/word-");
  writeFileSync(folder + "/before.docx", before);
  writeFileSync(folder + "/after.docx", after);
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      "scripts/word-pdf.ps1",
      "-Directory",
      folder,
    ],
    { windowsHide: true, stdio: "inherit" },
  );
  return {
    before: new Uint8Array(readFileSync(folder + "/before.word.pdf")),
    after: new Uint8Array(readFileSync(folder + "/after.word.pdf")),
  };
}

async function renderSheetOrDeck(
  name: string,
  kind: OfficeKind,
  bytes: Uint8Array,
  second: boolean,
) {
  // Excel can be shutting down after a successful first export. Keep the
  // adapter's no-running-Office guard, and retry only that specific failure.
  for (let attempt = 0; ; attempt++) {
    try {
      return (await officePdf({ name, kind, bytes }, {})).bytes;
    } catch (error) {
      if (
        !second ||
        attempt >= 3 ||
        !String(error).includes("Close the corresponding Office application")
      )
        throw error;
      await delay(2000);
    }
  }
}

async function main() {
  mkdirSync(dir, { recursive: true });
  const mode = process.argv[2];
  if (mode === "worksheets") return worksheets();
  if (mode === "prepare") {
    const book = new ExcelJS.Workbook();
    book.created = book.modified = new Date("2001-01-01T00:00:00Z");
    const sheet = book.addWorksheet("Measurements");
    for (let i = 1; i <= 36000; i++) {
      sheet.addRow([
        i,
        "Group " + (i % 100),
        i * 71,
        i % 91,
        i * i,
        { formula: "A" + i + "+C" + i, result: 72 * i },
      ]);
    }
    book.addWorksheet("Reference").state = "hidden";
    await book.xlsx.writeFile(file);
    return;
  }
  if (mode === "render" || mode === "extra") {
    const { renderPdf } = await import("../tests/pdfStructureCases");
    let failures = 0;
    const samples =
      mode === "render"
        ? ["report-a.docx", "deck-a.pptx", "sales.xlsx"]
        : [
            "report-b.docx",
            "deck-b.pptx",
            "deck-12a.pptx",
            "deck-12b.pptx",
            "deck-23.pptx",
            "deck-31.pptx",
          ];
    for (const name of samples) {
      const kind = name.split(".")[1] as OfficeKind;
      const input = fixture(name);
      const trial = await compareOffice(name, input.bytes);
      writeFileSync(dir + "/" + name, trial.bytes);
      try {
        const word =
          kind === "docx" ? wordRenders(input.bytes, trial.bytes) : undefined;
        const pages = [];
        for (const [prefix, bytes] of [
          ["before", input.bytes],
          ["after", trial.bytes],
        ] as const) {
          const pdf = word
            ? word[prefix]
            : await renderSheetOrDeck(name, kind, bytes, prefix === "after");
          writeFileSync(dir + "/" + prefix + "-" + name + ".pdf", pdf);
          const frames = await renderPdf(pdf, 1.5);
          assert.ok(frames.length > 0);
          pages.push(
            frames.map((frame) => ({
              text: frame.text,
              rgba: digest(frame.data),
              pixels: frame.data.length / 4,
            })),
          );
        }
        assert.deepEqual(pages[1], pages[0]);
        console.log({
          name,
          pages: pages[0]!.length,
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
  const input = {
    name: "large.xlsx",
    bytes: new Uint8Array(readFileSync(file)),
  };
  const original = digest(input.bytes);
  let visible = 0,
    linear = 0,
    opens = 0;
  const codec = {
    ...nodePlatform,
    openOfficeZip: async (bytes: Uint8Array) => {
      const api = kernel();
      opens++;
      if (mode === "baseline") {
        const pkg = readZipEntries(api, bytes, "package")!;
        visible = Object.values(pkg).reduce(
          (sum, part) => sum + part.length,
          0,
        );
        linear = api.memory.buffer.byteLength;
        return pkg;
      }
      const pkg = readOfficePackage(api, bytes)!;
      visible = [...pkg.parts.values()].reduce(
        (sum, part) => sum + part.length,
        0,
      );
      return {
        parts: pkg.parts,
        write(parts: Map<string, Uint8Array>) {
          const result = pkg.write(parts);
          linear = api.memory.buffer.byteLength;
          return result;
        },
      };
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
  console.log({
    mode,
    original,
    input: input.bytes.length,
    output: result.bytes.length,
    visible,
    linear,
    times,
    rss,
    peak,
    retained,
  });
  const before = readPkg(input.bytes, input.name);
  const after = readPkg(result.bytes, input.name);
  assert.deepEqual([...before.keys()].sort(), [...after.keys()].sort());
  for (const [name, blob] of before)
    assert.equal(digest(after.get(name)!), digest(blob));
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(new Uint8Array(result.bytes).buffer);
  assert.equal(book.getWorksheet("Reference")!.state, "hidden");
  const sheet = book.getWorksheet("Measurements")!;
  assert.equal(sheet.rowCount, 36000);
  assert.deepEqual(sheet.getCell("F36000").value, {
    formula: "A36000+C36000",
    result: 2592000,
  });
  console.log("Verified parts, formulas, row count and hidden sheet");
}

void main();
