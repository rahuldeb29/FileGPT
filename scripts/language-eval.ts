/**
 * Scores the language engine on the frozen evaluation sets.
 * Usage: npx tsx --tsconfig tsconfig.json scripts/language-eval.ts [--all] [unseen … unseen8]
 */
import { readFileSync } from "node:fs";
import { scoreAny, summary, type Unseen } from "../tests/language/canon";

const asked = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const groups: Record<string, Unseen[]> = {};
for (const file of asked.length
  ? asked
  : [
      "unseen",
      "unseen2",
      "unseen3",
      "unseen4",
      "unseen5",
      "unseen6",
      "unseen7",
      "unseen8",
    ]) {
  const { note, ...sets } = JSON.parse(
    readFileSync(`tests/language/${file}.json`, "utf8"),
  ) as { note: string[] } & Record<string, Unseen[]>;
  void note;
  Object.assign(groups, sets);
}
for (const [name, cases] of Object.entries(groups)) {
  const scores = cases.map(scoreAny);
  console.log(name, JSON.stringify(summary(scores)));
  for (const [i, s] of scores.entries())
    if (!s.exact || process.argv.includes("--all"))
      console.log(
        `  ${s.exact ? "ok  " : s.status === "ready" ? "WRONG" : "miss"} [${cases[i]!.ws}] ${cases[i]!.text}\n        want ${cases[i]!.want}\n        got  ${s.status}: ${s.got}`,
      );
}
