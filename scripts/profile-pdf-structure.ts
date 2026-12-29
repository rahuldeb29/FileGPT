import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PDFDocument, PDFName } from "pdf-lib";
import type { structural as current } from "@/engines/pdfStructure";
import { pageImages, readImage } from "@/engines/pdfImages";
import { qpdf } from "../mcp/qpdf";
import {
  receipt,
  renderPdf,
  stationery,
  wasmScan,
} from "../tests/pdfStructureCases";

async function main() {
  const [, , mode, workload = "scan"] = process.argv;
  assert.ok(mode === "prior" || mode === "rust");
  assert.ok(["scan", "mixed", "photo", "forms"].includes(workload));
  // The prior implementation must precede resource sharing as well as
  // scan indexing. Disabling only the encoder measures the same Form path twice.
  // See docs/STRUCTURE_PDF.md for the two source files extracted from 4c7e218.
  const path = pathToFileURL(
    resolve(".model-cache/pdf-continue-prior/pdfStructure.ts"),
  );
  const structural: typeof current =
    mode === "prior"
      ? (await import(path.href)).structural
      : (await import("@/engines/pdfStructure")).structural;
  const scan =
    workload === "forms"
      ? undefined
      : await receipt(workload === "photo" ? "photo" : workload === "mixed");
  const data = scan?.bytes ?? (await stationery(24));
  const original = data.slice();
  let memory: WebAssembly.Memory | undefined;
  const loader = async () => {
    if (mode === "prior") return;
    const wasm = wasmScan();
    memory = wasm.memory;
    return wasm.encode;
  };
  global.gc?.();
  let peak = process.memoryUsage.rss();
  const start = peak;
  const sample = () => {
    peak = Math.max(peak, process.memoryUsage.rss());
  };
  const timer = setInterval(sample, 5);
  const t0 = performance.now();
  const { bytes, engine, failed, info } = await structural(
    data,
    qpdf,
    loader,
  ).finally(() => clearInterval(timer));
  const elapsed = performance.now() - t0;
  sample();
  const highWater = process.resourceUsage().maxRSS * 1024;
  const linear = memory?.buffer.byteLength ?? 0;
  memory = undefined;
  global.gc?.();
  const retained = process.memoryUsage.rss();
  assert.equal(failed, false);
  assert.equal(Buffer.compare(data, original), 0);
  let colour;
  if (scan) {
    const [[, stream]] = pageImages(await PDFDocument.load(bytes));
    colour = String(stream.dict.get(PDFName.of("ColorSpace")))
      .split(" ")
      .slice(0, 2)
      .join(" ");
    const samples = readImage(stream);
    if ("skip" in samples) throw Error(samples.skip);
    assert.equal(Buffer.compare(samples.data, scan.rgb), 0);
  }
  const before = await renderPdf(data);
  const t1 = performance.now();
  const after = await renderPdf(bytes);
  const render = performance.now() - t1;
  assert.equal(before.length, after.length);
  let changed = 0;
  for (const [i, frame] of after.entries()) {
    assert.equal(frame.data.length, before[i].data.length);
    assert.ok(
      scan
        ? frame.text.includes("01845 109.90 68.55 0.01")
        : frame.text === "Order " + i,
    );
    assert.equal(before[i].text, frame.text);
    for (let j = 0; j < frame.data.length; j += 4)
      if (frame.data.readUInt32LE(j) !== before[i].data.readUInt32LE(j))
        changed++;
  }
  console.log(
    JSON.stringify({
      mode,
      workload,
      engine,
      colour,
      bytesIn: data.length,
      bytesOut: bytes.length,
      inputSha256: createHash("sha256").update(data).digest("hex"),
      duplicates: info.duplicates.size,
      wallMs: Math.round(elapsed),
      pdfJsMs: Math.round(render),
      start,
      peak,
      highWater,
      postGc: retained,
      linear,
      pages: after.length,
      changed,
    }),
  );
  assert.equal(changed, 0);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
