/** node --expose-gc --import tsx scripts/profile-pdf-resources.ts 3 10 split
 * Engine only, with output checks outside the timer. See PROFILE_DOCUMENTS.md.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { PDFDict, PDFDocument, PDFName, PDFRawStream, drawObject, scale } from "pdf-lib";
import { rotatePages, splitPdf } from "@/engines/pdf";
import { pageImages } from "@/engines/pdfImages";

const runs = Number(process.argv[2] ?? 3);
const mb = Number(process.argv[3] ?? 10);
const op = process.argv[4] ?? "split";
const count = 200;
const digest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

// A report with a repeated logo and a distinct grayscale chart on every page.
async function fixture() {
  const doc = await PDFDocument.create();
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));
  let seed = 31;
  const image = (side: number) => {
    const bytes = new Uint8Array(side * side);
    for (let i = 0; i < bytes.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      bytes[i] = seed >>> 24;
    }
    const ref = doc.context.register(
      doc.context.stream(bytes, {
        Type: "XObject",
        Subtype: "Image",
        Width: side,
        Height: side,
        ColorSpace: "DeviceGray",
        BitsPerComponent: 8,
      }),
    );
    return { ref, hash: digest(bytes) };
  };
  const logo = image(384);
  const charts: string[] = [];
  const side = Math.round(Math.sqrt((mb * 1e6 - 240000) / count));
  for (let i = 0; i < count; i++) {
    const chart = image(side);
    charts.push(chart.hash);
    const page = doc.addPage([612, 792]);
    page.node.setXObject(PDFName.of("Chart"), chart.ref);
    page.node.setXObject(PDFName.of("Logo"), logo.ref);
    page.pushOperators(
      scale(612, 612),
      drawObject("Chart"),
      scale(0.15, 0.15),
      drawObject("Logo"),
    );
  }
  return { bytes: await doc.save(), logo: logo.hash, charts };
}

async function main() {
  assert.ok(Number.isInteger(runs) && runs > 0);
  assert.ok([10, 25, 50, 100, 250, 500].includes(mb));
  assert.ok(op === "split" || op === "rotate");
  const baseline = process.memoryUsage();
  const { bytes, logo, charts } = await fixture();
  const input = { bytes, name: "report.pdf" };
  const hash = digest(bytes);
  console.log({ op, node: process.version, input: bytes.length, hash, baseline });
  for (let i = 0; i < runs; i++) {
    global.gc?.();
    const initial = process.memoryUsage();
    const startRSS = initial.rss;
    let peakRSS = startRSS;
    let peakHeap = initial.heapUsed, peakArrays = initial.arrayBuffers;
    const parts: { rss: number; heap: number; arrays: number }[] = [];
    function sample(part = false) {
      const { rss, heapUsed: heap, arrayBuffers: arrays } = process.memoryUsage();
      peakRSS = Math.max(peakRSS, rss);
      peakHeap = Math.max(peakHeap, heap);
      peakArrays = Math.max(peakArrays, arrays);
      if (part) parts.push({ rss, heap, arrays });
    }
    const timer = setInterval(sample, 10);
    const cpu = process.cpuUsage();
    const start = performance.now();
    const { outputs } = await (op === "split"
      ? splitPdf(input, "every", "", 25, () => sample(true))
      : rotatePages(input, 90, "all")
    ).finally(() => clearInterval(timer));
    const ms = performance.now() - start;
    const { user, system } = process.cpuUsage(cpu);
    sample();
    const completed = process.memoryUsage();
    const maxRSS = process.resourceUsage().maxRSS * 1024;
    let index = 0, images = 0, size = 0;
    assert.equal(outputs.length, op === "split" ? 8 : 1);
    for (const output of outputs) {
      const doc = await PDFDocument.load(output.bytes);
      images += pageImages(doc).length;
      size += output.bytes.length;
      assert.equal(doc.getPageCount(), op === "split" ? 25 : count);
      for (const page of doc.getPages()) {
        assert.equal(page.getRotation().angle, op === "split" ? 0 : 90);
        const objects = page.node.Resources()!.lookup(PDFName.of("XObject"));
        const image = (name: string) => {
          assert.ok(objects instanceof PDFDict);
          const stream = objects.lookup(PDFName.of(name));
          assert.ok(stream instanceof PDFRawStream);
          return digest(stream.contents);
        };
        assert.equal(image("Chart"), charts[index++]);
        assert.equal(image("Logo"), logo);
      }
    }
    assert.equal(index, count);
    assert.equal(digest(bytes), hash);
    console.log(JSON.stringify({
      i, ms, cpuMs: (user + system) / 1000, startRSS, peakRSS,
      maxRSS, bytes: size, images, pages: index, initial, peakHeap, peakArrays,
      deltaRSS: peakRSS - startRSS, completed, parts,
    }));
  }
}
void main();
