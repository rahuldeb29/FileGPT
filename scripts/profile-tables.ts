// Start a fresh process per direction, e.g.
// node --expose-gc --import tsx scripts/profile-tables.ts csv 100000
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { csvToJson, jsonToCsv } from "../src/engines/data";

const [, , direction, count = "100000"] = process.argv;
assert.ok(direction === "csv" || direction === "json");
const rows = Number(count);
assert.ok(Number.isSafeInteger(rows) && rows > 0);
const csv = direction === "csv";
const digest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

function fixture() {
  const expected = createHash("sha256");
  const lines: string[] = [];
  expected.update(csv ? "[\n" : "id,name,active,amount\r\n");
  for (let id = 0; id < rows; id++) {
    const name = "Åda, " + (id % 37);
    const active = id % 2 === 0;
    const amount = (id % 71) / 10;
    const record = { id, name, active, amount };
    const row = id + ',"' + name + '",' + active + "," + amount;
    if (csv) {
      lines.push(row);
      const item = JSON.stringify([record], null, 2).slice(2, -2);
      expected.update((id ? ",\n" : "") + item);
    } else {
      lines.push(JSON.stringify(record));
      expected.update(row + "\r\n");
    }
  }
  if (csv) expected.update("\n]\n");
  const bytes = Buffer.from(
    csv
      ? "id,name,active,amount\r\n" + lines.join("\r\n") + "\r\n"
      : "[" + lines.join(",") + "]",
  );
  return {
    input: { name: "table." + direction, bytes },
    expected: expected.digest("hex"),
  };
}

const { input, expected } = fixture();
const before = digest(input.bytes);
const times = [];
console.log({
  node: process.version,
  direction,
  rows,
  input: input.bytes.length,
  before,
  expected,
});
for (let i = 0; i < 3; i++) {
  global.gc?.();
  const start = process.memoryUsage();
  const cpu = process.cpuUsage();
  const t = performance.now();
  const result = csv
    ? csvToJson(input, { header: true, delimiter: "", types: true })
    : jsonToCsv(input, ",");
  const elapsed = performance.now() - t;
  const usage = process.cpuUsage(cpu);
  const end = process.memoryUsage();
  const peak = process.resourceUsage().maxRSS * 1024;
  const bytes = result.outputs[0]!.bytes;
  assert.equal(digest(bytes), expected);
  assert.equal(digest(input.bytes), before);
  assert.equal(result.facts?.Rows, rows);
  times.push(elapsed);
  console.log(
    JSON.stringify({
      elapsed,
      output: bytes.length,
      cpuMs: (usage.user + usage.system) / 1000,
      startRss: start.rss,
      peakProcessRss: peak,
      endRss: end.rss,
      startHeap: start.heapUsed,
      endHeap: end.heapUsed,
    }),
  );
}
console.log({ median: times.sort((a, b) => a - b)[1] });
