/** Open diagnostic set. Never include these generated cases in blind evaluation scores. */
import { isDeepStrictEqual } from "node:util";
import { interpret, type Context } from "@/core/language/interpret";
import { EXAMPLES, BY_HAND } from "@/core/language/examples";
import { DOC_OPS } from "@/core/docs/ops";
import { BUILT_IN_OPERATIONS } from "@/core/registry/operations";
import { compileWorkflow, type Artifact, type Stage } from "@/core/workflow";
import type { Step } from "@/core/plan";
import type { UKind } from "@/core/docs/kinds";

// Each request has a separately specified reference step. $ denotes the input, not an
// arbitrary part of the command. Resolve reference steps with the workflow compiler
// so equivalent default parameters compare equal, without using interpret as the oracle.
type Spec = [string, Step];
const tool = (id: string, params = {}): Step => ({ op: "tool", id, params });
const merge: Step = { op: "merge" };
const compress: Step = { op: "compress" };
const metadata: Step = { op: "metadata" };
const pdf: Step = { op: "pdf" };
const specs: Record<string, Spec> = {
  "pdf-compose": [
    "Insert # as page 2 of $",
    { op: "place", image: 1, page: 2, mode: "new" },
  ],
  "docx-to-pdf": ["Convert $ to PDF", pdf],
  "pptx-to-pdf": ["Turn $ into a PDF", pdf],
  "xlsx-to-pdf": ["Save $ as PDF", pdf],
  "pdf-merge": ["Merge $", merge],
  "pdf-split": [
    "Split $ into individual pages",
    tool("pdf-split", { mode: "each" }),
  ],
  "pdf-organize": [
    "Move page 3 of $ to the front",
    { op: "move", from: 3, to: 1 },
  ],
  "pdf-extract-pages": [
    "Extract pages 2 through 4 from $",
    { op: "extract", pages: "2-4" },
  ],
  "pdf-delete-pages": ["Remove page 3 from $", { op: "remove", start: 3 }],
  "pdf-rotate": [
    "Rotate page 2 of $ clockwise",
    tool("pdf-rotate", { angle: "90", pages: "2" }),
  ],
  "pdf-compress": [
    "Compress $ to under 1 MB",
    { op: "compress", targetKB: 1024 },
  ],
  "video-compress": ["Compress $", compress],
  "pdf-ocr": ["Make $ searchable", tool("pdf-ocr")],
  "pdf-to-word": ["Turn $ into a Word document", { op: "word" }],
  "pdf-page-numbers": ["Add page numbers to $", tool("pdf-page-numbers")],
  "pdf-watermark": [
    'Watermark $ with "DRAFT"',
    tool("pdf-watermark", { text: "DRAFT" }),
  ],
  "pdf-remove-metadata": ["Strip metadata from $", metadata],
  "images-to-pdf": ["Combine $ into one PDF", { op: "imagesPdf" }],
  "image-remove-metadata": ["Remove location data from $", metadata],
  "image-rotate": [
    "Rotate $ 90 degrees",
    tool("image-rotate", { rotate: "90", flip: "none" }),
  ],
  "docx-merge": ["Combine $", merge],
  "docx-extract-images": ["Extract images from $", tool("docx-extract-images")],
  "docx-clean": [
    "Remove all comments from $",
    tool("docx-clean", { comments: true }),
  ],
  "docx-find-replace": [
    'Replace "Alpha" with "Omega" in $',
    tool("docx-find-replace", { find: "Alpha", replace: "Omega" }),
  ],
  "pptx-image": ["Put # on slide 2 of $", { op: "slideImage", slide: 2 }],
  "pptx-merge": ["Merge $", merge],
  "pptx-extract-images": [
    "Extract the pictures from $",
    tool("pptx-extract-images"),
  ],
  "pptx-clean": ["Remove metadata from $", metadata],
  "pptx-compress": ["Make $ smaller", compress],
  "docx-compress": ["Compress $", compress],
  "xlsx-compress": ["Make $ smaller", compress],
  "xlsx-merge": ["Combine $", merge],
  "xlsx-consolidate": [
    "Combine all sheets in $ into one sheet",
    tool("xlsx-consolidate"),
  ],
  "xlsx-clean": ["Remove metadata from $", metadata],
  "zip-create": ["Zip $", { op: "zip" }],
  "archive-extract": ["Extract $", tool("archive-extract")],
  "zip-merge": ["Merge $", tool("zip-merge")],
  "json-format": ["Pretty print $", tool("json-format")],
  "pdf-to-excel": ["Extract tables from $", tool("pdf-to-excel")],
  "xlsx-remove-rows": [
    "Remove blank rows from $",
    tool("xlsx-remove-rows", { empty: true, duplicates: false }),
  ],
  "csv-clean": [
    "Remove duplicate rows from $",
    tool("csv-clean", { trim: false, dropEmpty: false, dedupe: true }),
  ],
  "image-background": ["Remove the background from $", { op: "background" }],
  resize: ["Resize $ to 800 pixels wide", { op: "resize", width: 800 }],
  "compress-target": [
    "Shrink $ below 200 KB",
    { op: "compress", targetKB: 200 },
  ],
  "image-crop": [
    "Crop $ to a square",
    tool("image-crop", { left: 266, top: 0, width: 1067, height: 1067 }),
  ],
  "pdf-protect": [
    'Protect $ with password "localdemo"',
    tool("pdf-protect", { password: "localdemo", confirm: "localdemo" }),
  ],
  "pdf-unlock": [
    'Unlock $ with password "localdemo"',
    tool("pdf-unlock", { password: "localdemo" }),
  ],
};

