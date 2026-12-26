import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { interpret, type Context } from "@/core/language/interpret";
import { artifacts, canon, score, show, summary } from "../language/canon";
import { CASES } from "../language/cases";
import { MORE } from "../language/cases2";
import { THIRD } from "../language/cases3";
import { FOURTH } from "../language/cases4";
import { FIFTH } from "../language/cases5";
import { SIXTH } from "../language/cases6";
import { HOLDOUT } from "../language/holdout";
import { WORKSPACES, type Case, type Workspace } from "../language/workspaces";

const FROZEN =
  "4e03babf1565c5fd4e044c3bcca074b673fe741e41ddf8a6d41f5d3c6c08ba8f";

const misses = (cases: readonly Case[]) =>
  cases
    .map(score)
    .filter((s) => !s.exact)
    .map((s) => `${s.case[1]} → ${s.status}: ${s.got}`);

describe("instructions", () => {
  it("covers at least 300 phrases", () => {
    const all = [...CASES, ...MORE, ...THIRD, ...HOLDOUT];
    expect(new Set(all.map((c) => c[0] + c[1])).size).toBeGreaterThan(300);
  });
  it.each([
    [
      "unseen",
      "a11449bf46e11ba717d09eebb99b90af5f3abdc50499c3a747bf186528135845",
    ],
    [
      "unseen2",
      "29932021aa953feb01a8bf68ac74b6192b1d86db1fc01f75e2f9da0c0ad60e57",
    ],
    [
      "unseen3",
      "3277367bba1ceb1a0acd04db05eb478af6a1a22a44c3b24ee549cd000f05eb3a",
    ],
    [
      "unseen8",
      "4dcfc16d1be613f8ae89d4f59165b463ede6b4950a7c6863e303ad610d4efb50",
    ],
    [
      "unseen7",
      "adc184bd391ed6a9aa110e08d0b12ad76f5104dca56312ea62bf4ec5ed830ff1",
    ],
    [
      "unseen6",
      "49f290c04b39be8f191a022e43d148e3309c41ab5d2548be50f91b88a4e819ee",
    ],
    [
      "unseen5",
      "d7bf0737aaf02021594f1ec6a856ddb4777fade8910ea5d025d8eef0f670c4df",
    ],
    [
      "unseen4",
      "800935b6d6d4c75ae1b277492720dee216b031d443b92ca9ba003e5de8c4a448",
    ],
  ])("keeps the %s evaluation set as it was frozen", (name, hash) => {
    const text = readFileSync(`tests/language/${name}.json`, "utf8");
    expect(
      createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex"),
    ).toBe(hash);
  });
  it("reads every development phrase exactly", () => {
    expect(
      misses([...CASES, ...MORE, ...THIRD, ...FOURTH, ...FIFTH, ...SIXTH]),
    ).toEqual([]);
  }, 30_000);
  it("keeps the holdout as it was written", () => {
    const text = readFileSync("tests/language/holdout.ts", "utf8");
    expect(
      createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex"),
    ).toBe(FROZEN);
  });
  it("never runs a wrong plan on the holdout", () => {
    // The first run scored 87.0% with no wrong plans. TOOL_STATUS.md has the details.
    const result = summary(HOLDOUT.map(score));
    expect(result["incorrect operation %"]).toBe(0);
    expect(result["exact plan %"]).toBeGreaterThanOrEqual(95);
  });
});

const at = (name: Workspace, extra: Partial<Context> = {}): Context => ({
  files: artifacts(WORKSPACES[name]),
  ...extra,
});

describe("everything that isn't named stays as it is", () => {
  const all = (name: Workspace) =>
    at(name, { focus: artifacts(WORKSPACES[name]).map((a) => a.id) });
  it.each([
    "Convert qa-red.jpg to WebP and leave the rest unchanged",
    "Convert qa-red.jpg to WebP and keep everything else unchanged",
    "Leave the others alone and convert qa-red.jpg to WebP",
  ])("%s", (text) => {
    const r = interpret(text, all("qa"));
    expect(r.status).toBe("ready");
    if (r.status !== "ready") return;
    expect(r.plan).toEqual([{ op: "convert", format: "webp", on: ["f2"] }]);
  });
});

describe("a document named by what it is made of", () => {
  it.each([
    ["pptx", "Save the slides as a PDF", [{ op: "pdf" }]],
    ["pptx", "Turn all the slides into a PDF", [{ op: "pdf" }]],
    [
      "pptx",
      "Save slides 2 to 4 as a PDF",
      [{ op: "retain", ranges: [[2, 4]] }, { op: "pdf" }],
    ],
    ["pptx", "Save slides 2 to 4", [{ op: "retain", ranges: [[2, 4]] }]],
    [
      "pdf",
      "Extract the text from the pages",
      [{ op: "convert", format: "txt" }],
    ],
    [
      "xlsx",
      "Combine all the sheets into one",
      [{ op: "tool", id: "xlsx-consolidate", params: {} }],
    ],
    ["csv", "Open this as an Excel file", [{ op: "convert", format: "xlsx" }]],
  ] as const)("%s: %s", (kind, text, plan) => {
    const pages = kind === "pdf" || kind === "pptx" ? { pages: 8 } : {};
    const files = [{ id: "f0", name: "file." + kind, kind, ...pages }];
    const r = interpret(text, { files, focus: ["f0"] });
    expect(r.status === "ready" ? r.plan : r.message).toEqual(plan);
  });
});

describe("questions", () => {
  it("offers the files when a description can't be matched", () => {
    const r = interpret("Insert the purple photo as page 3", at("camera"));
    expect(r.status).toBe("clarify");
    if (r.status !== "clarify") return;
    expect(r.options.length).toBeGreaterThan(1);
    // Answering continues the same instruction.
    const again = interpret(
      "Insert the purple photo as page 3",
      at("camera", { answers: { [r.slot!]: r.options[1]!.value } }),
    );
    expect(again.status).toBe("ready");
  });
  it("asks which document when two would fit", () => {
    const r = interpret("Remove page 2", at("pdfs"));
    expect(r).toMatchObject({ status: "clarify", slot: "doc" });
    const context = at("pdfs", { answers: { doc: "f1" } });
    const again = interpret("Remove page 2", context);
    expect(again.status === "ready" && show(canon(again.plan, context))).toBe(
      "remove appendix.pdf pages=2",
    );
  });
  it("uses the file on screen when one is in focus", () => {
    const context = at("pdfs", { focus: ["f1"] });
    const r = interpret("Compress this PDF under 100 KB", context);
    expect(r.status === "ready" && show(canon(r.plan, context))).toBe(
      "compress appendix.pdf kb=100",
    );
  });
  it.each([
    "Compress this PDF under 2 MB and then do the twist",
    "Remove page 2 and translate it to French",
    "Merge the PDFs and email them",
  ])("never runs half of “%s”", (text) => {
    expect(interpret(text, at("pdfs3")).status).not.toBe("ready");
  });
  it("treats a condition as a condition", () => {
    expect(interpret("Keep everything else unchanged.", at("pdf")).status).toBe(
      "note",
    );
  });
  it.each([
    ["too long", "compress ".repeat(200)],
    ["nothing", "   "],
    ["symbols", "!!! ??? ,,, ---"],
    ["markup", "<script>alert(1)</script> compress"],
  ])("survives %s", (_, text) => {
    expect(interpret(text, at("pdf")).status).not.toBe("ready");
  });
});
