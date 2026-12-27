import { isImageFormat } from "./contracts/file";
import type { OperationId } from "./contracts/operation";
import type { UKind } from "./docs/kinds";
import { docOp, opAcceptsFiles } from "./docs/ops";
import { arrange, type Deck } from "./organizer/arrange";
import { rearranges, type CompressName, type Plan, type Step } from "./plan";
import { registry } from "./registry/registry";

/** A file in the workspace. The id survives edits; the bytes behind it are the latest version. */
export interface Artifact {
  readonly id: string;
  readonly name: string;
  /** Earlier names, so a renamed result can still be called what it was. */
  readonly aliases?: readonly string[];
  readonly kind: UKind;
  readonly bytes?: number;
  /** Pages, slides or sheets. */
  readonly pages?: number;
  readonly width?: number;
  readonly height?: number;
  /** Measured from the pixels, never from the name. */
  readonly color?: string;
  /** Files produced together, such as the parts of a split. */
  readonly group?: string;
  /** Stands for a number of files that is only known after the step has run. */
  readonly many?: boolean;
  /** Produced by an earlier step instead of being added by the person. */
  readonly made?: boolean;
}

export type Task = {
  indices: number[];
  output: UKind[];
  /** Ids of the outputs, in order. One id with `many` covers an open number of files. */
  ids: string[];
  many?: boolean;
} & (
  | { engine: "image"; id: OperationId; params: unknown }
  | { engine: "document"; id: string; params: unknown }
  /** Pages or slides in a new order. The plan for the engine is built from the real files. */
  | { engine: "arrange"; id: "pdf-organize" | "pptx-merge"; steps: Plan }
  /** Pages or slides picked by their content, then removed or moved. */
  | { engine: "found"; step: Extract<Step, { op: "found" }> }
  | { engine: "keep" }
);
export type Stage = {
  op: Step["op"];
  steps: Plan;
  input: UKind[];
  output: UKind[];
  tasks: Task[];
  limit?: number;
};

/** Document conversions by source kind, then requested format. */
const CONVERT: Partial<Record<UKind, Record<string, string>>> = {
  pdf: {
    docx: "pdf-to-word",
    xlsx: "pdf-to-excel",
    jpeg: "pdf-to-jpg",
    png: "pdf-to-png",
    webp: "pdf-to-webp",
    txt: "pdf-to-text",
  },
  docx: { pdf: "docx-to-pdf", txt: "docx-to-text" },
  pptx: { pdf: "pptx-to-pdf", txt: "pptx-to-text" },
  xlsx: { pdf: "xlsx-to-pdf", csv: "xlsx-to-csv", json: "xlsx-to-json" },
  txt: { docx: "txt-to-docx" },
  md: { docx: "txt-to-docx" },
  csv: { xlsx: "csv-to-xlsx", json: "csv-to-json", tsv: "csv-to-tsv" },
  tsv: { xlsx: "csv-to-xlsx", json: "csv-to-json", csv: "tsv-to-csv" },
  json: {
    xlsx: "json-to-xlsx",
    csv: "json-to-csv",
    xml: "json-to-xml",
    yaml: "json-to-yaml",
  },
  xml: { json: "xml-to-json" },
  yaml: { json: "yaml-to-json" },
};
const PIXELS: readonly UKind[] = ["jpeg", "png", "webp"];
const PRINTABLE: readonly UKind[] = [...PIXELS, "gif", "bmp"];
const media = (kind: UKind) =>
  ["video-convert", "audio-convert"].find((id) =>
    docOp(id)!.accepts.includes(kind),
  );

/** The operation that turns one kind into another, or null when FileGPT has none. */
export function converter(kind: UKind, format: string): string | null {
  if (PRINTABLE.includes(kind) && format === "pdf") return "images-to-pdf";
  if (PIXELS.includes(kind) && PIXELS.includes(format as UKind))
    return "convert-" + format;
  const id = media(kind);
  if (id && docOp(id)!.outputs.includes(format as never)) return id;
  return CONVERT[kind]?.[format] ?? null;
}
export const formatName = (kind: string) =>
  ({
    docx: "Word",
    pptx: "PowerPoint",
    xlsx: "Excel",
    jpeg: "JPG",
    webp: "WebP",
    txt: "text",
    yaml: "YAML",
  })[kind] ?? kind.toUpperCase();

