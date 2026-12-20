/** Scores the language engine on tests/language/unseen.json. Usage: npx tsx scripts/language-eval.ts [--all] */
import { readFileSync } from "node:fs";
import { scoreAny, summary, type Unseen } from "../tests/language/canon";

const { note, ...groups } = JSON.parse(
  readFileSync("tests/language/unseen.json", "utf8"),
) as { note: string[] } & Record<string, Unseen[]>;
for (const [name, cases] of Object.entries(groups)) {
  const scores = cases.map(scoreAny);
  console.log(name, JSON.stringify(summary(scores)));
  for (const [i, s] of scores.entries())
    if (!s.exact || process.argv.includes("--all"))
      console.log(
        `  ${s.exact ? "ok  " : s.status === "ready" ? "WRONG" : "miss"} [${cases[i]!.ws}] ${cases[i]!.text}\n        want ${cases[i]!.want}\n        got  ${s.status}: ${s.got}`,
      );
}
