import { it, expect } from "vitest";
import { compileWorkflow, selectionFor } from "@/core/workflow";
import { parseCommand } from "@/core/assistant";
it("maps the workspace suggestions to validated local document tasks", () => {
  expect(
    compileWorkflow(["pdf"], parseCommand("Compress this PDF"))[0].tasks,
  ).toMatchObject([{ id: "pdf-compress", params: { preset: "balanced" } }]);
  expect(
    compileWorkflow(["pdf", "pdf"], parseCommand("Merge these PDFs"))[0].tasks,
  ).toMatchObject([{ id: "pdf-merge", indices: [0, 1] }]);
  expect(
    compileWorkflow(
      ["png", "jpeg"],
      parseCommand("Convert these images to PDF"),
    )[0].tasks,
  ).toMatchObject([{ id: "images-to-pdf", indices: [0, 1], output: ["pdf"] }]);
  expect(() =>
    compileWorkflow(["pdf"], parseCommand("Convert these images to PDF")),
  ).toThrow();
});

it("plans mixed Office files through a PDF merge to compression", () => {
  const stages = compileWorkflow(
    ["xlsx", "pdf", "docx"],
    parseCommand(
      "Convert all files to PDF and merge these PDFs then compress below 50kb",
    ),
  );
  expect(stages.map((s) => s.output)).toEqual([
    ["pdf", "pdf", "pdf"],
    ["pdf"],
    ["pdf"],
  ]);
  expect(
    stages[0].tasks.map((t) => (t.engine === "keep" ? t.engine : t.id)),
  ).toEqual(["xlsx-to-pdf", "keep", "docx-to-pdf"]);
  expect(stages[2].limit).toBe(50);
});
it("validates the complete image pipeline before generating a file", () => {
  const chain = parseCommand(
    "remove bacground from all photos nd resize them to 500px and convert to webp then create a zip",
  );
  expect(compileWorkflow(["png", "jpeg"], chain).map((s) => s.output)).toEqual([
    ["png", "png"],
    ["png", "png"],
    ["webp", "webp"],
    ["zip"],
  ]);
  expect(() => compileWorkflow(["png"], [...chain, { op: "word" }])).toThrow();
  expect(() => compileWorkflow(["png", "pdf"], chain)).toThrow();
});
it("scopes by filename and excludes an identified logo", () => {
  const files = [
    { name: "logo.png", kind: "png" },
    { name: "my imge.png", kind: "png" },
    { name: "third.jpg", kind: "jpeg" },
  ] as const;
  const plan = parseCommand(
    "Convert all pngs to webp except the logo and compress below 50kb.",
  );
  expect(selectionFor(files, plan)).toEqual([1]);
  expect(plan.slice(1)).toEqual([
    { op: "convert", format: "webp" },
    { op: "compress", targetKB: 50 },
  ]);
  const named = parseCommand('Convert @"my imge.png" to WebP');
  expect(selectionFor(files, named)).toEqual([1]);
  expect(() => selectionFor([...files, files[1]], named)).toThrow();
  expect(() =>
    selectionFor(files, parseCommand("Compress @missing.png to 20kb")),
  ).toThrow();
});
it("checks video and audio limits against the correct registry adapters", () => {
  expect(
    compileWorkflow(["mp4"], parseCommand("compress video to 100kb"))[0]
      .tasks[0],
  ).toMatchObject({ id: "video-compress", params: { targetKB: 100 } });
  expect(() =>
    compileWorkflow(["mp3"], parseCommand("compress audio under 3kb")),
  ).toThrow();
});
