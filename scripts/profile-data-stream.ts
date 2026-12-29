// One process per sample. Example: node --expose-gc --import tsx scripts/profile-data-stream.ts csv 500000
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cleanCsv, csvToJson, delimitedConvert } from "../src/engines/data";

const [, , operation = "csv", count = "100000"] = process.argv;
assert.ok(["csv", "tsv", "clean"].includes(operation));
const rows = Number(count);
assert.ok(Number.isSafeInteger(rows) && rows > 0);
const header = Buffer.from("id,name,active\r\n");
const line = Buffer.from('00041,"Café, 😀\r\n東京",true\r\n');
// Allocate the source directly. Building one giant fixture string first
// would contaminate the process high-water mark we're trying to measure.
const bytes = Buffer.allocUnsafe(header.length + line.length * rows);
header.copy(bytes);
bytes.fill(line, header.length);
const input = { name: "text.csv", bytes };
const digest = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const sourceHash = digest(bytes);
const expected = createHash("sha256");
if (operation === "csv") {
  const item = JSON.stringify(
    [{ id: "00041", name: "Café, 😀\r\n東京", active: true }],
    null,
    2,
  ).slice(2, -2);
  expected.update("[\n" + item);
  for (let i = 1; i < rows; i++) expected.update(",\n" + item);
  expected.update("\n]\n");
} else {
  expected.update(operation === "tsv" ? "id\tname\tactive\r\n" : "id,active\r\n");
  const record = operation === "tsv"
    ? '00041\t"Café, 😀\r\n東京"\ttrue\r\n'
    : "00041,true\r\n";
  for (let i = 0; i < rows; i++) expected.update(record);
}
global.gc?.();
const baseline = process.memoryUsage();
const prePeak = process.resourceUsage().maxRSS * 1024;
const cpu = process.cpuUsage();
const start = performance.now();
const result =
  operation === "csv"
    ? csvToJson(input, { header: true, delimiter: ",", types: true })
    : operation === "tsv"
      ? delimitedConvert(input, "\t")
      : cleanCsv(input, {
          trim: true,
          dedupe: false,
          dropEmpty: true,
          columns: "id,active",
        });
const elapsedMs = performance.now() - start;
const cost = process.cpuUsage(cpu);
const peak = process.resourceUsage().maxRSS * 1024;
const after = process.memoryUsage();
const output = result.outputs[0]!.bytes;
assert.equal(digest(output), expected.digest("hex"));
assert.equal(digest(input.bytes), sourceHash);
assert.equal(result.facts?.[operation === "clean" ? "Rows out" : "Rows"],
  operation === "tsv" ? rows + 1 : rows);
console.log(JSON.stringify({
  node: process.version,
  operation,
  rows,
  inputBytes: input.bytes.length,
  outputBytes: output.length,
  elapsedMs,
  cpuMs: (cost.user + cost.system) / 1000,
  baselineRss: baseline.rss,
  baselinePeakRss: prePeak,
  peakRss: peak,
  endRss: after.rss,
  baselineHeap: baseline.heapUsed,
  endHeap: after.heapUsed,
}));
