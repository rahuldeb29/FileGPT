// Run in fresh Node processes with --expose-gc --import tsx and snapshots or journal.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { serialize } from "node:v8";
import { createHash } from "node:crypto";
import { moveItems, rotateItems } from "../src/core/organizer/commands";
import { arrange } from "../src/core/organizer/arrange";
import { initHistory, commit, undo, redo } from "../src/core/organizer/history";
import { organizerJournal } from "../src/core/organizer/journal";
import type { Entry } from "../src/app/components/HomeWorkspace";
import {
  archiveVersion,
  originalUpload,
  RESULT_HISTORY_LIMIT,
  restoreVersion,
  WorkspaceBytes,
  type Version,
} from "../src/app/components/workspaceHistory";

const mode = process.argv[2];
assert(mode === "snapshots" || mode === "journal");
const compact = mode === "journal";
function collect() {
  assert(global.gc, "Use --expose-gc");
  global.gc();
  global.gc();
  return process.memoryUsage();
}
const elapsed = (start: number) => +(performance.now() - start).toFixed(2);

function organizer() {
  const initial = arrange([{ name: "source.pdf", count: 2000 }], [], "pdf");
  const start = collect();
  let peak = start.heapUsed;
  let h = initHistory(initial, compact ? organizerJournal : undefined);
  const begin = performance.now();
  for (let i = 0; i < 200; i++) {
    const prev = h.present.state;
    const ids = [prev.order[i * 3]];
    const next =
      i % 2 ? rotateItems(prev, ids, 90) : moveItems(prev, ids, 1999 - i);
    h = commit(h, next, i % 2 ? "Rotate" : "Move");
    peak = Math.max(peak, process.memoryUsage().heapUsed);
  }
  const commitMs = elapsed(begin);
  const retained = collect();
  const snapshots = h.past.filter((frame) => "state" in frame).length;
  // Preserve shared references. Exclude runtime callbacks in both modes.
  const bytes = serialize({
    past: h.past,
    present: h.present,
    future: h.future,
    position: h.position,
  }).byteLength;
  const final = h.present;
  const t = performance.now();
  while (h.past.length) h = undo(h);
  const undoMs = elapsed(t);
  assert.deepEqual(h.present.state, initial);
  const r = performance.now();
  while (h.future.length) h = redo(h);
  const redoMs = elapsed(r);
  assert.deepEqual(h.present, final);
  const digest = createHash("sha256")
    .update(JSON.stringify(final))
    .digest("hex");
  return {
    snapshots,
    bytes,
    peakHeapDelta: peak - start.heapUsed,
    retainedHeapDelta: retained.heapUsed - start.heapUsed,
    commitMs,
    undoMs,
    redoMs,
    digest,
  };
}

function result(index: number, previous?: Version): Version {
  const bytes = new Uint8Array(2 * 1024 * 1024);
  Buffer.from(bytes.buffer).fill("x,1\n");
  bytes[0] = 65 + index;
  const id = String(index);
  const file = new File([bytes], id + ".csv");
  const item: Entry = {
    id,
    artifact: "table",
    bytes,
    file,
    made: index > 0,
    kind: "csv",
    upload: compact ? originalUpload(previous?.selection.items[0]) : undefined,
  };
  return {
    selection: { ids: [id], items: [item] },
    label: "export",
    stamp: index,
    memory: {
      focus: [id],
      placed: [],
      base: previous && [...previous.selection.items],
    },
  };
}

async function home() {
  const start = collect();
  const past: Version[] = [];
  let current = result(0);
  let peak = start.arrayBuffers;
  const begin = performance.now();
  for (let i = 1; i <= RESULT_HISTORY_LIMIT; i++) {
    past.push(compact ? archiveVersion(current) : current);
    current = result(i, current);
    peak = Math.max(peak, process.memoryUsage().arrayBuffers);
  }
  const buildMs = elapsed(begin);
  const retained = collect();
  const held = new Set(
    [...past, current]
      .flatMap((v) => [...v.selection.items, ...(v.memory.base ?? [])])
      .flatMap((e) => (e.bytes ? [e.bytes] : [])),
  );
  const activeBufferBytes = [...held].reduce((n, b) => n + b.length, 0);
  const digest = createHash("sha256");
  let travelMs = 0;
  for (const saved of past.reverse()) {
    const travel = performance.now();
    const restored = compact
      ? await restoreVersion(
          saved,
          [...current.selection.items, ...(current.memory.base ?? [])],
          () => false,
        )
      : saved;
    travelMs += performance.now() - travel;
    assert(restored);
    current = restored;
    const data = current.selection.items[0].bytes!;
    assert.equal(data[0], 65 + current.stamp);
    assert.equal(data.length, 2 * 1024 * 1024);
    digest.update(data);
    for (const input of current.memory.base ?? []) digest.update(input.bytes!);
  }
  return {
    activeBufferBytes,
    peakArrayBufferDelta: peak - start.arrayBuffers,
    retainedArrayBufferDelta: retained.arrayBuffers - start.arrayBuffers,
    buildMs,
    travelMs: +travelMs.toFixed(2),
    digest: digest.digest("hex"),
  };
}

function batch() {
  const png = readFileSync("tests/fixtures/alpha.png");
  const pool = new WorkspaceBytes();
  const entries: Entry[] = [];
  const t = performance.now();
  for (let i = 0; i < 96; i++) {
    const id = String(i);
    const bytes = new Uint8Array(png);
    const file = new File([bytes], id + ".png");
    const entry: Entry = {
      id,
      file,
      bytes,
      kind: "png",
      pixel: {
        name: file.name,
        size: file.size,
        width: 1,
        height: 1,
        format: "png",
        mime: "image/png",
        label: "PNG",
        warnings: [],
      },
    };
    entries.push(compact ? pool.share(entry) : entry);
  }
  const loadMs = elapsed(t);
  const unique = new Set(entries.map((e) => e.bytes));
  assert.equal(unique.size, compact ? 1 : entries.length);
  assert.equal(new Set(entries.map((e) => e.file)).size, entries.length);
  for (const e of entries) assert(png.equals(e.bytes!));
  return { activeBufferBytes: unique.size * png.length, loadMs };
}

async function main() {
  console.log({
    mode,
    node: process.version,
    organizer: organizer(),
    home: await home(),
    batch: batch(),
  });
}
void main();
