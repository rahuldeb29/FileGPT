import { describe, expect, it } from "vitest";
import { interpret, type Context } from "@/core/language/interpret";
import { compileWorkflow, type Artifact } from "@/core/workflow";

const photo: Artifact = {
  id: "photo",
  name: "pine.png",
  kind: "png",
  width: 1500,
  height: 1100,
  bytes: 3000 * 1024,
};
const other: Artifact = { ...photo, id: "other", name: "winter.png" };

describe("merge output and order", () => {
  const files: Artifact[] = [
    { id: "doc", name: "notes.docx", kind: "docx" },
    { id: "book", name: "totals.xlsx", kind: "xlsx" },
    { id: "deck", name: "slides.pptx", kind: "pptx" },
    { id: "pdf", name: "summary.pdf", kind: "pdf", pages: 4 },
  ];

  it.each(["Word document", "Excel spreadsheet", "presentation", "text file"])(
    "never substitutes PDF for an explicitly requested %s",
    (format) => {
      expect(
        interpret("merge @totals.xlsx and @notes.docx into one " + format, {
          files,
        }).status,
      ).not.toBe("ready");
    },
  );

  it.each([
    ["merge the spreadsheet with the Word file", ["book", "doc"]],
    ["combine @slides.pptx and @totals.xlsx", ["deck", "book"]],
  ] as const)(
    "confirms the output before converting unlike editable files in %s",
    (request, order) => {
      const question = interpret(request, { files });
      if (question.status !== "clarify" || !question.slot)
        throw Error("Missing output choice");
      expect(question.options).toContainEqual(
        expect.objectContaining({ value: "pdf" }),
      );
      const confirmed = ready(request, {
        files,
        answers: { [question.slot]: "pdf" },
      });
      expect(confirmed.plan).toEqual([
        { op: "pdf", on: order },
        { op: "merge", on: order },
      ]);
      expect(ready(request + " into one PDF", { files }).plan).toEqual(
        confirmed.plan,
      );
    },
  );

  it("preserves explicit PDF and editable same-kind merges", () => {
    const same = [files[0], { ...files[0], name: "memo.docx", id: "memo" }];
    expect(
      ready("merge both Word files into one Word document", { files: same })
        .plan,
    ).toEqual([{ op: "merge", on: ["doc", "memo"] }]);
    expect(
      ready("merge @notes.docx with @summary.pdf", { files }).plan,
    ).toEqual([
      { op: "pdf", on: ["doc"] },
      { op: "merge", on: ["doc", "pdf"] },
    ]);
  });
});

function ready(text: string, context: Context) {
  const reading = interpret(text, context);
  if (reading.status !== "ready") throw Error(text + " — " + reading.message);
  return reading;
}

describe("units and subjects survive normalization", () => {
  const files = [other, photo];
  it.each([
    "compress @pine.png below -120 KB",
    "compress @pine.png below −0.25 MB",
    "compress @pine.png below - 0.25 MB",
    "resize @pine.png to -500px wide",
    "resize @pine.png to 0x320 then compress it",
    "resize @pine.png to 320x0",
    "convert @pine.png to JPEG then compress it to -100 KB",
  ])("does not execute any part of %s", (text) => {
    expect(interpret(text, { files }).status).toBe("clarify");
  });
  it("checks corrections before replacing a valid setting", () => {
    const first = ready("compress @pine.png below 100 KB", { files });
    expect(interpret("actually -200 KB", first.next).status).toBe("clarify");
    expect(first.plan[0]).toMatchObject({ targetKB: 100 });
  });
  it.each([
    "compress @pine.png below .25 MB",
    "@pine.png ko 256kb tak compress karo",
    "is @pine.png ko 0.25mb se kam kar do",
    "sirf @pine.png ko 256kb se kum karo",
  ])("compiles the exact target and attachment for %s", (text) => {
    const plan = ready(text, { files, focus: [other.id] }).plan;
    expect(plan).toEqual([{ op: "compress", targetKB: 256, on: [photo.id] }]);
    expect(compileWorkflow(files, plan)[0].tasks).toContainEqual(
      expect.objectContaining({
        engine: "image",
        indices: [1],
        params: expect.objectContaining({ targetKB: 256 }),
      }),
    );
  });
  it("preserves the typed scope of conversions", () => {
    expect(ready("sirf @pine.png ko webp bana do", { files }).plan).toEqual([
      { op: "convert", format: "webp", on: [photo.id] },
    ]);
    const mixed: Artifact[] = [
      ...files,
      { id: "d", name: "report.pdf", kind: "pdf", pages: 1 },
    ];
    expect(
      ready("all images ko webp mein convert karo", { files: mixed }).plan,
    ).toEqual(ready("convert all images to webp", { files: mixed }).plan);
    expect(
      interpret("@pine.png ko webp bana do and email it", { files }).status,
    ).not.toBe("ready");
    expect(
      interpret("@missing.png ko 250kb tak compress karo", { files }).status,
    ).not.toBe("ready");
  });
  it("preserves names, page ranges and spelling corrections", () => {
    const renamed = { ...photo, name: "page -10.png" };
    expect(
      ready('rezise @"page -10.png" to 800px wide', { files: [other, renamed] })
        .plan,
    ).toEqual([{ op: "resize", width: 800, on: [photo.id] }]);
    const pdf = { id: "r", name: "a.pdf", kind: "pdf", pages: 6 } as const;
    expect(ready("remove pages 2 - 4", { files: [pdf] }).plan).toEqual([
      { op: "remove", start: 2, end: 4 },
    ]);
  });
});

