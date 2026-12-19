import { detectDoc } from "./detectDoc";
import { runDocJob, type DocJob } from "./docClient";
import { WorkerClient, createProcessingWorker } from "./workerClient";
import { isImageFormat } from "@/core/contracts/file";
import { planSchema, type Plan } from "@/core/assistant";
import { LIMITS, formatBytes } from "@/core/limits";
import { WorkflowFailure } from "./workflowFailure";
import { compileWorkflow, selectionFor, type Stage } from "@/core/workflow";

export type WorkflowEvent =
  | { type: "started"; stages: Stage[] }
  | { type: "step"; index: number; op: Stage["op"] }
  | { type: "progress"; index: number; fraction: number; message: string }
  | { type: "committed"; index: number; files: File[] }
  | { type: "failed" | "cancelled"; index: number; error: unknown }
  | { type: "completed"; files: File[] };
async function inspect(files: File[]) {
  if (
    !files.length ||
    files.length > 50 ||
    files.reduce((n, f) => n + f.size, 0) > LIMITS.maxDocTotalBytes
  )
    throw Error("Check file count and combined size.");
  return Promise.all(
    files.map(async (file) => {
      const result = await detectDoc(file);
      if (!result.ok) throw Error(file.name + " · " + result.message);
      return { kind: result.kind, bytes: result.bytes, name: file.name };
    }),
  );
}

export async function execute(
  files: File[],
  plan: Plan,
  signal?: AbortSignal,
  notify?: (event: WorkflowEvent) => void,
) {
  const client = new WorkerClient(createProcessingWorker);
  let committed: File[] = [];
  let second: WorkerClient | undefined;
  let current: DocJob | undefined,
    index = -1;
  const stop = () => {
    client.cancel();
    second?.cancel();
    current?.cancel();
  };
  signal?.addEventListener("abort", stop, { once: true });
  try {
    signal?.throwIfAborted();
    const validated = planSchema.parse(plan);
    let inputs = await inspect(files);
    const selected = selectionFor(inputs, validated);
    inputs = selected.map((i) => inputs[i]);
    files = selected.map((i) => files[i]);
    const stages = compileWorkflow(
      inputs.map((i) => i.kind),
      validated[0].op === "scope" ? validated.slice(1) : validated,
    );
    notify?.({ type: "started", stages });
    for (const stage of stages) {
      index++;
      signal?.throwIfAborted();
      if (index > 0) inputs = await inspect(files);
      if (
        stage.input.length !== inputs.length ||
        inputs.some((i, n) => i.kind !== stage.input[n])
      )
        throw Error(
          "Unexpected output format. The workflow stopped before the next operation.",
        );
      notify?.({ type: "step", index, op: stage.op });
      const next: File[] = [];
      const parallel =
        stage.tasks.length > 1 &&
        stage.tasks.every((t) => t.engine === "image") &&
        typeof navigator !== "undefined" &&
        navigator.hardwareConcurrency >= 6 &&
        ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ??
          0) >= 4 &&
        inputs.every((i) => i.bytes.length <= 4 * 1024 * 1024);
      const imageTask = async (
        task: (typeof stage.tasks)[number],
        runner: WorkerClient,
      ) => {
        if (task.engine !== "image") throw Error("Expected image task");
        const { kind, name, bytes } = inputs[task.indices[0]];
        if (!isImageFormat(kind)) throw Error("Expected a supported image.");
        const out = await runner.run(
          {
            operation: task.id,
            params: task.params,
            input: { name, format: kind, bytes: bytes.slice().buffer },
          },
          { signal },
        );
        return new File([out.bytes], out.filename, { type: out.mime });
      };
      for (let n = 0; n < stage.tasks.length; n++) {
        const task = stage.tasks[n];
        signal?.throwIfAborted();
        const group = task.indices.map((i) => inputs[i]);
        if (task.engine === "keep") {
          next.push(files[task.indices[0]]);
          continue;
        }
        if (task.engine === "image") {
          if (parallel && stage.tasks[n + 1]) {
            second ??= new WorkerClient(createProcessingWorker);
            next.push(
              ...(await Promise.all([
                imageTask(task, client),
                imageTask(stage.tasks[++n], second),
              ])),
            );
          } else next.push(await imageTask(task, client));
        } else {
          current = runDocJob(
            task.id,
            group,
            task.params,
            (fraction, message) => {
              if (!signal?.aborted)
                notify?.({ type: "progress", index, fraction, message });
            },
          );
          const result = await current.promise;
          current = undefined;
          for (const out of result.outputs)
            next.push(
              new File([out.bytes.slice().buffer], out.name, {
                type: out.mime,
              }),
            );
        }
      }
      signal?.throwIfAborted();
      files = next;
      committed = files;
      notify?.({ type: "committed", index, files });
      if (stage.limit) {
        const target = Math.round(stage.limit * 1024);
        const largest = Math.max(...files.map((file) => file.size));
        if (largest > target)
          throw Error(
            `The largest result is ${formatBytes(largest)}, ${(largest - target).toLocaleString()} bytes above target. Try a limit of at least ${Math.ceil(largest / 1024)} KB.`,
          );
      }
    }
    notify?.({ type: "completed", files });
    return files;
  } catch (error) {
    notify?.({ type: signal?.aborted ? "cancelled" : "failed", index, error });
    if (!signal?.aborted && committed.length)
      throw new WorkflowFailure(
        error instanceof Error ? error.message : "The next step failed.",
        committed,
      );
    throw error;
  } finally {
    signal?.removeEventListener("abort", stop);
    client.dispose();
    second?.dispose();
  }
}
