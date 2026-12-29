import { detectBytes, detectDoc } from "./detectDoc";
import { runDocJob } from "./docClient";
import { countPages, pageSizes } from "./measure";
import { JobRejected, type WorkerClient } from "./workerClient";
import { imageTrial, fusePngResize, resizeWorkPixels } from "./imageTrial";
import { processingQueue } from "./processingQueue";
import { isImageFormat } from "@/core/contracts/file";
import type { UKind } from "@/core/docs/kinds";
import { describeStep, sizeText } from "@/core/language/describe";
import { LIMITS, formatBytes } from "@/core/limits";
import { arrange } from "@/core/organizer/arrange";
import { pdfPlan, pptxPlan } from "@/core/organizer/plan";
import { indexOf, planSchema, type Plan } from "@/core/plan";
import {
  planStage,
  stagesOf,
  type Artifact,
  type Stage,
  type Task,
} from "@/core/workflow";
import { WorkflowFailure } from "./workflowFailure";

/** A workspace file: what it is, and its current bytes. */
export interface Item {
  readonly artifact: Artifact;
  readonly file: File;
}
export interface Outcome {
  /** The workspace afterwards. Files the plan never touched are here unchanged. */
  readonly items: readonly (Item & { readonly changed: boolean })[];
  readonly notes: readonly string[];
}
export type WorkflowEvent =
  | { type: "started"; labels: string[] }
  | { type: "step"; index: number; first: number; count: number }
  | { type: "progress"; index: number; message: string }
  | { type: "validating"; index: number }
  | { type: "committed"; index: number; through: number };

type Made = { bytes: Uint8Array; name: string; mime: string };

const stem = (name: string) => name.replace(/\.[^.]+$/, "");

/**
 * Runs a validated plan on real files, one stage at a time. Each stage is resolved against the
 * files the stage before it actually produced, and its output is identified again before
 * anything else may use it. Inputs are copied and never changed.
 */
