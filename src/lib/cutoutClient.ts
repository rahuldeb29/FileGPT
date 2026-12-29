import { jobError, JobFailure } from "@/core/contracts/job";
import { docOp } from "@/core/docs/ops";
import { validateOutputs, type RunInput } from "@/engines/run";
import {
  stem,
  uniqueNames,
  type Progress,
  type ValidatedResult,
} from "@/engines/types";
import type { DocJob } from "./docClient";
let cached: Worker | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
let queue = Promise.resolve();
export function cutoutJob(
  inputs: RunInput[],
  raw: unknown,
  progress: Progress,
): DocJob {
  let job: DocJob | undefined;
  let cancelled = false;
  const promise = queue.then(() => {
    if (cancelled) throw new JobFailure(jobError("CANCELLED", "Cancelled."));
    job = start(inputs, raw, progress);
    return job.promise;
  });
  queue = promise.then(
    () => undefined,
    () => undefined,
  );
  return {
    promise,
    cancel() {
      cancelled = true;
      job?.cancel();
    },
  };
}
function start(inputs: RunInput[], raw: unknown, progress: Progress): DocJob {
  clearTimeout(expiry);
  const worker = (cached ??= new Worker("/cutout.worker.js", {
    type: "module",
  }));
  const started = Date.now();
  let cancel = () => {};
  const promise = new Promise<ValidatedResult>((resolve, reject) => {
    const timer = setTimeout(
      () => fail(Error("Background removal timed out.")),
      300000,
    );
    function clean() {
      cancel = () => {};
      clearTimeout(timer);
      worker.onmessage = worker.onerror = null;
    }
    function fail(error: Error) {
      clean();
      worker.terminate();
      if (cached === worker) cached = undefined;
      reject(error);
    }
    cancel = () => fail(new JobFailure(jobError("CANCELLED", "Cancelled.")));
    worker.onerror = () =>
      fail(Error("Could not start the local segmentation worker."));
    worker.onmessage = async ({
      data,
    }: {
      data: {
        outputs?: Uint8Array[];
        progress?: number;
        message?: string;
        error?: string;
      };
    }) => {
      if (data.progress !== undefined) {
        progress(data.progress, data.message ?? "Processing");
        return;
      }
      if (!data.outputs)
        return fail(Error(data.error ?? "Segmentation failed."));
      try {
        if (data.outputs.length !== inputs.length) throw Error("Incomplete cutout batch.");
        const outputs = uniqueNames(
          data.outputs.map((bytes, i) => ({
            bytes,
            mime: "image/png",
            name: stem(inputs[i].name) + "-cutout.png",
          })),
        );
        const notes = [
          "Local U²-Net segmentation. Inspect fine hair and transparent edges before use.",
        ];
        const validation = await validateOutputs("image-background", {
          outputs,
          notes,
        });
        if (cached !== worker) return;
        clean();
        expiry = setTimeout(() => {
          if (cached === worker) {
            worker.terminate();
            cached = undefined;
          }
        }, 30000);
        resolve({
          outputs,
          notes,
          validation,
          durationMs: Date.now() - started,
          inputBytes: inputs.reduce((n, f) => n + f.bytes.length, 0),
          outputBytes: outputs.reduce((n, f) => n + f.bytes.length, 0),
        });
      } catch (e) {
        fail(e as Error);
      }
    };
    const settings = docOp("image-background")?.params.safeParse(raw);
    if (!settings?.success) return fail(Error("Check your image settings."));
    let maskTrial = false;
    try {
      maskTrial = window.sessionStorage.getItem("filegpt.maskTrial") === "rust";
    } catch {
      // Storage may be disabled.
    }
    try {
      worker.postMessage({
        maskTrial,
        // Structured clone can share immutable Blob storage. Do not clone a
        // whole typed array into the worker just to wrap it in another Blob.
        inputs: inputs.map(({ bytes }) =>
          new Blob([
            bytes.buffer instanceof ArrayBuffer
              ? (bytes as Uint8Array<ArrayBuffer>)
              : bytes.slice(),
          ]),
        ),
        settings: settings.data,
      });
    } catch (e) {
      fail(e as Error);
    }
  });
  return { promise, cancel: () => cancel() };
}