const conversions = {
  "pdf-to-jpg": "jpeg",
  "pdf-to-png": "png",
  "pdf-to-webp": "webp",
  "audio-convert": "mp3",
  "video-convert": "webm",
  "pdf-to-text": "txt",
  "docx-to-text": "txt",
  "txt-to-docx": "docx",
  "pptx-to-text": "txt",
  "xlsx-to-csv": "csv",
  "xlsx-to-json": "json",
  "csv-to-xlsx": "xlsx",
  "json-to-xlsx": "xlsx",
  "csv-to-json": "json",
  "json-to-csv": "csv",
  "tsv-to-csv": "csv",
  "csv-to-tsv": "tsv",
  "json-to-xml": "xml",
  "xml-to-json": "json",
  "yaml-to-json": "json",
  "json-to-yaml": "yaml",
  "convert-jpeg": "jpeg",
  "convert-png": "png",
  "convert-webp": "webp",
} as const;
const labels: Record<string, string> = {
  jpeg: "JPG",
  txt: "plain text",
  xlsx: "Excel",
  docx: "Word",
  webp: "WebP",
};
for (const [id, format] of Object.entries(conversions))
  specs[id] = [
    "Convert $ to " + (labels[format] ?? format.toUpperCase()),
    { op: "convert", format },
  ];

