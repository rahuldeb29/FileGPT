// Matched decoder-only comparison. A new process per engine makes the
// process-wide high-water RSS comparable. All files are checked every run.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { unzipSync, zipSync } from "fflate";

const mode = process.argv[2];
const stored = process.argv.includes("--stored");
if (!mode) {
  for (const name of ["fflate", "rust"]) {
    const child = spawnSync(process.execPath, [process.argv[1], name], {
      stdio: "inherit",
    });
    if (child.status !== 0) throw Error(name);
  }
} else {
  const csv = Buffer.from(
    Array.from(
      { length: 120000 },
      (_, i) => i + ",item " + (i % 127) + "," + ((i * 33) % 607) + "\n",
    ).join(""),
  );
  const names = Array.from({ length: stored ? 6 : 8 }, (_, i) => "rows-" + i + ".csv");
  const bytes = zipSync(
    Object.fromEntries(names.map((name) => [name, csv])),
    { level: stored ? 0 : 6, mtime: new Date(2020, 0, 1) },
  );
  const start = performance.now();
  let api;
  if (mode === "rust") {
    const { hash } = JSON.parse(readFileSync("src/worker/rust-compression.json"));
    const binary = readFileSync(process.env.ZIP_MODULE ?? "public/rust/compression-" + hash + ".wasm");
    api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports;
  }
  const initMs = performance.now() - start;
  const decoder = new TextDecoder();
  let borrowed, scratch;
  function extract() {
    if (!api) {
      // Same central-directory pass as the default archive engine.
      unzipSync(bytes, { filter: () => false });
      return unzipSync(bytes);
    }
    if (api.prepare(bytes.length)) throw Error("prepare");
    borrowed = scratch = 0;
    const base = api.input_ptr();
    new Uint8Array(api.memory.buffer, base, bytes.length).set(bytes);
    const count = api.zip_open();
    if (count !== names.length) throw Error("zip_open " + count);
    const entries = Object.create(null);
    for (let i = 0; i < count; i++) {
      const name = decoder.decode(
        new Uint8Array(api.memory.buffer, api.zip_name_ptr(i), api.zip_name_len(i)),
      );
      if (api.zip_extract(i)) throw Error(name);
      const ptr = api.output_ptr(), length = api.output_len();
      if (ptr >= base && ptr + length <= base + bytes.length) borrowed += length;
      else scratch += length;
      entries[name] = new Uint8Array(
        api.memory.buffer, api.output_ptr(), api.output_len(),
      ).slice();
    }
    return entries;
  }
  const times = [];
  const rssStart = process.memoryUsage().rss;
  const linear = [];
  const cpu = process.cpuUsage();
  for (let i = 0; i < 6; i++) {
    const t = performance.now();
    const entries = extract();
    times.push(performance.now() - t);
    for (const name of names) {
      if (!csv.equals(entries[name])) throw Error(name);
    }
    if (api) linear.push(api.memory.buffer.byteLength);
  }
  const usage = process.cpuUsage(cpu);
  console.log(JSON.stringify({
    mode, stored, borrowed, scratch, node: process.version, input: bytes.length, output: names.length * csv.length,
    initMs, times, warmMedianMs: times.slice(1).sort((a,b) => a-b)[2],
    linear, rssStart, peakProcessRss: process.resourceUsage().maxRSS * 1024,
    endRss: process.memoryUsage().rss, cpuMs: (usage.user + usage.system) / 1000,
  }));
}
