import { interpret, type Context } from "../src/core/language/interpret";
import { compileWorkflow } from "../src/core/workflow";
const pdf = { id: "p", kind: "pdf", name: "resume.pdf", pages: 8 } as const;
const png = {
  id: "i",
  kind: "png",
  name: "2023-03-28 (6).png",
  width: 800,
  height: 600,
} as const;
const context = { files: [pdf] };
const previous = interpret("compress below 500 KB", context);
if (previous.status !== "ready") throw Error("Missing context");
const cases: [string, string, Context][] = [
  ["simple", "Compress this PDF", context],
  [
    "complex",
    "Remove page 4 and rotate page 5 clockwise then compress below 500 KB",
    context,
  ],
  [
    "mention",
    '@"2023-03-28 (6).png" convert it to webp',
    { files: [pdf, png] },
  ],
  ["followup", "Actually, make it 300 KB", previous.next],
];
for (const [name, command, c] of cases) {
  const interpretMs: number[] = [],
    compileMs: number[] = [];
  for (let i = 0; i < 101; i++) {
    const t = performance.now();
    const r = interpret(command, c);
    interpretMs.push(performance.now() - t);
    if (r.status !== "ready") {
      console.error(command, r.message);
      process.exitCode = 1;
      break;
    }
    const start = performance.now();
    compileWorkflow(r.over ?? c.files, r.plan);
    compileMs.push(performance.now() - start);
  }
  const stats = (xs: number[]) => {
    const sorted = xs.slice(1).sort((a, b) => a - b);
    return [xs[0], sorted[49], sorted[94]].map((n) => n?.toFixed(3));
  };
  console.log(name, stats(interpretMs), stats(compileMs));
}
