/** Previously exposed benchmark, now used for development. See docs/LANGUAGE_EVALUATION.md. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { interpret } from "@/core/language/interpret";
import { compileWorkflow, type Artifact, type Stage } from "@/core/workflow";
import { sniffUniversal, type UKind } from "@/core/docs/kinds";
import { runDocOp, type RunInput } from "@/engines/run";
import { image } from "../mcp/image";
import { nodePlatform } from "../mcp/platform";

type Request = {
  text: string;
  kind: UKind;
  expect: string;
  name: string;
  ref: 0 | 1;
};

const raw = readFileSync(
  "tests/language/blind-attachments.json",
  "utf8",
).replace(/\r\n/g, "\n");
const digest = createHash("sha256").update(raw).digest("hex");
assert.equal(
  digest,
  "0930417b884d11cfcb4941d724dd6f7a5a1b48784fb641c7c11ba298e780320b",
);
const rows: Request[] = JSON.parse(raw);
assert.equal(new Set(rows.map((r) => r.text.toLowerCase())).size, 559);

const fixtures: Partial<Record<UKind, string>> = {
  png: "alpha.png",
  jpeg: "photo.jpg",
  pdf: "docs/text-3p.pdf",
  docx: "docs/report-a.docx",
  pptx: "docs/deck-a.pptx",
  xlsx: "docs/sales.xlsx",
  zip: "docs/bundle.zip",
  csv: "docs/people.csv",
  tsv: "docs/people.tsv",
  json: "docs/people.json",
  yaml: "docs/config.yaml",
  xml: "docs/catalog.xml",
};
// Fix eligibility by expected operations, before seeing whether a plan was found.
const external =
  /^(?:pdf-(?:ocr|to-)|video-|image-background|(?:pptx|xlsx|docx)-to-pdf)/;
const samples = new Map<UKind, Uint8Array>();
for (const [kind, path] of Object.entries(fixtures)) {
  const bytes = readFileSync("tests/fixtures/" + path);
  assert.equal(sniffUniversal(bytes, path), kind);
  samples.set(kind as UKind, bytes);
}

function filesFor(r: Request): Artifact[] {
  const picture = r.kind === "png" || r.kind === "jpeg";
  const file: Artifact = {
    id: "chosen",
    kind: r.kind,
    name: r.name,
    bytes: samples.get(r.kind)?.length ?? 500000,
    ...(picture
      ? {
          width: r.kind === "png" ? 640 : 1600,
          height: r.kind === "png" ? 480 : 1067,
        }
      : {}),
    ...(r.kind === "pdf" ? { pages: 3 } : {}),
  };
  return r.ref
    ? [{ ...file, id: "other", name: "Old copy." + r.kind }, file]
    : [file];
}

// The labelled tasks are unary. Track source identity across all generated ids
// and pass-throughs, including when a stage changes output order.
function describe(files: readonly Artifact[], stages: Stage[]) {
  let sources = files.map((f) => [f.id]);
  return stages.flatMap((stage) => {
    const next: string[][] = [];
    const ops = stage.tasks.flatMap((task) => {
      const ids = task.indices.flatMap((i) => sources[i]);
      task.ids.forEach(() => next.push(ids));
      if (task.engine === "keep") return [];
      return [
        {
          id: "id" in task ? task.id : task.engine,
          files: ids,
          params: ("params" in task ? task.params : {}) as Record<
            string,
            unknown
          >,
        },
      ];
    });
    sources = next;
    return ops;
  });
}

async function execute(row: Request, stages: Stage[]) {
  const original = samples.get(row.kind)!;
  let file: RunInput = {
    name: row.name,
    kind: row.kind,
    bytes: Uint8Array.from(original),
  };
  const source = file.bytes;
  for (const stage of stages) {
    const tasks = stage.tasks.filter((t) => t.engine !== "keep");
    assert.equal(tasks.length, 1);
    const task = tasks[0];
    assert(task.engine === "image" || task.engine === "document");
    const p = task.params as Record<string, unknown>;
    const outputs = [];
    if (task.engine === "image") {
      outputs.push(await image(task.id, file, task.params));
    } else {
      const result = await runDocOp(task.id, [file], task.params, nodePlatform);
      assert(result.validation.ok);
      outputs.push(...result.outputs);
    }
    assert(outputs.length > 0);
    for (const out of outputs) {
      assert(out.bytes.length);
      const kind = sniffUniversal(out.bytes, out.name);
      if (
        /^(?:convert-|resize|compress-target|image-remove-metadata)/.test(
          task.id,
        )
      ) {
        const meta = await sharp(out.bytes).metadata();
        assert.equal(meta.format, task.output[0]);
        if (p.width) assert.equal(meta.width, p.width);
      }
      if (p.targetKB) assert(out.bytes.length <= Number(p.targetKB) * 1024);
      file = { ...out, kind };
    }
  }
  assert.deepEqual(source, Uint8Array.from(original));
}

async function main() {
  const counts: Record<string, [number, number]> = {};
  const score = (key: string, passed: boolean) => {
    const pair = (counts[key] ??= [0, 0]);
    pair[0] += Number(passed);
    pair[1]++;
  };
  const durations: number[] = [];
  const executionErrors: Record<string, number> = {};
  for (const row of rows) {
    const files = filesFor(row);
    const start = performance.now();
    const read = interpret(row.text, { files });
    const stages =
      read.status === "ready"
        ? compileWorkflow(read.over ?? files, read.plan)
        : [];
    durations.push(performance.now() - start);
    const ready = read.status === "ready";
    const wanted = row.expect.split(",").map((s) => {
      const [id, ...params] = s.split(" ");
      return { id, args: params.map((p) => p.split("=")) };
    });
    const expectedReady = !["clarify", "unsupported"].includes(row.expect);
    const got = describe(
      read.status === "ready" ? (read.over ?? files) : files,
      stages,
    );
    const intent =
      got.length === wanted.length &&
      wanted.every((w, i) => got[i].id === w.id);
    const resolved =
      got.length > 0 &&
      got.every((g) => g.files.length === 1 && g.files[0] === "chosen");
    const parameters = wanted.every((w, i) =>
      w.args.every(([k, v]) => String(got[i]?.params[k]) === v),
    );
    const exact = expectedReady
      ? intent && resolved && parameters
      : read.status === row.expect;
    score("exact", exact);
    score("incorrectReady", ready && !exact);
    if (ready) score("incorrectOfReady", !exact);
    if (!expectedReady) {
      score(row.expect, exact);
      continue;
    }
    score("intent", intent);
    score("files", resolved);
    if (row.ref) score("twoFiles", resolved);
    if (wanted.some((w) => w.args.length)) score("parameters", parameters);
    score("plan", exact);
    if (row.text.includes("@")) score("mentions", exact);
    if (wanted.length > 1) score("multiStep", exact);
    score("unnecessaryClarification", read.status === "clarify");
    if (wanted.some((w) => external.test(w.id))) continue;
    assert(samples.has(row.kind));
    let success = false;
    if (exact) {
      try {
        await execute(row, stages);
        success = true;
      } catch (e) {
        const key = row.expect + " " + String(e).slice(0, 120);
        executionErrors[key] = (executionErrors[key] ?? 0) + 1;
      }
      score("executionOfExact", success);
    }
    score("execution", success);
  }
  durations.sort((a, b) => a - b);
  const ms = (q: number) =>
    Number(durations[Math.floor(q * durations.length)].toFixed(3));
  console.log(
    JSON.stringify(
      { digest, counts, medianMs: ms(0.5), p95Ms: ms(0.95), executionErrors },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