/** Steps that run as one stage: page edits share one export, and placements one composition. */
export function stagesOf(plan: Plan): Plan[] {
  const groups: Plan[] = [];
  const same = (a: Step, b: Step) =>
    JSON.stringify(a.on ?? null) === JSON.stringify(b.on ?? null);
  for (const step of plan) {
    const group = groups.at(-1),
      last = group?.at(-1);
    const joins =
      !!group &&
      !!last &&
      ((rearranges(step) &&
        ((rearranges(last) && same(step, last)) ||
          (group.length === 1 && last.op === "merge"))) ||
        (last.op === "place" &&
          ((step.op === "place" && same(step, last)) ||
            (step.op === "compress" &&
              !!step.targetKB &&
              (!step.on || step.on.length === 1)))));
    if (joins) group.push(step);
    else groups.push([step]);
  }
  return groups;
}

/** Resolves one stage against the files that exist when it starts. */
export function planStage(files: readonly Artifact[], steps: Plan) {
  const step = steps[0]!;
  for (const id of step.on ?? []) {
    if (!files.some((f) => f.id === id || f.group === id))
      throw Error(
        "A requested file is missing from this step. Select it again.",
      );
  }
  const kinds = files.map((f) => f.kind);
  const chosen = step.on
    ? files.flatMap((f, i) =>
        step.on!.includes(f.id) || (f.group && step.on!.includes(f.group))
          ? [i]
          : [],
      )
    : files.map((_, i) => i);
  const order = (i: number) => step.on?.indexOf(files[i]!.id) ?? i;
  if (!chosen.length)
    throw Error("The file for this step isn’t in the workspace.");
  const tasks: Task[] = [];

  function document(
    id: string,
    indices: number[],
    settings: unknown,
    output: UKind[],
    ids?: string[],
    many = false,
  ) {
    const op = docOp(id);
    if (!op) throw Error("This action is unavailable for the selected files.");
    const group = indices.flatMap((i) =>
      files[i]!.many ? [kinds[i]!, kinds[i]!] : [kinds[i]!],
    );
    if (!opAcceptsFiles(op, group))
      throw Error("Check the file types and count for " + op.name + ".");
    const parsed = op.params.safeParse(settings);
    if (!parsed.success)
      throw Error(op.name + " · " + parsed.error.issues[0]!.message);
    tasks.push({
      engine: "document",
      id,
      indices,
      params: parsed.data,
      output,
      ids: ids ?? indices.map((i) => files[i]!.id),
      ...(many ? { many } : {}),
    });
  }
  function pixels(id: string, i: number, params: unknown) {
    const kind = kinds[i]!;
    if (!isImageFormat(kind)) throw Error("Choose JPEG, PNG or WebP images.");
    const checked = registry.parseParams(id, kind, params);
    if (!checked.ok) throw Error(checked.error.message);
    tasks.push({
      engine: "image",
      id: checked.op.id,
      indices: [i],
      params: checked.params,
      output: [checked.output],
      ids: [files[i]!.id],
    });
  }
  const keep = (i: number) =>
    tasks.push({
      engine: "keep",
      indices: [i],
      output: [kinds[i]!],
      ids: [files[i]!.id],
    });
  const joined = (op: string, indices: number[]) => [
    op + "(" + indices.map((i) => files[i]!.id).join(",") + ")",
  ];
  const first = kinds[chosen[0]!]!;
  const each = (run: (i: number) => void) => chosen.forEach(run);

  if (rearranges(step) || (step.op === "merge" && steps.length > 1)) {
    if (first !== "pdf" && first !== "pptx")
      throw Error("Pages and slides can be edited in PDFs and presentations.");
    if (chosen.some((i) => kinds[i] !== first))
      throw Error("Choose files of one type to combine.");
    if (step.op === "merge" && chosen.length < 2 && !files[chosen[0]!]!.many)
      throw Error("Add another document to merge.");
    const indices = chosen.sort((a, b) => order(a) - order(b));
    tasks.push({
      engine: "arrange",
      id: first === "pdf" ? "pdf-organize" : "pptx-merge",
      steps,
      indices,
      output: [first],
      ids:
        indices.length > 1
          ? joined("merge", indices)
          : [files[indices[0]!]!.id],
    });
  } else
    switch (step.op) {
      case "found":
        if (step.find === "titled" ? !step.title : step.to !== undefined)
          throw Error("That page can’t be looked for.");
        each((i) => {
          if (kinds[i] !== "pdf" && kinds[i] !== "pptx")
            throw Error(
              "Pages and slides can be edited in PDFs and presentations.",
            );
          tasks.push({
            engine: "found",
            step,
            indices: [i],
            output: [kinds[i]!],
            ids: [files[i]!.id],
          });
        });
        break;
      case "place": {
        const pdfs = chosen.filter((i) => kinds[i] === "pdf");
        if (pdfs.length !== 1)
          throw Error("Choose one PDF for the image placement.");
        const pictures = files.flatMap((f, i) =>
          isImageFormat(f.kind) ? [i] : [],
        );
        document(
          "pdf-compose",
          [pdfs[0]!, ...pictures],
          {
            plan: steps.map((s) => {
              const rest = { ...s };
              delete rest.on;
              return rest;
            }),
          },
          ["pdf"],
          [files[pdfs[0]!]!.id],
        );
        break;
      }
      case "slideImage": {
        const decks = chosen.filter((i) => kinds[i] === "pptx");
        const pictures = chosen.filter((i) => isImageFormat(kinds[i]!));
        if (decks.length !== 1 || pictures.length !== 1)
          throw Error("Choose one presentation and one image.");
        document(
          "pptx-image",
          [decks[0]!, pictures[0]!],
          { slide: step.slide },
          ["pptx"],
          [files[decks[0]!]!.id],
        );
        break;
      }
      case "pdf":
        each((i) => {
          if (kinds[i] === "pdf") return keep(i);
          const id = converter(kinds[i]!, "pdf");
          if (!id)
            throw Error(
              formatName(kinds[i]!) + " files can’t be converted to PDF here.",
            );
          document(id, [i], {}, ["pdf"]);
        });
        break;
      case "convert":
        each((i) => {
          const kind = kinds[i]!;
          if (kind === step.format && !step.pages && !isImageFormat(kind))
            return keep(i);
          const id = converter(kind, step.format);
          if (!id)
            throw Error(
              formatName(kind) +
                " files can’t be converted to " +
                formatName(step.format) +
                " here.",
            );
          const output = [step.format as UKind];
          if (id.startsWith("convert-")) return pixels(id, i, {});
          if (id.startsWith("pdf-to-") && step.format !== "txt")
            return document(
              id,
              [i],
              step.pages ? { pages: step.pages } : {},
              output,
              step.format === "docx"
                ? undefined
                : ["pages(" + files[i]!.id + ")"],
              step.format !== "docx",
            );
          document(id, [i], media(kind) ? { format: step.format } : {}, output);
        });
        break;
      case "resize":
        each((i) =>
          pixels("resize", i, {
            ...(step.width && step.height ? { mode: "exact" } : {}),
            width: step.width,
            height: step.height,
          }),
        );
        break;
      case "compress":
        each((i) => compress(i, step));
        break;
      case "merge": {
        const indices = chosen.sort((a, b) => order(a) - order(b));
        document(
          first + "-merge",
          indices,
          {},
          [first],
          joined("merge", indices),
        );
        break;
      }
      case "zip":
        document("zip-create", chosen, {}, ["zip"], joined("zip", chosen));
        break;
      case "imagesPdf":
        document(
          "images-to-pdf",
          chosen.sort((a, b) => order(a) - order(b)),
          {},
          ["pdf"],
          joined("pdf", chosen),
        );
        break;
      case "extract":
        each((i) =>
          document("pdf-extract-pages", [i], { pages: step.pages }, ["pdf"]),
        );
        break;
      case "word":
      case "scanWord":
        each((i) =>
          document(
            "pdf-to-word",
            [i],
            step.op === "scanWord" ? { mode: "ocr" } : {},
            ["docx"],
          ),
        );
        break;
      case "background":
        each((i) => document("image-background", [i], {}, ["png"]));
        break;
      case "metadata":
        each((i) =>
          document(
            isImageFormat(kinds[i]!)
              ? "image-remove-metadata"
              : kinds[i] === "pdf"
                ? "pdf-remove-metadata"
                : kinds[i] + "-clean",
            [i],
            {},
            [kinds[i]!],
          ),
        );
        break;
      case "tool": {
        const op = docOp(step.id);
        if (!op) throw Error("That operation isn’t available.");
        const output = (op.outputs[0] === "jpg" ? "jpeg" : op.outputs[0]) as
          UKind | undefined;
        const spreads = SPREADS.has(step.id);
        if (op.maxFiles === 1 || SAME.has(step.id) || spreads)
          each((i) =>
            document(
              step.id,
              [i],
              step.params,
              [SAME.has(step.id) ? kinds[i]! : (output ?? "unknown")],
              spreads ? [step.id + "(" + files[i]!.id + ")"] : undefined,
              spreads,
            ),
          );
        else
          document(
            step.id,
            chosen,
            step.params,
            [output ?? "unknown"],
            joined(step.id, chosen),
          );
        break;
      }
      default:
        throw Error("There is nothing to " + step.op + " in these files.");
    }

  function compress(i: number, s: Extract<Step, { op: "compress" }>) {
    const kind = kinds[i]!,
      level = s.level ?? "auto";
    if (isImageFormat(kind)) {
      if (s.targetKB)
        return pixels("compress-target", i, {
          targetKB: s.targetKB,
          ...(s.preserveResolution ? { allowResize: false } : {}),
        });
      if (level === "lossless" && kind === "jpeg")
        return document("image-remove-metadata", [i], {}, [kind]);
      return pixels(
        "convert-" + kind,
        i,
        kind === "png"
          ? {}
          : kind === "webp" && level === "lossless"
            ? { lossless: true }
            : {
                quality: { lossless: 92, light: 86, auto: 76, strong: 52 }[
                  level
                ],
              },
      );
    }
    const player = ["video-compress", "audio-convert"].find((id) =>
      docOp(id)!.accepts.includes(kind),
    );
    if (player) {
      const audio = player === "audio-convert";
      return document(
        player,
        [i],
        s.targetKB
          ? { targetKB: Math.floor(s.targetKB) }
          : audio
            ? {
                bitrate: {
                  lossless: "256",
                  light: "192",
                  auto: "128",
                  strong: "64",
                }[level],
              }
            : {
                quality: {
                  lossless: "high",
                  light: "high",
                  auto: "balanced",
                  strong: "small",
                }[level],
              },
        [audio ? "mp3" : "mp4"],
      );
    }
    if (!docOp(kind + "-compress"))
      throw Error(
        formatName(kind) +
          " files can’t be compressed on their own. Put them in a ZIP instead.",
      );
    document(kind + "-compress", [i], documentCompression(s), [kind]);
  }

  // Files this step doesn't touch pass through, in their place.
  const used = new Set(tasks.flatMap((t) => t.indices));
  if (step.op === "place")
    // Placing a picture copies it. The picture itself stays in the workspace.
    for (const i of used) if (kinds[i] !== "pdf") used.delete(i);
  files.forEach((_, i) => {
    if (!used.has(i)) keep(i);
  });
  tasks.sort((a, b) => Math.min(...own(a)) - Math.min(...own(b)));
  function own(t: Task) {
    return t.engine === "document" && t.id === "pdf-compose"
      ? t.indices.slice(0, 1)
      : t.indices;
  }

  const limit = steps.find((s) => s.op === "compress");
  const stage: Stage = {
    op: step.op === "merge" && steps.length > 1 ? "merge" : step.op,
    steps,
    input: kinds,
    output: tasks.flatMap((t) => t.output),
    tasks,
    ...(limit?.op === "compress" && limit.targetKB
      ? { limit: limit.targetKB }
      : {}),
  };
  const next: Artifact[] = tasks.flatMap((task) => {
    const from = files[task.indices[0]!]!;
    if (task.engine === "keep") return [from];
    return [
      {
        id: task.ids[0]!,
        name:
          task.output[0] === from.kind
            ? from.name
            : from.name.replace(/\.[^.]+$/, "") +
              "." +
              extension(task.output[0]!),
        ...(from.aliases ? { aliases: from.aliases } : {}),
        kind: task.output[0]!,
        made: true,
        ...(task.many ? { many: true, group: task.ids[0]! } : {}),
        ...measured(task, from, files, steps),
      },
    ];
  });
  return { stage, files: next };
}
/** Settings for the PDF and Office compressors. */
export const documentCompression = (s: {
  targetKB?: number;
  level?: CompressName;
}) =>
  s.targetKB
    ? { preset: "custom", targetKB: s.targetKB }
    : {
        preset: {
          lossless: "lossless",
          light: "high",
          auto: "balanced",
          strong: "max",
        }[s.level ?? "auto"],
      };