export async function runPlan(
  input: readonly Item[],
  plan: Plan,
  signal?: AbortSignal,
  notify?: (event: WorkflowEvent) => void,
): Promise<Outcome> {
  if (!input.length) throw Error("Add files before running an instruction.");
  if (input.length > 1000) throw Error("Use at most 1,000 files at a time.");
  if (input.reduce((n, i) => n + i.file.size, 0) > LIMITS.maxDocTotalBytes)
    throw Error(
      `Together these files are larger than ${formatBytes(LIMITS.maxDocTotalBytes)}.`,
    );
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener("abort", stop, { once: true });
  const notes: string[] = [];
  const touched = new Set<string>();
  const experiment = imageTrial();
  const trial = experiment?.trial;
  let items = [...input];
  let committed = false;
  const outcome = (): Outcome => ({
    items: items.map((i) => ({ ...i, changed: touched.has(i.artifact.id) })),
    notes: [...new Set(notes)],
  });
  // File is immutable. Keep reads only for this stage, never reuse a buffer
  // transferred to an image worker or cache a document across workspaces.
  const reads = new WeakMap<File, Promise<ArrayBuffer>>();
  const read = async (
    item: Item,
    mode: "inspect" | "consume" | "transfer" = "consume",
  ) => {
    const bytes =
      (mode !== "transfer" && reads.get(item.file)) || item.file.arrayBuffer();
    if (mode === "inspect") reads.set(item.file, bytes);
    else reads.delete(item.file);
    return {
      name: item.file.name,
      kind: item.artifact.kind,
      bytes: new Uint8Array(await bytes),
    };
  };

  async function document(
    id: string,
    group: readonly Item[],
    params: unknown,
    progress: (message: string) => void,
  ): Promise<Made[]> {
    const inputs = await Promise.all(group.map((item) => read(item)));
    signal?.throwIfAborted();
    const job = runDocJob(id, inputs, params, (_, message) =>
      progress(message),
    );
    controller.signal.addEventListener("abort", job.cancel, { once: true });
    try {
      const result = await job.promise;
      notes.push(...result.notes);
      return result.outputs.map((o) => ({
        bytes: o.bytes,
        name: o.name,
        mime: o.mime,
      }));
    } finally {
      controller.signal.removeEventListener("abort", job.cancel);
    }
  }

  /** Builds the page order from the real page counts, then exports it. */
  async function rearrange(
    task: Extract<Task, { engine: "arrange" }>,
    group: readonly Item[],
    progress: (message: string) => void,
  ): Promise<Made[]> {
    progress("Reading pages");
    const pdf = task.id === "pdf-organize";
    const decks = [];
    const sizes = new Map<string, { width: number; height: number }[]>();
    const blanks = task.steps.some((s) => s.op === "blank");
    for (const [i, item] of group.entries()) {
      const { bytes, name, kind } = await read(item, "inspect");
      if (pdf && blanks) sizes.set(String(i), await pageSizes(bytes));
      const count =
        sizes.get(String(i))?.length ?? (await countPages(kind, bytes));
      if (!count) throw Error(name + " has no readable pages.");
      decks.push({ name, count });
    }
    const state = arrange(
      decks,
      task.steps,
      pdf ? "pdf" : "pptx",
      (s, position) => {
        // A blank page copies the size of the page before it.
        const near =
          s.items[s.order[position - 1] ?? ""] ?? s.items[s.order[0] ?? ""];
        return (
          near?.blank ??
          sizes.get(near?.sourceId ?? "")?.[near?.index ?? 0] ?? {
            width: 595.28,
            height: 841.89,
          }
        );
      },
    );
    const { sourceIds, entries } = pdf ? pdfPlan(state) : pptxPlan(state);
    const base = stem(group[0]!.file.name).replace(/-(?:edited|merged)$/, "");
    return document(
      task.id,
      sourceIds.map((id) => group[Number(id)]!),
      {
        plan: entries,
        name: (base + (group.length > 1 ? "-merged" : "-edited")).slice(0, 120),
      },
      progress,
    );
  }

  /** Looks for the pages a step describes, says which they are, then removes or moves them. */
  async function found(
    task: Extract<Task, { engine: "found" }>,
    item: Item,
    progress: (message: string) => void,
  ): Promise<Made[] | null> {
    const { step } = task;
    const { findPages } = await import("./findPages");
    const { bytes, name, kind } = await read(item, "inspect");
    const count = await countPages(kind, bytes);
    if (!count) throw Error(name + " has no readable pages.");
    const one = kind === "pptx" ? "slide" : "page";
    const at = await findPages(
      kind,
      bytes,
      step.find === "titled"
        ? { find: "titled", title: step.title! }
        : { find: step.find },
      progress,
      signal,
    );
    const numbers = at.map((i) => i + 1);
    const list =
      numbers.length > 1
        ? numbers.slice(0, -1).join(", ") + " and " + numbers.at(-1)
        : String(numbers[0]);
    let edit: Plan;
    if (step.find === "titled") {
      if (!at.length)
        throw Error(
          `No ${one} in ${name} has “${step.title}” in its title. Use its number instead.`,
        );
      if (at.length > 1)
        throw Error(
          `${name} has “${step.title}” in the title of ${one}s ${list}. Say which number you mean.`,
        );
      const from = numbers[0]!;
      if (step.to === undefined) edit = [{ op: "remove", start: from }];
      else {
        const goal = indexOf(step.to, count) + 1;
        // Taking the page out first moves everything behind it forward.
        const to =
          step.as === "before" && from < goal
            ? goal - 1
            : step.as === "after" && from > goal
              ? goal + 1
              : goal;
        if (to === from) {
          notes.push(`“${step.title}” is already ${one} ${from} in ${name}.`);
          return null;
        }
        edit = [{ op: "move", from, to }];
      }
      if (step.to === undefined && count === 1)
        throw Error(`That is the only ${one} in ${name}.`);
      notes.push(`“${step.title}” was ${one} ${from} of ${count} in ${name}.`);
    } else {
      if (!at.length) {
        notes.push(
          `No ${step.find} ${one}s were found in ${name}, so it is unchanged.`,
        );
        return null;
      }
      if (at.length === count)
        throw Error(
          `Every ${one} in ${name} looks blank. A document needs at least one, so nothing was removed.`,
        );
      notes.push(
        `Removed ${at.length} ${step.find} ${one}${at.length === 1 ? "" : "s"} from ${name}: ${one}${at.length === 1 ? "" : "s"} ${list}. Undo brings ${at.length === 1 ? "it" : "them"} back.`,
      );
      const gone = new Set(numbers);
      const ranges: [number, number][] = [];
      for (let n = 1; n <= count; n++) {
        if (gone.has(n)) continue;
        const last = ranges.at(-1);
        if (last && last[1] === n - 1) last[1] = n;
        else ranges.push([n, n]);
      }
      edit = [{ op: "retain", ranges }];
    }
    return rearrange(
      {
        engine: "arrange",
        id: kind === "pdf" ? "pdf-organize" : "pptx-merge",
        steps: edit,
        indices: task.indices,
        output: task.output,
        ids: task.ids,
      },
      [item],
      progress,
    );
  }

  async function image(
    task: Extract<Task, { engine: "image" }>,
    item: Item,
    runner: WorkerClient,
  ): Promise<Made[]> {
    const { name, kind, bytes } = await read(item, "transfer");
    if (!isImageFormat(kind)) throw Error("Choose JPEG, PNG or WebP images.");
    const out = await runner.run(
      {
        operation: task.id,
        ...(task.id === "resize" ||
        task.id === "compress-target" ||
        task.id === "convert-png"
          ? experiment
          : undefined),
        params: task.params,
        input: { name, format: kind, bytes: bytes.buffer },
      },
      { signal: controller.signal },
    );
    return [
      { bytes: new Uint8Array(out.bytes), name: out.filename, mime: out.mime },
    ];
  }

  /** Checks what an engine returned and gives it its place in the workspace. */
  async function accept(
    task: Task,
    made: readonly Made[],
    group: readonly Item[],
    stage: Stage,
  ): Promise<Item[]> {
    const source = group[0]!;
    const expected = task.output[0]!;
    if (!made.length) throw Error("That step returned no files.");
    const [only] = made;
    if (
      stage.op === "compress" &&
      made.length === 1 &&
      expected === source.artifact.kind &&
      only!.bytes.length >= source.file.size
    ) {
      notes.push(
        `${source.file.name} is already as small as this method can make it, so it was left unchanged.`,
      );
      return [source];
    }
    const spread = !!task.many || made.length > 1;
    const out: Item[] = [];
    for (const [n, part] of made.entries()) {
      const found = detectBytes(part.bytes, part.name);
      if (!found.ok) throw Error(`${part.name} · ${found.message}`);
      const file = new File(
        [
          part.bytes.buffer instanceof ArrayBuffer
            ? (part.bytes as Uint8Array<ArrayBuffer>)
            : part.bytes.slice().buffer,
        ],
        part.name,
        {
          type: part.mime,
        },
      );
      if (expected !== "unknown" && !same(found.kind, expected) && !spread)
        throw Error(
          `${part.name} isn’t the expected ${expected.toUpperCase()} file. The workflow stopped there.`,
        );
      const id = spread ? `${task.ids[0]}#${n + 1}` : task.ids[0]!;
      const aliases = [
        ...new Set([
          ...(source.artifact.aliases ?? []),
          ...(group.length === 1 && !spread ? [source.file.name] : []),
        ]),
      ].filter((name) => name !== file.name);
      out.push({
        file,
        artifact: {
          id,
          name: file.name,
          kind: found.kind,
          bytes: file.size,
          made: true,
          ...(aliases.length ? { aliases } : {}),
          ...(spread ? { group: task.ids[0]! } : {}),
          // Measured again by the workspace. Nothing here is carried over on trust.
          ...(isImageFormat(found.kind) && source.artifact.color
            ? { color: source.artifact.color }
            : {}),
        },
      });
    }
    out.forEach((i) => touched.add(i.artifact.id));
    return out;
  }

  try {
    signal?.throwIfAborted();
    const stages = stagesOf(planSchema.parse(plan));
    let described = input.map((i) => i.artifact);
    const labels: string[] = [];
    const firsts: number[] = [];
    for (const steps of stages) {
      firsts.push(labels.length);
      labels.push(...steps.map((s) => describeStep(s, described)));
      // A workflow that can't finish fails here, before any file is produced.
      described = planStage(described, steps).files;
    }
    notify?.({ type: "started", labels });
    // Both stages were validated above. No file or history event is committed
    // until the single final export has passed the normal independent checks.
    const fused =
      trial === "rust" && input.length === 1
        ? fusePngResize(input[0]!.artifact, stages)
        : undefined;
    if (fused) {
      const source = input[0]!;
      notify?.({ type: "step", index: 0, first: 0, count: 2 });
      try {
        const made = await processingQueue.run(
          { bytes: source.file.size, exclusive: true, interactive: true },
          controller.signal,
          (runner) => image(fused.task, source, runner),
        );
        signal?.throwIfAborted();
        notify?.({ type: "validating", index: 1 });
        const intermediate = stem(made[0]!.name) + ".png";
        const artifact = {
          ...source.artifact,
          aliases: [...(source.artifact.aliases ?? []), intermediate],
        };
        items = await accept(
          fused.task,
          made,
          [{ ...source, artifact }],
          fused.stage,
        );
        notify?.({ type: "committed", index: 1, through: 2 });
        return outcome();
      } catch (error) {
        // Replay the ordinary stages to recover a valid intermediate if
        // the last codec fails. Never retry a cancellation or timeout.
        signal?.throwIfAborted();
        if (
          !(error instanceof JobRejected) ||
          !["ENCODE_FAILED", "VALIDATION_FAILED"].includes(error.error.code)
        )
          throw error;
      }
    }
    for (const [index, steps] of stages.entries()) {
      signal?.throwIfAborted();
      notify?.({
        type: "step",
        index,
        first: firsts[index]!,
        count: steps.length,
      });
      const { stage } = planStage(
        items.map((i) => i.artifact),
        steps,
      );
      const working = stage.tasks.filter((t) => t.engine !== "keep").length;
      let turn = 0;
      const results = new Map<Task, Item[]>();
      const work = async (task: Task, runner: WorkerClient) => {
        const group = task.indices.map((i) => items[i]!);
        if (task.engine === "keep") return;
        const n = ++turn;
        const report = (message: string) => {
          if (!signal?.aborted)
            notify?.({
              type: "progress",
              index,
              message:
                (working > 1 ? `File ${n} of ${working} · ` : "") + message,
            });
        };
        report(group[0]!.file.name);
        const made =
          task.engine === "image"
            ? await image(task, group[0]!, runner)
            : task.engine === "arrange"
              ? await rearrange(task, group, report)
              : task.engine === "found"
                ? await found(task, group[0]!, report)
                : await document(task.id, group, task.params, report);
        signal?.throwIfAborted();
        if (!made) return void results.set(task, group);
        results.set(task, await accept(task, made, group, stage));
      };
      const queue = stage.tasks.values();
      const drain = async () => {
        for (const task of queue) {
          controller.signal.throwIfAborted();
          const group = task.indices.map((i) => items[i]!);
          if (task.engine === "keep") {
            results.set(task, group);
            continue;
          }
          const a = group[0]!.artifact;
          const rust =
            trial === "rust" &&
            task.engine === "image" &&
            (task.id === "resize" ||
              task.id === "compress-target" ||
              task.id === "convert-png");
          let pixels = a.width && a.height ? a.width * a.height : undefined;
          if (
            task.engine === "image" &&
            task.id === "resize" &&
            a.width &&
            a.height
          ) {
            pixels = resizeWorkPixels(a.width, a.height, task.params);
          }
          await processingQueue.run(
            {
              bytes: group.reduce((sum, item) => sum + item.file.size, 0),
              pixels,
              rust,
              exclusive: task.engine !== "image",
              interactive: working === 1,
            },
            controller.signal,
            (runner) => work(task, runner),
          );
        }
      };
      const lanes = stage.tasks.every(
        (t) => t.engine === "image" || t.engine === "keep",
      )
        ? processingQueue.limits.slots
        : 1;
      await Promise.all(Array.from({ length: lanes }, drain));
      for (const item of items) reads.delete(item.file);
      signal?.throwIfAborted();
      notify?.({ type: "validating", index });
      items = stage.tasks.flatMap((task) => results.get(task)!);
      committed = true;
      notify?.({
        type: "committed",
        index,
        through: firsts[index]! + steps.length,
      });
      if (stage.limit) {
        const target = Math.round(stage.limit * 1024);
        const over = stage.tasks
          .filter((t) => t.engine !== "keep")
          .flatMap((t) => results.get(t)!)
          .sort((a, b) => b.file.size - a.file.size)[0];
        if (over && over.file.size > target) {
          touched.add(over.artifact.id);
          throw new WorkflowFailure(
            `You asked for less than ${sizeText(stage.limit)}. The smallest version of ${over.file.name} that keeps its text and layout is ${formatBytes(over.file.size)}. Use it, raise the limit, or remove some pictures and try again.`,
            items.filter((i) => touched.has(i.artifact.id)).map((i) => i.file),
            outcome(),
            { targetKB: stage.limit, bytes: over.file.size },
          );
        }
      }
    }
    return outcome();
  } catch (error) {
    if (error instanceof WorkflowFailure) throw error;
    if (!signal?.aborted && committed && touched.size)
      throw new WorkflowFailure(
        error instanceof Error ? error.message : "The next step failed.",
        items.filter((i) => touched.has(i.artifact.id)).map((i) => i.file),
        outcome(),
      );
    throw error;
  } finally {
    signal?.removeEventListener("abort", stop);
    controller.abort();
  }
}
/** Text formats share signatures, so their names decide between them. */
const TEXT: readonly UKind[] = [
  "txt",
  "md",
  "csv",
  "tsv",
  "json",
  "yaml",
  "xml",
];
const same = (a: UKind, b: UKind) =>
  a === b || (TEXT.includes(a) && TEXT.includes(b));

/** Identifies loose files and gives them workspace identities. */
export async function adopt(files: readonly File[]): Promise<Item[]> {
  return Promise.all(
    files.map(async (file, i) => {
      const found = await detectDoc(file);
      if (!found.ok) throw Error(file.name + " · " + found.message);
      return {
        file,
        artifact: {
          id: "file-" + i,
          name: file.name,
          kind: found.kind,
          bytes: file.size,
        },
      };
    }),
  );
}
