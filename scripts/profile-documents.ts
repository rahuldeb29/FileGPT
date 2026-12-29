/** Node engine timing. See docs/PROFILE_DOCUMENTS.md for scope and interpretation. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import { PDFDocument, StandardFonts } from "pdf-lib";
import sharp from "sharp";
import { fixture, nodePlatform } from "../tests/unit/engines-helpers";
import { pdfCase } from "../tests/pdfCases";
import { getXml, readPkg } from "@/engines/ooxml";
import { runDocOp, validateOutputs, type RunInput } from "@/engines/run";
import type { EngineOutput } from "@/engines/types";

const directory = "test-results/profile-documents";
const runs = Number(process.argv[2] ?? 3);
const filter = new RegExp(process.argv[3] ?? ".");
const documents: {
  name: string;
  file: string;
  size: number;
  notes: string[];
}[] = [];
const digest = (file: RunInput) =>
  createHash("sha256").update(file.bytes).digest("hex");
const pdf = (bytes: Uint8Array, name = "report.pdf"): RunInput => ({
  name,
  bytes,
  kind: "pdf",
});

async function documentWithPages(count: number) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  if (count === 2) {
    const resume = await PDFDocument.load(await pdfCase("resume"));
    doc.addPage((await doc.copyPages(resume, [0]))[0]);
  }
  for (let page = doc.getPageCount() + 1; page <= count; page++) {
    const p = doc.addPage([612, 792]);
    p.drawText("Project history " + page, { font, size: 18, x: 50, y: 730 });
    for (let i = 1; i <= 40; i++) {
      p.drawText(
        `Item ${page}.${i}   Engineering and operations   |   Completed ${1000 * page + i} records`,
        {
          font,
          size: 11,
          x: 50,
          y: 720 - i * 16,
        },
      );
    }
  }
  return save(doc);
}

async function save(doc: PDFDocument) {
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));
  return pdf(await doc.save());
}

// Raster text over seeded paper noise. Use independent JPEG streams, no padding.
async function scanned() {
  const doc = await PDFDocument.create();
  const width = 1530,
    height = 1980;
  const paper = Buffer.alloc(width * height);
  let seed = 31,
    size = 0;
  while (size < 20_000_000) {
    for (let i = 0; i < paper.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      paper[i] = 230 + (seed >>> 28);
    }
    const n = doc.getPageCount() + 1;
    const rows = Array.from(
      { length: 42 },
      (_, i) =>
        `<text x="100" y="${100 + 42 * i}" font-size="29" font-family="Arial">Record ${n}.${i + 1}   Audit report   Engineering and operations   January 2026</text>`,
    ).join("");
    const img = await sharp(paper, { raw: { width, height, channels: 1 } })
      .composite([
        {
          input: Buffer.from(
            `<svg width="${width}" height="${height}">${rows}</svg>`,
          ),
        },
      ])
      .jpeg({ quality: 92 })
      .toBuffer();
    if (size > 19_000_000 && size + img.length - 20_000_000 > 20_000_000 - size)
      break;
    size += img.length;
    doc
      .addPage([612, 792])
      .drawImage(await doc.embedJpg(img), { width: 612, height: 792 });
  }
  return { file: await save(doc), pages: doc.getPageCount() };
}

async function open(bytes: Uint8Array) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  return getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
}
async function word(input: RunInput) {
  const { pdfWord } = await import("@/engines/pdfWord");
  const source = await open(input.bytes);
  try {
    const out = await pdfWord(
      input,
      source,
      Array.from({ length: source.numPages }, (_, i) => i),
      () => {},
      new AbortController().signal,
    );
    await validateOutputs("pdf-to-word", { outputs: [out], notes: [] });
    return out;
  } finally {
    await source.loadingTask.destroy();
  }
}
async function operation(id: string, inputs: RunInput[], params: unknown = {}) {
  return (await runDocOp(id, inputs, params, nodePlatform)).outputs[0];
}

async function verifyPdf(
  output: EngineOutput,
  pages: number,
  labels: Record<number, string>,
  rotated?: number,
) {
  const doc = await open(output.bytes);
  try {
    assert.equal(doc.numPages, pages);
    for (const [number, label] of Object.entries(labels)) {
      const page = await doc.getPage(Number(number));
      if (rotated === Number(number)) assert.equal(page.rotate, 90);
      const text = (await page.getTextContent()).items
        .map((i) => ("str" in i ? i.str : ""))
        .join("");
      assert.ok(text.includes(label), `page ${number} missing ${label}`);
    }
    if (!Object.keys(labels).length) {
      const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
      for (const n of [1, pages]) {
        const ops = await (await doc.getPage(n)).getOperatorList();
        assert.ok(ops.fnArray.includes(OPS.paintImageXObject));
      }
    }
  } finally {
    await doc.loadingTask.destroy();
  }
}

async function profile(
  name: string,
  inputs: RunInput[],
  execute: () => Promise<EngineOutput>,
  check: (out: EngineOutput) => Promise<void>,
) {
  const fingerprints = inputs.map(digest);
  console.log(
    JSON.stringify({
      name,
      input: inputs.map((i) => i.bytes.length),
      fingerprints,
    }),
  );
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    let peak = process.memoryUsage.rss();
    const timer = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage.rss());
    }, 10);
    try {
      const startCpu = process.cpuUsage(),
        start = performance.now();
      const out = await execute();
      const ms = performance.now() - start,
        cpu = process.cpuUsage(startCpu);
      peak = Math.max(peak, process.memoryUsage.rss());
      clearInterval(timer);
      await check(out);
      assert.deepEqual(inputs.map(digest), fingerprints);
      if (i === 0 && out.name.endsWith(".docx")) {
        mkdirSync(directory, { recursive: true });
        writeFileSync(directory + "/" + name + ".docx", out.bytes);
        writeFileSync(directory + "/" + name + ".pdf", inputs[0].bytes);
        documents.push({
          name,
          file: directory + "/" + name + ".pdf",
          size: out.bytes.length,
          notes: [],
        });
        writeFileSync(directory + "/list.json", JSON.stringify(documents));
      }
      times.push(ms);
      console.log(
        JSON.stringify({
          name,
          i,
          ms,
          cpuMs: (cpu.user + cpu.system) / 1000,
          peakRSS: peak,
          bytes: out.bytes.length,
        }),
      );
    } catch (e) {
      console.error(name, i, e);
      process.exitCode = 1;
    } finally {
      clearInterval(timer);
    }
  }
  times.sort((a, b) => a - b);
  const median =
    (times[Math.floor((times.length - 1) / 2)] +
      times[Math.floor(times.length / 2)]) /
    2;
  console.log(
    JSON.stringify({
      name,
      median,
      failed: runs - times.length,
      p95:
        times.length >= 20
          ? times[Math.ceil(times.length * 0.95) - 1]
          : undefined,
    }),
  );
}

async function main() {
  assert.ok(Number.isInteger(runs) && runs >= 1);
  console.log(
    JSON.stringify({
      node: process.version,
      cpu: cpus()[0].model,
      cores: cpus().length,
      ram: totalmem(),
      sharp: sharp.versions.sharp,
    }),
  );
  if (filter.test("target")) {
    const files = [fixture("photos-2p.pdf")];
    await profile(
      "target",
      files,
      () =>
        operation("pdf-compress", files, { preset: "custom", targetKB: 400 }),
      async (out) => {
        assert.ok(out.bytes.length <= 400 * 1024);
        await verifyPdf(out, 2, { 1: "Photo page 1", 2: "Photo page 2" });
      },
    );
  }
  if (filter.test("scan")) {
    const { file, pages } = await scanned();
    console.log(JSON.stringify({ pages }));
    await profile(
      "scan",
      [file],
      () => operation("pdf-compress", [file], { preset: "balanced" }),
      (out) => verifyPdf(out, pages, {}),
    );
  }
  if (filter.test("digital")) {
    const file = await documentWithPages(200);
    await profile(
      "digital",
      [file],
      () => operation("pdf-compress", [file], { preset: "balanced" }),
      (out) =>
        verifyPdf(out, 200, {
          1: "Project history 1",
          200: "Project history 200",
        }),
    );
  }
  for (const n of [2, 20]) {
    const name = "word-" + n;
    if (!filter.test(name)) continue;
    const file = await documentWithPages(n);
    await profile(
      name,
      [file],
      () => word(file),
      async (out) => {
        const pkg = readPkg(out.bytes, out.name);
        const xml = getXml(pkg, "word/document.xml")!;
        assert.ok(xml.includes("<w:t"));
        const text = xml.replace(/<[^>]+>/g, "").replace(/\s/g, "");
        if (n === 2) assert.ok(text.includes("AlexExample"));
        const header = getXml(pkg, "word/header.xml") ?? "";
        const pageHeader =
          header
            .replace(/<[^>]+>/g, "")
            .replace(/\s/g, "")
            .includes("Projecthistory") && /\bPAGE\b/.test(header);
        for (let p = n === 2 ? 2 : 1; p <= n; p++) {
          assert.ok(
            text.includes("Projecthistory" + p) || pageHeader,
            "Missing heading " + p + " in " + header.slice(-900),
          );
          assert.ok(
            text.includes("Completed" + (1000 * p + 20) + "records"),
            "Missing editable record " + p + " in " + text.slice(0, 300),
          );
        }
      },
    );
  }
  if (filter.test("reorder")) {
    const files = [fixture("text-3p.pdf"), fixture("text-5p.pdf")];
    await profile(
      "reorder",
      files,
      async () => {
        const merged = await operation("pdf-merge", files);
        return operation("pdf-organize", [pdf(merged.bytes)], {
          plan: Array.from({ length: 8 }, (_, i) => ({
            file: 0,
            page: 7 - i,
            rotate: 0,
          })),
        });
      },
      (out) => verifyPdf(out, 8, { 1: "Beta report", 8: "Alpha report" }),
    );
  }
  if (filter.test("edit")) {
    const files = [fixture("text-5p.pdf")];
    await profile(
      "edit",
      files,
      async () => {
        const cut = await operation("pdf-delete-pages", files, { pages: "2" });
        const rotated = await operation("pdf-rotate", [pdf(cut.bytes)], {
          angle: "90",
          pages: "3",
        });
        return operation("pdf-compress", [pdf(rotated.bytes)], {
          preset: "balanced",
        });
      },
      (out) => verifyPdf(out, 4, { 2: "page 3", 3: "page 4", 4: "page 5" }, 3),
    );
  }
  if (filter.test("slides")) {
    const files = [fixture("deck-a.pptx"), fixture("deck-b.pptx")];
    await profile(
      "slides",
      files,
      () => operation("pptx-merge", files),
      async (out) => {
        const pkg = readPkg(out.bytes, out.name);
        assert.equal(
          [...pkg.keys()].filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
            .length,
          7,
        );
      },
    );
  }
}
void main();