describe("which version a follow-up acts on", () => {
  const files = [other, photo];
  const original = ready("compress @pine.png under 400 KB", { files });

  it.each([
    ["make it 130 KB instead", 130],
    ["I meant 0.5 MB", 512],
    ["instead make it 200 KB", 200],
    ["actually compress it to 150 KB", 150],
    ["make that less than 110 KB instead please", 110],
    ["no, below 185 KB", 185],
  ] as const)("replaces the previous limit in %s", (text, targetKB) => {
    const result = ready(text, original.next);
    expect(result.over).toBe(files);
    expect(result.plan).toEqual([{ op: "compress", targetKB, on: ["photo"] }]);
    expect(compileWorkflow(result.over!, result.plan)[0].tasks).toContainEqual(
      expect.objectContaining({
        engine: "image",
        indices: [1],
        params: expect.objectContaining({ targetKB }),
      }),
    );
    expect(original.plan[0]).toMatchObject({ targetKB: 400 });
  });

  it("preserves the other stages, selection and original version", () => {
    const first = ready("resize @pine.png to 720px wide", { files });
    const second = ready(
      "convert it to WebP then compress it to 300 KB",
      first.next,
    );
    const corrected = ready("make it 130 KB instead", second.next);
    expect(corrected.over).toBe(first.next.files);
    expect(corrected.next.originals).toBe(files);
    expect(corrected.plan).toEqual([
      second.plan[0],
      { ...second.plan[1], targetKB: 130 },
    ]);
  });

  it.each([
    [
      "convert it to WebP",
      "no, save it as JPEG instead",
      { op: "convert", format: "jpeg" },
    ],
    [
      "resize it to 1150px wide",
      "actually resize it to 950px wide",
      { op: "resize", width: 950 },
    ],
  ] as const)(
    "revises an explicit verb after %s",
    (start, correction, expected) => {
      const before = [photo];
      const next = ready(start, { files: before }).next;
      const result = ready(correction, next);
      expect(result.over).toBe(before);
      expect(result.plan).toEqual([expected]);
    },
  );

  it("cannot silently reprocess a result when replay is unavailable", () => {
    const stale = {
      ...original.next,
      last: { ...original.next.last!, revisable: false },
    };
    expect(interpret("make it 130 KB instead", stale).status).toBe("clarify");
  });

  it("requires a choice when multiple limit steps could be revised", () => {
    const last = {
      files,
      revisable: true,
      plan: [
        { op: "compress" as const, on: ["photo"], targetKB: 240 },
        { op: "compress" as const, on: ["other"], targetKB: 340 },
      ],
    };
    expect(interpret("make it 130 KB instead", { files, last }).status).toBe(
      "clarify",
    );
  });

  it.each([
    "compress the result to 130 KB",
    "compress again, under 120 KB",
    "compress @winter.png to 160 KB",
  ])("keeps %s as a new request", (text) => {
    const result = ready(text, original.next);
    expect(result.over).toBeUndefined();
    expect(result.next.last?.files).toBe(original.next.files);
  });
});

describe("explicit formats and ambiguous sizes", () => {
  const book: Artifact = { id: "new", kind: "xlsx", name: "winter.xlsx" };
  const legacy: Artifact = { id: "old", kind: "xls", name: "spring.xls" };

  it.each([
    ["XLS", "old"],
    ["XLSX", "new"],
  ])("keeps a request for %s scoped to its format", (kind, id) => {
    const files = [book, legacy];
    expect(ready("zip all " + kind + " files", { files }).plan).toEqual([
      { op: "zip", on: [id] },
    ]);
  });

  it("never substitutes another spreadsheet when an extension is missing", () => {
    expect(
      interpret("remove metadata from XLS", { files: [book] }).status,
    ).not.toBe("ready");
    expect(interpret("compress XLSX", { files: [legacy] }).status).not.toBe(
      "ready",
    );
    expect(
      ready("zip all workbooks", { files: [legacy, book] }).plan[0].on,
    ).toEqual(["old", "new"]);
    expect(
      ready("convert XLSX to CSV", { files: [book, legacy] }).plan[0].on,
    ).toEqual(["new"]);
  });

  it.each([
    "cut the size of my picture in half",
    "reduce the size of this image by half",
    "shrink the size by 50%",
  ])("asks about the unit of %s before processing", (text) => {
    const files = [photo];
    expect(interpret(text, { files })).toMatchObject({
      status: "clarify",
      slot: "half",
    });
    expect(ready(text, { files, answers: { half: "pixels" } }).plan).toEqual([
      { op: "resize", width: 750 },
    ]);
    expect(ready(text, { files, answers: { half: "bytes" } }).plan).toEqual([
      { op: "compress", targetKB: 1500 },
    ]);
  });

  it.each([
    "compress this image by half",
    "cut the file size of this image in half",
  ])("honors unambiguous file compression in %s", (text) => {
    expect(ready(text, { files: [photo] }).plan).toEqual([
      { op: "compress", targetKB: 1500 },
    ]);
  });
});