const extension = (kind: UKind) => (kind === "jpeg" ? "jpg" : kind);
/** Operations that return the same kind of file for each input. */
const SAME = new Set(["image-remove-metadata", "image-rotate", "image-crop"]);
/** Operations that return an open number of files. */
const SPREADS = new Set([
  "pdf-split",
  "archive-extract",
  "docx-extract-images",
  "pptx-extract-images",
]);

/** What can be known about an output before it exists. Anything else is left out. */
function measured(
  task: Task,
  from: Artifact,
  files: readonly Artifact[],
  steps: Plan,
): Partial<Artifact> {
  const size = { width: from.width, height: from.height, color: from.color };
  if (task.engine === "arrange") {
    const decks = deckOf(task.indices.map((i) => files[i]!));
    return decks
      ? {
          pages: arrange(
            decks,
            task.steps,
            task.id === "pdf-organize" ? "pdf" : "pptx",
          ).order.length,
        }
      : {};
  }
  if (task.engine === "image") {
    if (task.id !== "resize") return size;
    const { width, height } = task.params as {
      width?: number;
      height?: number;
    };
    const ratio =
      from.width && from.height ? from.width / from.height : undefined;
    return {
      color: from.color,
      width:
        width ?? (height && ratio ? Math.round(height * ratio) : undefined),
      height:
        height ?? (width && ratio ? Math.round(width / ratio) : undefined),
    };
  }
  // How many pages are blank or repeated is only known after looking.
  if (task.engine === "found")
    return task.step.find === "titled" && from.pages
      ? { pages: from.pages - (task.step.to === undefined ? 1 : 0) }
      : {};
  if (task.engine !== "document") return {};
  if (task.id === "pdf-compose")
    return {
      pages: from.pages
        ? from.pages +
          steps.filter((s) => s.op === "place" && s.mode === "new").length
        : undefined,
    };
  if (task.id === "pdf-merge" || task.id === "pptx-merge") {
    const counts = task.indices.map((i) => files[i]!.pages);
    return counts.every((n) => n)
      ? { pages: counts.reduce((a, b) => a! + b!, 0) }
      : {};
  }
  if (task.id === "images-to-pdf") return { pages: task.indices.length };
  if (["pptx-to-pdf", "pptx-image"].includes(task.id))
    return { pages: from.pages };
  if (task.output[0] === from.kind && !task.many)
    return { pages: from.pages, ...size };
  return {};
}
export function deckOf(files: readonly Artifact[]): Deck[] | null {
  return files.every((f) => f.pages)
    ? files.map((f) => ({ name: f.name, count: f.pages! }))
    : null;
}

/**
 * Resolves every operation and input edge before a worker starts, so a request that cannot
 * finish fails before any file is produced. Each stage consumes the files of the one before it.
 */
export function compileWorkflow(
  input: readonly (Artifact | UKind)[],
  plan: Plan,
): Stage[] {
  let files: Artifact[] = input.map((f, i) =>
    typeof f === "string"
      ? { id: "input-" + i, name: "file-" + (i + 1) + "." + f, kind: f }
      : f,
  );
  if (!files.length || !plan.length)
    throw Error("Select files and specify a task.");
  return stagesOf(plan).map((steps) => {
    const result = planStage(files, steps);
    files = result.files;
    return result.stage;
  });
}

/** Files the plan leaves behind, without running anything. */
export function simulate(files: readonly Artifact[], plan: Plan): Artifact[] {
  let current = [...files];
  for (const steps of stagesOf(plan)) current = planStage(current, steps).files;
  return current;
}
