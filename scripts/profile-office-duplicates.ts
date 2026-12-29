// Repeat the same large photo in 20 media parts of an actual editable deck.
// node --expose-gc --import tsx scripts/profile-office-duplicates.ts
// Keep the historical four slides and one visible picture for comparability.
// The separate Office regression suite exercises multiple placed copies.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hash as moduleHash } from "@/worker/rust-compression.json";
import { readZipEntries } from "@/worker/rustCompression";
import { createHash } from "node:crypto";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import sharp from "sharp";
import { nodePlatform, fixture } from "../tests/unit/engines-helpers";
import { DOC_PRESETS } from "@/core/compress/levels";
import { compressOfficeOnce } from "@/engines/officeCompress";
import { checkPackage, readPkg } from "@/engines/ooxml";

async function main() {
  const parts = unzipSync(fixture("deck-a.pptx").bytes);
  const picture = parts["ppt/media/image1.jpg"]!;
  const rel = Object.keys(parts).find(
    (k) =>
      k.includes("slides/_rels/") &&
      strFromU8(parts[k]!).includes("media/image1.jpg"),
  )!;
  for (let i = 2; i <= 20; i++)
    parts["ppt/media/duplicate" + i + ".jpg"] = picture;
  parts[rel] = strToU8(
    strFromU8(parts[rel]!).replace("media/image1.jpg", "media/duplicate20.jpg"),
  );
  const input = {
    name: "deck.pptx",
    bytes: zipSync(parts, { mtime: new Date(2001, 0, 1), level: 0 }),
  };
  const hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
  const before = hash(input.bytes);
  const rust = process.argv.includes("--rust");
  let opens = 0;
  const openOfficeZip = rust
    ? async (bytes: Uint8Array) => {
        opens++;
        const binary = readFileSync(
          "public/rust/compression-" + moduleHash + ".wasm",
        );
        const api = new WebAssembly.Instance(new WebAssembly.Module(binary))
          .exports as unknown as Parameters<typeof readZipEntries>[0];
        const entries = readZipEntries(api, bytes, "package");
        assert.ok(entries);
        const borrowed = Object.values(entries).filter(
          (b) => b.buffer === bytes.buffer,
        );
        console.log({
          linear: api.memory.buffer.byteLength,
          parts: borrowed.length,
          borrowedBytes: borrowed.reduce((sum, b) => sum + b.byteLength, 0),
        });
        return entries;
      }
    : undefined;
  console.log({
    rust,
    node: process.version,
    bytes: input.bytes.length,
    before,
  });
  for (let i = 0; i < 3; i++) {
    let calls = 0;
    global.gc?.();
    const rss = process.memoryUsage.rss();
    let sampledRSS = rss;
    const sample = () => {
      sampledRSS = Math.max(sampledRSS, process.memoryUsage.rss());
    };
    const timer = setInterval(sample, 10);
    const cpu = process.cpuUsage();
    const t = performance.now();
    const result = await compressOfficeOnce(
      input,
      "pptx",
      DOC_PRESETS.balanced,
      {
        ...nodePlatform,
        openOfficeZip,
        recodeJpeg: async (...args) => {
          calls++;
          return nodePlatform.recodeJpeg(...args);
        },
      },
    ).finally(() => clearInterval(timer));
    const ms = performance.now() - t;
    const { user, system } = process.cpuUsage(cpu);
    sample();
    const maxRSS = process.resourceUsage().maxRSS * 1024;
    const pkg = readPkg(result.bytes, input.name);
    assert.deepEqual(checkPackage(pkg), []);
    const historical = /[\\/]history[\\/](?:ef819f3|0664cc3)-office\.cjs$/.test(process.argv[1]!);
    assert.equal(calls, historical ? 20 : 1);
    assert.equal(opens, rust ? 1 : 0);
    assert.equal(result.images, 20);
    assert.equal(result.recoded, 20);
    assert.equal(result.deduped, 19);
    assert.ok(!pkg.has("ppt/media/duplicate20.jpg"));
    assert.ok(strFromU8(pkg.get(rel)!).includes("media/image1.jpg"));
    assert.equal(hash(input.bytes), before);
    for (const [name, original] of Object.entries(parts)) {
      if (name.endsWith(".xml"))
        assert.equal(hash(pkg.get(name)!), hash(original));
    }
    const encoded = pkg.get("ppt/media/image1.jpg")!;
    const { info } = await sharp(encoded)
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.equal(info.width * info.height, 1200 * 800);
    console.log({
      ms,
      cpuMs: (user + system) / 1000,
      calls,
      rss,
      sampledRSS,
      maxRSS,
      bytes: result.bytes.length,
      photo: hash(encoded),
    });
  }
}
void main();
