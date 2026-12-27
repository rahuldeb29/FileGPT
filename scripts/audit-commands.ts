/** Open diagnostics, separate from the frozen first-attempt test. */
import { writeFileSync } from "node:fs";
import { audit, axes, operations } from "../tests/language/registry-matrix";
import { BY_HAND } from "@/core/language/examples";

const results = operations.map((id) => ({ id, checks: audit(id) }));
const totals = axes.map(
  (_, i) => results.filter((row) => row.checks[i].verdict === "match").length,
);
const lines = [
  "# Registry language audit",
  "",
  "Run `node --import tsx scripts/audit-commands.ts` to regenerate. The open diagnostic set compares the compiled engine tasks, inputs, output types and parameters with independently specified reference steps. Direct cases include catalog examples. Follow-ups start after another conversion. Multi adds a distractor in focus. Only requires explicit scope. Chains append an archive operation. These are planning checks. See the separate execution benchmark for actual exports.",
  "",
  "A match means the full task sequence agreed. Wrong means a different plan was offered. Manual marks an attempted plan for a manual-only tool. Error indicates a test or compilation problem and earns no credit. PDF deletion uses the organization engine.",
  "",
  "| Operation | " + axes.join(" | ") + " |",
  "|---|" + "---|".repeat(axes.length),
  ...results.map(
    ({ id, checks }) =>
      "| " + id + " | " + checks.map((c) => c.verdict).join(" | ") + " |",
  ),
  "| Matches | " + totals.join(" | ") + " |",
  "",
  "## Manual and shared routes",
  ...Object.entries(BY_HAND)
    .filter(
      ([id]) =>
        id === "pdf-delete-pages" ||
        !results
          .find((row) => row.id === id)
          ?.checks.some((c) => c.verdict === "match"),
    )
    .map(([id, why]) => "- " + id + " — " + why),
  "",
  "## Nonmatching cases",
  ...results.flatMap(({ id, checks }) =>
    checks
      .filter((c) => c.verdict !== "match")
      .map(
        (c) =>
          "- " +
          id +
          " (" +
          c.axis +
          ", " +
          c.verdict +
          ") " +
          JSON.stringify(c.prompt) +
          " — " +
          c.detail,
      ),
  ),
  "",
];
writeFileSync("docs/REGISTRY_AUDIT.md", lines.join("\n"));
console.log({
  operations: operations.length,
  totals,
  any: results.filter((row) => row.checks.some((c) => c.verdict === "match"))
    .length,
});
if (results.some((row) => row.checks.some((c) => c.verdict === "error")))
  process.exitCode = 1;
