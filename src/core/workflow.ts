import type { Plan } from "./assistant";
import { isImageFormat } from "./contracts/file";
import type { OperationId } from "./contracts/operation";
import type { UKind } from "./docs/kinds";
import { docOp, opAcceptsFiles } from "./docs/ops";
import { registry } from "./registry/registry";

type Task = { indices: number[]; output: UKind[] } & (
  | { engine: "image"; id: OperationId; params: unknown }
  | { engine: "document"; id: string; params: unknown }
  | { engine: "keep" }
);
export type Stage = {
  op: Plan[number]["op"];
  input: UKind[];
  output: UKind[];
  tasks: Task[];
  limit?: number;
};
export function selectionFor(
  files: readonly { name: string; kind: UKind }[],
  plan: Plan,
) {
  const step = plan[0];
  const indices = files.map((_, i) => i);
  if (step?.op !== "scope") return indices;
  const key = step.name.toLowerCase();
  const matches = indices.filter((i) => {
    const name = files[i].name.toLowerCase();
    return (
      name === key ||
      (step.exclude &&
        !key.includes(".") &&
        name.replace(/\.[^.]+$/, "") === key)
    );
  });
  if (matches.length !== 1)
    throw Error("Specify a unique attached filename with @.");
  if (!step.exclude) return matches;
  const selected = indices.filter(
    (i) =>
      i !== matches[0] &&
      (step.kind ? files[i].kind === step.kind : isImageFormat(files[i].kind)),
  );
  if (!selected.length)
    throw Error("No matching files remain after the exclusion.");
  return selected;
}

// Resolve every operation and input edge before starting a worker. Every task consumes
// only files from the previous stage. A conversion may pass an existing PDF through.
export function compileWorkflow(kinds: UKind[], plan: Plan): Stage[] {
  if (!kinds.length || !plan.length)
    throw Error("Select files and specify a task.");
  const stages: Stage[] = [];
  function stage(
    step: Plan[number],
    build: (task: Task[], all: number[]) => void,
  ) {
    const tasks: Task[] = [];
    build(
      tasks,
      kinds.map((_, i) => i),
    );
    const output = tasks.flatMap((t) => t.output);
    stages.push({
      op: step.op,
      input: kinds,
      output,
      tasks,
      limit: step.op === "compress" ? step.targetKB : undefined,
    });
    kinds = output;
  }
  function document(
    id: string,
    indices: number[],
    settings: unknown,
    output: UKind[],
  ): Task {
    const op = docOp(id);
    if (!op) throw Error("This action is unavailable for the selected files.");
    if (
      !opAcceptsFiles(
        op,
        indices.map((i) => kinds[i]),
      )
    )
      throw Error("Check the file types and count for " + op.name + ".");
    const parsed = op.params.safeParse(settings);
    if (!parsed.success)
      throw Error(op.name + " · " + parsed.error.issues[0].message);
    return { engine: "document", id, indices, params: parsed.data, output };
  }
  const image = plan.find((p) => p.op === "slideImage");
  if (image) {
    const decks = kinds.filter((k) => k === "pptx").length;
    const merge =
      plan.length === 2 && plan[0].op === "merge" && plan[1] === image;
    if ((decks > 1 && !merge) || (plan.length !== 1 && !merge))
      throw Error(
        "Specify a presentation merge followed by a single image insertion.",
      );
    stage(image, (tasks, all) =>
      tasks.push(document("pptx-image", all, { slide: image.slide }, ["pptx"])),
    );
    return stages;
  }
  if (plan.some((p) => p.op === "place")) {
    stage(plan[0], (tasks, all) =>
      tasks.push(document("pdf-compose", all, { plan }, ["pdf"])),
    );
    return stages;
  }
  for (const step of plan)
    stage(step, (tasks, all) => {
      const first = kinds[0];
      if (step.op === "pdf") {
        for (const i of all) {
          const kind = kinds[i];
          if (kind === "pdf") {
            tasks.push({ engine: "keep", indices: [i], output: ["pdf"] });
            continue;
          }
          const id = ["jpeg", "png", "webp", "gif", "bmp"].includes(kind)
            ? "images-to-pdf"
            : kind + "-to-pdf";
          tasks.push(document(id, [i], {}, ["pdf"]));
        }
        return;
      }
      if (
        step.op === "resize" ||
        step.op === "convert" ||
        (step.op === "compress" && isImageFormat(first))
      ) {
        const id =
          step.op === "resize"
            ? "resize"
            : step.op === "compress"
              ? "compress-target"
              : "convert-" + step.format;
        const params =
          step.op === "resize"
            ? { width: step.width }
            : step.op === "compress"
              ? { targetKB: step.targetKB }
              : {};
        for (const i of all) {
          const kind = kinds[i];
          if (!isImageFormat(kind))
            throw Error("Choose JPEG, PNG or WebP images.");
          const checked = registry.parseParams(id, kind, params);
          if (!checked.ok) throw Error(checked.error.message);
          tasks.push({
            engine: "image",
            id: checked.op.id,
            indices: [i],
            params: checked.params,
            output: [checked.output],
          });
        }
        return;
      }
      let id: string,
        params: Record<string, unknown> = {},
        output: UKind[] = kinds;
      switch (step.op) {
        case "merge":
          id = first + "-merge";
          output = [first];
          break;
        case "extract":
          id = "pdf-extract-pages";
          params = { pages: step.pages };
          break;
        case "word":
        case "scanWord":
          id = "pdf-to-word";
          params = step.op === "scanWord" ? { mode: "ocr" } : {};
          output = kinds.map(() => "docx");
          break;
        case "imagesPdf":
          id = "images-to-pdf";
          output = ["pdf"];
          break;
        case "balancedPdf":
        case "strongPdf":
          id = "pdf-compress";
          params = { preset: step.op === "balancedPdf" ? "balanced" : "max" };
          break;
        case "background":
          id = "image-background";
          output = kinds.map(() => "png");
          break;
        case "metadata":
          id = (isImageFormat(first) ? "image" : "pdf") + "-remove-metadata";
          break;
        case "zip":
          id = "zip-create";
          output = ["zip"];
          break;
        case "compress": {
          const media = ["video-compress", "audio-convert"].find((k) =>
            docOp(k)?.accepts.includes(first),
          );
          id = media ?? first + "-compress";
          params = media
            ? { targetKB: step.targetKB }
            : { preset: "custom", targetKB: step.targetKB };
          if (media)
            output = kinds.map(() =>
              media === "audio-convert" ? "mp3" : "mp4",
            );
          break;
        }
        default:
          throw Error(
            "Use the PDF or PowerPoint organizer for page and slide commands.",
          );
      }
      if (docOp(id)?.maxFiles === 1)
        for (const i of all) tasks.push(document(id, [i], params, [output[i]]));
      else tasks.push(document(id, all, params, output));
    });
  return stages;
}
