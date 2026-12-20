import { it, expect } from "vitest";
import { compileWorkflow, simulate } from "@/core/workflow";
import { parseCommand } from "@/core/assistant";
import { interpret } from "@/core/language/interpret";
import { describePlan } from "@/core/language/describe";
import { dominantColor } from "@/core/color";
import { original, resolve } from "@/core/layers";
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
    { id: "logo", name: "logo.png", kind: "png" },
    { id: "mine", name: "my imge.png", kind: "png" },
    { id: "third", name: "third.jpg", kind: "jpeg" },
  ] as const;
  const read = (text: string) => interpret(text, { files });
  expect(
    read("Convert all pngs to webp except the logo and compress below 50kb."),
  ).toMatchObject({
    status: "ready",
    plan: [
      { op: "convert", format: "webp", on: ["mine"] },
      { op: "compress", targetKB: 50, on: ["mine"] },
    ],
  });
  expect(read('Convert @"my imge.png" to WebP')).toMatchObject({
    plan: [{ on: ["mine"] }],
  });
  expect(interpret("Compress @missing.png to 20kb", { files }).status).toBe(
    "clarify",
  );
});
it("keeps files that were left out of group instructions until they are named", () => {
  const files = [
    { id: "a", name: "a.png", kind: "png" },
    { id: "b", name: "b.png", kind: "png" },
    { id: "c", name: "harbour.png", kind: "png" },
  ] as const;
  const context = { files, focus: ["a", "b"], unticked: ["c"] };
  expect(interpret("Convert all images to WebP", context)).toMatchObject({
    plan: [{ on: ["a", "b"] }],
  });
  expect(interpret("Convert harbour.png to WebP", context)).toMatchObject({
    plan: [{ on: ["c"] }],
  });
});
it("still finds a renamed result by the name it was added with", () => {
  const files = [
    {
      id: "a",
      name: "qa-blue-small.jpg",
      aliases: ["qa-blue.png"],
      kind: "jpeg",
    },
    { id: "b", name: "qa-red.jpg", kind: "jpeg" },
  ] as const;
  expect(interpret("Convert qa-blue.png to WebP", { files })).toMatchObject({
    plan: [{ on: ["a"] }],
  });
});
it("labels come from the plan and follow renamed files", () => {
  const files = [
    { id: "p", name: "qa-A.pdf", kind: "pdf", pages: 4 },
    { id: "b", name: "qa-blue.jpg", kind: "jpeg" },
    { id: "r", name: "qa-red.jpg", kind: "jpeg" },
  ] as const;
  const reading = interpret(
    "Insert qa-blue.jpg as page 2 and qa-red.jpg as page 5, then compress the PDF under 700 KB.",
    { files },
  );
  if (reading.status !== "ready") throw Error(reading.status);
  expect(describePlan(reading.plan, files)).toEqual([
    "Insert qa-blue.jpg as page 2",
    "Insert qa-red.jpg as page 5",
    "Compress qa-A.pdf below 700 KB",
  ]);
  expect(simulate(files, reading.plan)[0]).toMatchObject({ pages: 6 });
});
it("moves a picture's own page instead of leaving a blank one", () => {
  const source = (id: string) => ({ id, name: id, bytes: new Uint8Array(1) });
  const images = [source("blue")];
  const inserted = resolve(
    [{ op: "place", mode: "new", image: 1, page: 2 }],
    images,
    original(source("book"), 3),
  );
  const [change] = inserted.changes;
  const state = {
    bytes: new Uint8Array(1),
    pages: inserted.pages,
    layers: [
      {
        id: change!.id,
        source: "blue",
        pageId: change!.pageId,
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        turn: 0,
      },
    ],
  };
  const moved = resolve(
    [{ op: "place", mode: "move", image: 1, page: "last" }],
    images,
    state,
  );
  expect(moved.pages.map((p) => p.original)).toEqual([0, 1, 2, null]);
  expect(moved.changes[0]).toMatchObject({ carried: true, index: 3 });
  const gone = resolve(
    [{ op: "place", mode: "delete", image: 1 }],
    images,
    state,
  );
  expect(gone.pages.map((p) => p.original)).toEqual([0, 1, 2]);
});
it("pages keep their pictures when a later step moves or removes pages", () => {
  const files = [
    { id: "p", name: "book.pdf", kind: "pdf", pages: 6 },
    { id: "b", name: "blue.jpg", kind: "jpeg" },
  ] as const;
  const placed = [{ image: "b", page: 5, own: true, baked: true }];
  const first = interpret("Delete page 1", { files, placed });
  if (first.status !== "ready") throw Error(first.status);
  expect(first.next.placed).toMatchObject([{ image: "b", page: 4 }]);
  expect(
    interpret("Move that image to the last page", first.next),
  ).toMatchObject({ plan: [{ op: "move", from: 4, to: "last" }] });
});
it("names a colour only when most of the picture has it", () => {
  const fill = (...colors: [number, number, number][]) =>
    new Uint8ClampedArray(colors.flatMap((c) => [...c, 255]));
  const named: [string, [number, number, number]][] = [
    ["blue", [30, 80, 200]],
    ["red", [200, 30, 40]],
    ["green", [40, 150, 60]],
    ["orange", [240, 140, 30]],
    ["yellow", [240, 220, 40]],
    ["white", [250, 250, 250]],
    ["black", [10, 10, 12]],
    ["gray", [128, 128, 130]],
    ["brown", [120, 70, 30]],
  ];
  for (const [name, color] of named)
    expect(dominantColor(fill(color, color))).toBe(name);
  expect(
    dominantColor(fill([200, 30, 40], [30, 80, 200], [40, 150, 60])),
  ).toBeUndefined();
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
