/** Offline audit of the two frozen Qwen runs. Never loads a model or executes a plan. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { scoreAny, summary, type Unseen } from "../tests/language/canon";

type Run = {
  repo: string;
  dtype: string;
  load: number;
  rss: number;
  out: { text: string; ms: number; first: number }[];
};
type Saved = Unseen & {
  i: number;
  status: string;
  exact: boolean;
  got: string;
};
type Result = {
  status: string;
  exact: boolean;
  files: boolean;
  invented: boolean;
};

function read<T>(path: string, sha: string): T {
  const bytes = readFileSync(path);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), sha, path);
  return JSON.parse(bytes.toString("utf8"));
}

const [baselinePath, rewritePath, jsonPath] = process.argv.slice(2);
assert(jsonPath, "Expected parser3.json q25.plain.json q25.json.json");
const { human3: cases } = read<{ human3: Unseen[] }>(
  "tests/language/unseen3.json",
  "3277367bba1ceb1a0acd04db05eb478af6a1a22a44c3b24ee549cd000f05eb3a",
);
const saved = read<Saved[]>(
  baselinePath,
  "9b68985e71434c870421b945e6c10e49a701de6bccfa7b426ccb1160e6827f79",
);
const plain = read<Run>(
  rewritePath,
  "c3e26549a2202c0f7e5949317cc118f3155178567fd0919e8d844e1cbb7ff64a",
);
const json = read<Run>(
  jsonPath,
  "4a4f618dd72367a12644959978fb2238b64d312a3e99d4217f32a63f11c88b93",
);
for (const rows of [cases, saved, plain.out, json.out])
  assert.equal(rows.length, 99);

const scores = cases.map(scoreAny);
const baseline = scores.map((s, i) => {
  const c = cases[i],
    b = saved[i];
  assert.deepEqual(
    [i, c.ws, c.text, c.want, s.status, s.exact],
    [b.i, b.ws, b.text, b.want, b.status, b.exact],
  );
  if (s.status === "ready") assert.equal(s.got, b.got);
  return { status: b.status, exact: b.exact, files: s.files, invented: false };
});
console.log("Original scorer", summary(scores));

const labels = cases.map((c) => c.want.split("||").map((s) => s.trim()));
const required = labels.map(
  (options) => !options.some((w) => w === "ask" || w === "no"),
);
function abstain(i: number, status: string): Result {
  // As in canon.score, "no" accepts a clarification, "ask" requires one.
  const exact = labels[i].some(
    (w) =>
      (w === "no" && status === "unsupported") ||
      ((w === "no" || w === "ask") && status === "clarify"),
  );
  return { status, exact, files: false, invented: false };
}

let parsed = 0;
const structured = json.out.map(({ text }, i) => {
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return abstain(i, "invalid");
  }
  parsed++;
  // This run contains no nonempty plans. Never credit malformed reasons as abstentions.
  assert.deepEqual(v.steps, []);
  return abstain(
    i,
    v.why === "unclear"
      ? "clarify"
      : v.why === "unsupported"
        ? "unsupported"
        : "invalid",
  );
});

// Count only explicit numeric size, pixel or angle values absent from the request.
// Manual review of the flagged rows rules out equivalent units or implicit values.
const measurements = /\d+\s*(?:[km]b\b|px\b|degrees?\b|°)/i;
const rewrites = plain.out.map(({ text }, i) => {
  const command = text.trim().toLowerCase();
  if (command === "unclear" || command === "unsupported")
    return abstain(i, command === "unclear" ? "clarify" : "unsupported");
  const s = scoreAny({ ...cases[i], text });
  const invented = measurements.test(text) && !measurements.test(cases[i].text);
  if (invented && process.argv.includes("--details"))
    console.log(i, cases[i].text, "→", text, s.status);
  return { status: s.status, exact: s.exact, files: s.files, invented };
});
const hybrid = baseline.map((b, i) =>
  b.status === "clarify" && rewrites[i].status === "ready" ? rewrites[i] : b,
);
function report(name: string, rows: Result[]) {
  const ready = rows.filter((r) => r.status === "ready");
  const must = rows.filter((_, i) => required[i]);
  console.log(name, {
    exact: rows.filter((r) => r.exact).length,
    ready: ready.length,
    wrong: ready.filter((r) => !r.exact).length,
    invalid: rows.filter((r) => r.status === "invalid").length,
    required: must.length,
    questions: must.filter((r) => r.status === "clarify").length,
    unserved: must.filter((r) => r.status !== "ready").length,
    correctFiles: must.filter((r) => r.status === "ready" && r.files).length,
    invented: rows.filter((r) => r.invented).length,
    inventedReady: ready.filter((r) => r.invented).length,
  });
}
report("Parser", baseline);
report("Structured", structured);
report("Rewrite", rewrites);
report("Clarification fallback", hybrid);
console.log({ parsed });
for (const run of [plain, json]) {
  const times = run.out.map((r) => r.ms).sort((a, b) => a - b);
  console.log(run === plain ? "Rewrite" : "Structured", {
    loadMs: run.load,
    rss: run.rss,
    medianMs: times[49],
    p95Ms: times[94],
  });
}
