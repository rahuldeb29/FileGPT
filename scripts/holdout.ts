import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import sharp from "sharp";
import { interpret } from "@/core/language/interpret";
import { compileWorkflow, type Artifact, type Stage } from "@/core/workflow";
import { rows } from "../tests/language/holdout-matrix";
import { image } from "../mcp/image";

const digest = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
assert.equal(
  digest,
  "de5dcd50f507bf621a50dd3ffa9949b9afc1e057ce739ad6c2549622f7f22c01",
);
assert.equal(new Set(rows.map((r) => r.text.toLowerCase())).size, 1376);

function flatten(files: readonly Artifact[], stages: Stage[]) {
  let lineage = files.map((f) => [f.id]);
  return stages.flatMap((s) => {
    const next: string[][] = [];
    const ops = s.tasks.flatMap((t) => {
      const sources = t.indices.flatMap((i) => lineage[i]);
      t.ids.forEach(() => next.push(sources));
      if (t.engine === "keep") return [];
      const args = (
        "params" in t ? t.params : t.engine === "arrange" ? t.steps[0] : {}
      ) as Record<string, unknown>;
      return [{ id: "id" in t ? t.id : t.engine, sources, args }];
    });
    lineage = next;
    return ops;
  });
}

const counts: Record<string, [number, number]> = {};
function score(k: string, v: boolean) {
  const pair = (counts[k] ??= [0, 0]);
  pair[0] += Number(v);
  pair[1]++;
}
const timings: number[] = [];
async function run() {
  const png = await sharp({
    create: { width: 1600, height: 900, channels: 3, background: "#362918" },
  })
    .png()
    .toBuffer();
  for (const { context, text, expected, correction } of rows) {
    const start = performance.now();
    const r = interpret(text, context);
    const ready = r.status === "ready";
    const inputs = ready ? (r.over ?? context.files) : context.files;
    const stages = ready ? compileWorkflow(inputs, r.plan) : [];
    timings.push(performance.now() - start);
    const actual = flatten(inputs, stages);
    let exact = false;
    if (typeof expected === "string") {
      exact = r.status === expected;
      score(expected, exact);
    } else {
      const sameLength = actual.length === expected.length;
      const intent =
        sameLength && expected.every((e, i) => e.id === actual[i].id);
      const files =
        sameLength &&
        expected.every((e, i) =>
          isDeepStrictEqual(e.sources, actual[i].sources),
        );
      const args = expected.every((e, i) =>
        Object.entries(e.args ?? {}).every(
          ([key, val]) => actual[i]?.args[key] === val,
        ),
      );
      const version =
        !correction ||
        (ready && isDeepStrictEqual(r.over, context.last?.files));
      exact = intent && files && args && version;
      score("intentInOrder", intent);
      score("fileLineage", files);
      score("workflow", exact);
      if (expected.some((e) => e.args)) score("parameters", args);
      if (expected.some((e) => e.args?.targetKB))
        score("sizeConstraints", args);
      if (correction) score("revision", exact);
      if (expected.length > 1) score("multiStep", exact);
      if (text.includes("@")) score("attachment", exact);
      score("unnecessaryClarification", r.status === "clarify");
      if (
        expected.length === 1 &&
        expected[0].id === "convert-webp" &&
        context.files.every((f) => f.kind === "png")
      ) {
        let success = false;
        if (exact) {
          try {
            const out = await image(
              "convert-webp",
              {
                bytes: Uint8Array.from(png),
                name: inputs.find((f) => f.id === "chosen")!.name,
                kind: "png",
              },
              actual[0].args,
            );
            const check = sharp(out.bytes);
            const meta = await check.metadata();
            await check.stats();
            success =
              meta.format === "webp" &&
              meta.width === 1600 &&
              meta.height === 900;
          } catch {
            success = false;
          }
          score("webpOfExact", success);
        }
        score("webpEndToEnd", success);
      }
    }
    score("overall", exact);
    score("incorrectReady", ready && !exact);
    if (ready) score("incorrectOfReady", !exact);
  }
  timings.sort((a, b) => a - b);
  const ms = (q: number) =>
    +timings[Math.ceil(timings.length * q) - 1].toFixed(3);
  console.log(
    JSON.stringify(
      { digest, counts, medianMs: ms(0.5), p95Ms: ms(0.95) },
      null,
      2,
    ),
  );
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