const manual: Record<string, [UKind, string]> = {
  "pdf-edit": ["pdf", "Edit the text in $"],
  "xlsx-organize": ["xlsx", "Rename the first sheet of $ to Sales"],
};
const overrides: Record<string, [UKind, string]> = {
  "image-crop": ["jpeg", "Crop this photo to a square"],
  "pdf-protect": ["pdf", 'Protect this PDF with password "localdemo"'],
  "pdf-unlock": ["pdf", 'Unlock this PDF with password "localdemo"'],
  "docx-find-replace": ["docx", 'Replace "Alpha" with "Omega"'],
};
export const operations = [...DOC_OPS, ...BUILT_IN_OPERATIONS].map((o) => o.id);
export const axes = [
  "direct",
  "chat",
  "mention",
  "pronoun",
  "topic",
  "typo",
  "follow",
  "multi",
  "only",
  "chain",
] as const;
export type Axis = (typeof axes)[number];
const mention = (file: Artifact) => '@"' + file.name + '"';
const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
const asFile = (kind: UKind, i: number): Artifact => ({
  id: "f" + i,
  kind,
  name: ["2023-03-28 (6)", "Annual summary", "Other copy (2)"][i] + "." + kind,
  ...(["pdf", "pptx"].includes(kind) ? { pages: 5 } : {}),
  ...(kind === "jpeg" ? { width: 1600, height: 1067 } : {}),
});
export function fixtureContext(id: string): Context {
  const kinds: readonly UKind[] =
    id === "pdf-delete-pages"
      ? ["pdf"]
      : manual[id]
        ? [manual[id][0]]
        : overrides[id]
          ? [overrides[id][0]]
          : EXAMPLES[id].files;
  const files = kinds.map(asFile);
  return { files, focus: files.map((f) => f.id) };
}
export function requests(id: string) {
  const { files } = fixtureContext(id);
  const [pattern, step] = specs[id] ?? [manual[id][1], undefined];
  const split = pattern.includes("#");
  const pronoun = pattern
    .replace("$", files.length > 1 && !split ? "them" : "it")
    .replace("#", "the photo");
  const names = files.map(mention);
  const target = split ? names[0] : names.join(" and ");
  const named = pattern.replace("$", target).replace("#", names[1]);
  const direct =
    overrides[id]?.[1] ??
    EXAMPLES[id]?.say ??
    (id === "pdf-delete-pages"
      ? "Delete page 3"
      : pattern.replace("$", "this file"));
  const typo = direct.replace(
    /[a-zA-Z]{4,}/,
    (word) => word[0] + word[2] + word[1] + word.slice(3),
  );
  const prefix = split ? names[0] : target;
  const unzip = id === "zip-create" || id === "zip-merge";
  const prompts: Record<Axis, string> = {
    direct,
    chat: "Could you please " + lower(direct) + "?",
    mention: named,
    pronoun,
    topic: prefix + " " + lower(pronoun),
    typo,
    follow: "Now " + lower(named),
    multi: named,
    only: pattern.replace("$", "only " + target).replace("#", names[1]),
    chain: direct + (unzip ? " then unzip it" : " then zip the result"),
  };
  return {
    prompts,
    step,
    second: unzip
      ? tool("archive-extract")
      : ({
          op: "zip",
          ...(id === "pdf-compose" ? { on: ["f0"] } : {}),
        } as Step),
  };
}

export type Verdict =
  "match" | "wrong" | "clarify" | "unsupported" | "note" | "error" | "manual";
export type Score = {
  axis: Axis;
  prompt: string;
  verdict: Verdict;
  detail: string;
};
// Compare all task parameters, order and indices. An extra edit or an omitted constraint fails.
function signature(stages: Stage[]) {
  return stages.map((stage) =>
    stage.tasks.map((t) => {
      if (t.engine !== "arrange") return t;
      return { ...t, steps: t.steps.map((s) => ({ ...s, on: undefined })) };
    }),
  );
}
export function audit(id: string): Score[] {
  const { prompts, step, second } = requests(id);
  if (!step && !BY_HAND[id]) throw Error("Missing expectation for " + id);
  return axes.map((axis) => {
    const prompt = prompts[axis];
    const score = (verdict: Verdict, detail = ""): Score => ({
      axis,
      prompt,
      verdict,
      detail,
    });
    try {
      const base = fixtureContext(id);
      let context = base;
      if (axis === "multi" || axis === "only")
        context = {
          files: [asFile(base.files[0].kind, 2), ...base.files],
          focus: ["f2"],
        };
      if (axis === "follow") {
        const other = asFile("jpeg", 2);
        const previous = interpret("Convert " + mention(other) + " to PNG", {
          files: [...base.files, other],
        });
        if (previous.status !== "ready")
          return score("error", "Setup failed: " + previous.message);
        context = previous.next;
      }
      const r = interpret(prompt, context);
      if (r.status !== "ready") return score(r.status, r.message);
      if (!step) return score("manual", JSON.stringify(r.plan));
      const first = context === base ? step : { ...step, on: [...base.focus!] };
      const expected = compileWorkflow(
        context.files,
        axis === "chain" ? [first, second] : [first],
      );
      const actual = compileWorkflow(r.over ?? context.files, r.plan);
      const route = id === "pdf-delete-pages" ? "pdf-organize" : id;
      if (!expected[0].tasks.some((t) => "id" in t && t.id === route))
        return score("error", "Reference did not reach " + route);
      return isDeepStrictEqual(signature(actual), signature(expected)) &&
        !r.over
        ? score("match")
        : score("wrong", JSON.stringify(r.plan));
    } catch (e) {
      return score("error", String(e));
    }
  });
}
