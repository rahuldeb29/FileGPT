// Offline only. Evaluate file-compatible lexical retrieval on previously
// exposed development prompts. A candidate is never an executable plan.
import { readFileSync } from "node:fs";
import { EXAMPLES } from "@/core/language/examples";
import { interpret } from "@/core/language/interpret";
import type { UKind } from "@/core/docs/kinds";
import { operations } from "../tests/language/registry-matrix";

const rows: {
  text: string;
  kind: UKind;
  expect: string;
  name: string;
  ref: number;
}[] = JSON.parse(readFileSync("tests/language/blind-attachments.json", "utf8"));
function vector(text: string) {
  const grams = new Set<string>();
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    const s = " " + word + " ";
    for (let i = 2; i < s.length; i++) grams.add(s.slice(i - 2, i + 1));
  }
  return grams;
}
const catalog = operations.flatMap((id) => {
  const ex = EXAMPLES[id];
  return ex && ex.files.length === 1
    ? [{ id, kind: ex.files[0], grams: vector(id + " " + ex.say) }]
    : [];
});
const times: number[] = [];
let correct = 0,
  requests = 0,
  misses = 0,
  rescued = 0,
  falseHints = 0,
  negative = 0;
for (const row of rows) {
  const { kind, text, name } = row;
  if (row.expect.includes(",")) continue;
  const chosen = {
    kind,
    name,
    id: "chosen",
    pages: 6,
    width: 800,
    height: 600,
  };
  const r = interpret(text, {
    files: row.ref
      ? [{ ...chosen, name: "other." + kind, id: "other" }, chosen]
      : [chosen],
  });
  const start = performance.now();
  const tokens = vector(text.replaceAll(name, ""));
  const ranked = catalog
    .filter((c) => c.kind === kind)
    .map(({ id, grams }) => {
      const hits = [...grams].filter((t) => tokens.has(t)).length;
      return { id, score: hits / Math.sqrt(tokens.size * grams.size) };
    })
    .sort((a, b) => b.score - a.score);
  const hit =
    ranked[0]?.score > 0 && ranked[0].score !== ranked[1]?.score
      ? ranked[0].id
      : null;
  times.push(performance.now() - start);
  const expected = row.expect.split(" ")[0];
  if (expected === "unsupported" || expected === "clarify") {
    negative++;
    if (hit) falseHints++;
  } else {
    requests++;
    if (hit === expected) correct++;
    if (r.status !== "ready") {
      misses++;
      if (hit === expected) rescued++;
    }
  }
}
times.sort((a, b) => a - b);
console.log({
  correct,
  requests,
  misses,
  rescued,
  falseHints,
  negative,
  medianMs: times[Math.floor(times.length / 2)],
});
