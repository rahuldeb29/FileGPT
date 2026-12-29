import { describe, expect, it } from "vitest";
import { interpret, type Context } from "@/core/language/interpret";
import { compileWorkflow, type Artifact } from "@/core/workflow";
import { arrange } from "@/core/organizer/arrange";
import { replaceMention, rebaseMentions } from "@/app/components/mentionDraft";

const png: Artifact = {
  id: "A",
  name: "2023-03-28 (6).png",
  kind: "png",
  width: 640,
  height: 480,
};
const second: Artifact = { ...png, id: "B", name: "other.png" };
const pdf: Artifact = {
  id: "P",
  kind: "pdf",
  name: "My Resume (Final).pdf",
  pages: 4,
};
const token = '@"' + png.name + '"';
function ready(text: string, context: Context = { files: [png] }) {
  const result = interpret(text, context);
  if (result.status !== "ready") throw Error(text + " — " + result.message);
  return result;
}
describe("file identity and conversion grammar", () => {
  it.each([
    ["WebP please, for " + token, "convert-webp"],
    ["Switch " + token + " to JPG once", "convert-jpeg"],
    ["Set the width of " + token + " to 735 pixels", "resize"],
    ["Render " + token + " as WebP", "convert-webp"],
  ])("keeps the named source for %s", (text, id) => {
    const files = [second, png];
    const { plan } = ready(text, { files, focus: ["B"] });
    const task = compileWorkflow(files, plan)[0].tasks.find(
      (t) => t.engine === "image",
    );
    expect(task).toMatchObject({ id, indices: [1] });
    if (id === "resize") expect(plan[0]).toMatchObject({ width: 735 });
  });
  it("keeps an ordinal swap distinct from conversion and fails closed on extra instructions", () => {
    const files = [pdf];
    expect(ready("Switch pages 1 and 3", { files }).plan).toEqual(
      ready("Swap pages 1 and 3", { files }).plan,
    );
    expect(
      interpret("Switch " + token + " to JPG once and email it", {
        files: [png],
      }).status,
    ).not.toBe("ready");
  });
  it.each(["second-last", "second last", "2nd-last", "second to last"])(
    "removes just the %s page",
    (which) => {
      const { plan } = ready("remove the " + which + " page", {
        files: [{ ...pdf, pages: 8 }],
      });
      expect(plan).toEqual([{ op: "remove", start: -2 }]);
      const state = arrange([{ name: pdf.name, count: 8 }], plan, "pdf");
      expect(state.order.map((id) => state.items[id]!.index + 1)).toEqual([
        1, 2, 3, 4, 5, 6, 8,
      ]);
    },
  );
  it("keeps bound subjects and constraints in mixed language", () => {
    expect(
      interpret("make this image smaller", { files: [png] }),
    ).toMatchObject({
      status: "clarify",
      message: expect.stringContaining("pixels"),
    });
    expect(
      ready("pdf ka size 200kb se kam karo", { files: [pdf] }).plan,
    ).toEqual([{ op: "compress", targetKB: 200 }]);
    expect(
      ready("is " + token + " ko webp me convert karo", {
        files: [second, png],
      }).plan,
    ).toEqual([{ op: "convert", format: "webp", on: ["A"] }]);
    expect(
      ready("ye dono pdf merge kar do", {
        files: [pdf, { ...pdf, id: "R", name: "r.pdf" }],
      }).plan,
    ).toEqual([{ op: "merge", on: ["P", "R"] }]);
    expect(
      interpret("is image ko webp me convert karo and email it", {
        files: [png],
      }).status,
    ).not.toBe("ready");
    expect(
      ready(
        '@"My Resume (Final).pdf" make it smaller than 200kb and don\'t mess up the formatting.',
        { files: [pdf, png] },
      ).plan,
    ).toEqual([{ op: "compress", targetKB: 200, on: ["P"] }]);
  });
  it.each([
    "Convert to webp",
    "Convert it to webp",
    "Convert this to webp",
    "Convert this image to webp",
    "Make it webp",
    "Make this a webp file",
    "Change its format to webp",
    "Save this as webp",
    "Export as webp",
    "Turn this into webp",
    "PNG to webp",
    "Webp please",
    "Convert the selected image into webp",
    token + " convert it to webp",
    "Convert " + token + " to webp",
    "Convert to webp " + token,
    "Take this image and make it webp",
    "Can you convert this into webp?",
    "cnvert this to webp",
    "convert it to wepb",
  ])("%s", (text) => {
    const files = [png];
    const { plan } = ready(text, { files, focus: ["A"] });
    expect(compileWorkflow(files, plan)[0].tasks).toMatchObject([
      { engine: "image", id: "convert-webp", indices: [0], output: ["webp"] },
    ]);
  });
  it.each([
    "Screenshot 2026.12.26.png",
    "নতুন ছবি_১.PNG",
    "पहली तस्वीर (२).png",
    "图-片_1.2.PNG",
    "z".repeat(230) + ".PNG",
    png.name,
  ])("resolves %s before rewriting", (name) => {
    const files = [second, { ...png, name }];
    for (const text of [
      '@"' + name + '" convert it to JPG',
      'convert to JPG @"' + name + '"',
    ]) {
      expect(ready(text, { files, focus: ["B"] }).plan).toEqual([
        { op: "convert", format: "jpeg", on: ["A"] },
      ]);
    }
  });
  it("keeps multiple IDs and their order", () => {
    const files = [png, second, pdf];
    expect(
      ready("@other.png and " + token + " convert them to JPEG", { files })
        .plan[0].on,
    ).toEqual(["B", "A"]);
    expect(
      ready("@other.png " + token + " convert them to JPEG", { files }).plan[0]
        .on,
    ).toEqual(["B", "A"]);
    expect(
      ready('@"My Resume (Final).pdf" convert it to Word', { files }).plan,
    ).toEqual([{ op: "word", on: ["P"] }]);
    const deck: Artifact = {
      id: "D",
      name: "Final Presentation v2.pptx",
      kind: "pptx",
    };
    expect(
      ready('@"Final Presentation v2.pptx" save it as PDF', {
        files: [pdf, deck],
      }).plan,
    ).toEqual([{ op: "pdf", on: ["D"] }]);
  });
  it("asks about typed duplicates and follows selected identities after reorder", () => {
    const twin = { ...png, id: "C" };
    const draft = replaceMention({ text: "@", mentions: [] }, 0, 1, twin);
    const text = "Please " + draft.text + "convert it to webp";
    const mentions = rebaseMentions(draft, "Please " + draft.text, 7);
    const files = [twin, png];
    expect(interpret(text, { files }).status).toBe("clarify");
    expect(ready(text, { files, mentions }).plan[0].on).toEqual(["C"]);
    expect(interpret(text, { files: [png], mentions }).status).toBe("clarify");
    expect(
      interpret("convert @others.png to jpg", { files: [second] }).status,
    ).toBe("clarify");
  });
  it.each([
    "it",
    "this",
    "this file",
    "that file",
    "this image",
    "the selected file",
  ])("resolves %s in focus", (noun) => {
    expect(
      ready("convert " + noun + " to webp", {
        files: [png, second],
        focus: ["B"],
      }).plan[0].on,
    ).toEqual(["B"]);
  });
  it.each([
    ["the first file", ["A"]],
    ["the second image", ["B"]],
    ["both files", ["A", "B"]],
    ["all images", ["A", "B"]],
    ["all except the first one", ["B"]],
  ] as const)("selects %s", (noun, ids) => {
    expect(
      ready("convert " + noun + " to webp", { files: [png, second] }).plan[0]
        .on,
    ).toEqual(ids);
  });
  it("resolves versions and refuses lost history", () => {
    const next = ready("convert this to webp").next;
    for (const noun of ["the original", "the previous version"]) {
      expect(ready("save " + noun + " as JPEG", next).over?.[0].kind).toBe(
        "png",
      );
    }
    for (const noun of ["the result", "the converted file"])
      expect(ready("save " + noun + " as JPEG", next).over).toBeUndefined();
    expect(
      ready(
        "save the compressed version as webp",
        ready("compress this image").next,
      ).plan[0].op,
    ).toBe("convert");
    expect(
      interpret("save the previous version as JPEG", { files: [png] }).status,
    ).toBe("clarify");
  });
  it("asks for just the missing input or format", () => {
    expect(interpret("convert to WebP", { files: [] })).toMatchObject({
      status: "clarify",
      message: expect.stringMatching(/which file/i),
    });
    expect(interpret("convert " + token, { files: [png] })).toMatchObject({
      status: "clarify",
      message: expect.stringMatching(/which format/i),
    });
    const missing = interpret("convert " + token, { files: [second, png] });
    if (missing.status !== "clarify" || !missing.slot)
      throw Error("Missing format choices");
    expect(missing.options.map((o) => o.value)).toContain("webp");
    expect(
      ready("convert " + token, {
        files: [second, png],
        answers: { [missing.slot]: "webp" },
      }).plan,
    ).toEqual([{ op: "convert", format: "webp", on: ["A"] }]);
    expect(
      interpret("convert it to JPG or WebP", { files: [png] }).status,
    ).toBe("clarify");
    expect(
      interpret("convert it to WebP except " + token, { files: [png] }).status,
    ).toBe("clarify");
    expect(
      interpret("convert this to WebP and teleport it", { files: [png] })
        .status,
    ).not.toBe("ready");
    expect(interpret("convert it to TIFF", { files: [png] }).status).toBe(
      "unsupported",
    );
    expect(
      interpret("convert it to webp", { files: [png, second] }).status,
    ).toBe("clarify");
  });
});
describe("dependent actions and constraints", () => {
  it("does not expand a singular size request to every upload", () => {
    const files = [png, second];
    expect(interpret("compress it below 90 KB", { files }).status).toBe(
      "clarify",
    );
    expect(
      ready("compress it below 90 KB then save as JPG @other.png", { files })
        .plan,
    ).toEqual([
      { op: "compress", targetKB: 90, on: ["B"] },
      { op: "convert", format: "jpeg", on: ["B"] },
    ]);
  });
  it("preserves actions, limits and selection", () => {
    expect(
      ready("Convert this PNG to WebP and compress it below 100 KB.").plan,
    ).toEqual([
      { op: "convert", format: "webp" },
      { op: "compress", targetKB: 100 },
    ]);
    expect(
      ready("Resize this image to 1920x1080 and save it as JPEG.").plan,
    ).toEqual([
      { op: "resize", width: 1920, height: 1080 },
      { op: "convert", format: "jpeg" },
    ]);
    expect(ready("Remove its background and convert it to PNG.").plan).toEqual([
      { op: "background" },
      { op: "convert", format: "png" },
    ]);
    expect(
      ready("Compress this PDF and then convert it to Word.", { files: [pdf] })
        .plan,
    ).toEqual([{ op: "compress" }, { op: "word" }]);
    const docs = { files: [pdf, { ...pdf, id: "Q", name: "Q.pdf" }] };
    expect(
      ready("Merge these PDFs and keep the result below 500 KB.", docs).plan,
    ).toEqual([
      { op: "merge", on: ["P", "Q"] },
      { op: "compress", targetKB: 500 },
    ]);
    expect(ready("convert the last document to word", docs).plan[0].on).toEqual(
      ["Q"],
    );
    const files = [png, second];
    expect(
      ready("Convert all these images to WebP except the first one.", { files })
        .plan[0].on,
    ).toEqual(["B"]);
    expect(
      ready("Convert the second image to JPEG and leave the rest alone.", {
        files,
      }).plan[0].on,
    ).toEqual(["B"]);
    expect(
      ready("Compress this image again but preserve its resolution.").plan[0],
    ).toMatchObject({ op: "compress", preserveResolution: true });
    const keep = ready(
      "Compress this image below 100 KB but preserve its resolution",
    ).plan;
    expect(compileWorkflow([png], keep)[0].tasks[0]).toMatchObject({
      params: { targetKB: 100, allowResize: false },
    });
    expect(() =>
      compileWorkflow(files, [
        { op: "convert", format: "webp", on: ["A", "missing"] },
      ]),
    ).toThrow();
  });
});
