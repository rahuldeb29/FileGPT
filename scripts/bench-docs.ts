/**
 * Times document operations on the test fixtures in Node (the same engines the browser worker
 * runs; image recoding uses sharp here instead of canvas + MozJPEG WASM).
 * Usage: npx tsx scripts/bench-docs.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { sniffUniversal } from "@/core/docs/kinds";
import { runDocOp, type Platform } from "@/engines/run";

const fx = (n: string) => {
  const bytes = new Uint8Array(
    readFileSync(join("tests", "fixtures", "docs", n)),
  );
  return { name: n, bytes, kind: sniffUniversal(bytes, n) };
};
const platform: Platform = {
  toPng: async (b) => new Uint8Array(await sharp(b).png().toBuffer()),
  optimisePng: async (b, max) => {
    let img = sharp(b);
    if (max)
      img = img.resize({
        width: max,
        height: max,
        fit: "inside",
        withoutEnlargement: true,
      });
    const { data, info } = await img
      .png({ compressionLevel: 9 })
      .toBuffer({ resolveWithObject: true });
    return {
      bytes: new Uint8Array(data),
      width: info.width,
      height: info.height,
    };
  },
  recodeJpeg: async (b, q, max) => {
    let img = sharp(b);
    if (max)
      img = img.resize({
        width: max,
        height: max,
        fit: "inside",
        withoutEnlargement: true,
      });
    const { data, info } = await img
      .jpeg({ quality: q, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return {
      bytes: new Uint8Array(data),
      width: info.width,
      height: info.height,
    };
  },
  transformImage: async (b) => b,
};
const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;

async function main() {
  const jobs: [string, string[], Record<string, unknown>][] = [
    ["pdf-merge", ["text-3p.pdf", "text-5p.pdf", "photos-2p.pdf"], {}],
    ["pdf-compress", ["photos-2p.pdf"], { preset: "high" }],
    ["pdf-compress", ["photos-2p.pdf"], { preset: "balanced" }],
    ["pdf-compress", ["photos-2p.pdf"], { preset: "max" }],
    ["pdf-compress", ["photos-2p.pdf"], { preset: "custom", targetKB: 400 }],
    ["pptx-merge", ["deck-a.pptx", "deck-b.pptx"], {}],
    ["docx-merge", ["report-a.docx", "report-b.docx"], {}],
    ["xlsx-merge", ["sales.xlsx", "sales-east.xlsx"], {}],
    ["zip-create", ["photos-2p.pdf", "people.csv", "deck-a.pptx"], {}],
  ];
  console.log(
    "| Operation | Input | Output | Time |\n| --- | --- | --- | --- |",
  );
  for (const [id, names, params] of jobs) {
    const r = await runDocOp(id, names.map(fx), params, platform);
    console.log(
      `| ${id} ${Object.values(params).join(" ")} | ${names.length} file(s), ${kb(r.inputBytes)} | ${kb(r.outputBytes)} | ${r.durationMs} ms |`,
    );
  }
}
void main();
