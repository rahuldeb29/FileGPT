/**
 * Runs a document operation. Worker operations go to a dedicated document worker, created per
 * job so cancel can terminate it mid-operation (WASM and pdf-lib can't be interrupted otherwise).
 * Operations that need the DOM (PDF.js page rendering) run on the page via pdfRender.
 */
import { JobFailure, jobError } from "@/core/contracts/job";
import { docOp } from "@/core/docs/ops";
import { mediaJob } from "./mediaClient";
import { cutoutJob } from "./cutoutClient";
import type { RunInput } from "@/engines/run";
import type { Progress, ValidatedResult } from "@/engines/types";
import type { DocWorkerRequest, DocWorkerResponse } from "./docProtocol";

/** Generous: large merges and target-size searches over photo PDFs can take minutes. */
const TIMEOUT_MS = 10 * 60 * 1000;
// A warm compression worker retains its last input as well as codec memory.
const MAX_IDLE_INPUT = 16 * 1024 * 1024;
function zipTrial() {
  try {
    return window.sessionStorage.getItem("filegpt.zipTrial") === "rust";
  } catch {
    return false;
  }
}

let seq = 0;
// Only completed compression jobs may share a worker. Cancelling a live
// lease always terminates it, including any synchronous WASM work.
let idle: Worker | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
function acquire(reusable: boolean) {
  if (reusable && idle) {
    clearTimeout(expiry);
    const worker = idle;
    idle = undefined;
    return worker;
  }
  return new Worker(new URL("../worker/doc.worker.ts", import.meta.url), {
    type: "module",
  });
}
function release(worker: Worker, reusable: boolean) {
  if (!reusable) {
    worker.terminate();
    return;
  }
  worker.onmessage = null;
  worker.onerror = null;
  idle?.terminate();
  clearTimeout(expiry);
  idle = worker;
  expiry = setTimeout(() => {
    idle?.terminate();
    idle = undefined;
  }, 30000);
}

export interface DocJob {
  readonly promise: Promise<ValidatedResult>;
  cancel(): void;
}

export function runDocJob(
  op: string,
  inputs: RunInput[],
  params: unknown,
  progress: Progress,
): DocJob {
  const def = docOp(op);
  if (op === "pdf-compress" && def) {
    const parsed = def.params.safeParse(params);
    if (parsed.success) {
      const settings = parsed.data as import("./pdfExtreme").Settings;
      if (
        settings.rasterize &&
        ["custom", "max"].includes(settings.preset) &&
        !settings.preserveText &&
        !settings.preserveVectors &&
        !settings.preserveLinks &&
        !settings.preserveForms
      ) {
        const job = runDocJob(
          op,
          inputs,
          { ...settings, rasterize: false },
          (f, s) => progress(f * 0.45, s),
        );
        const controller = new AbortController();
        return {
          promise: job.promise.then(async (result) =>
            (await import("./pdfExtreme")).extreme(
              inputs[0],
              settings,
              result,
              progress,
              controller.signal,
            ),
          ),
          cancel() {
            controller.abort();
            job.cancel();
          },
        };
      }
    }
  }
  if (def?.runtime === "segmentation")
    return cutoutJob(inputs, params, progress);
  if (def?.runtime === "media")
    return mediaJob(op, inputs[0], params, progress);
  if (def?.runtime === "main") {
    const controller = new AbortController();
    const promise = import("./pdfRender").then((m) =>
      m.runMainOp(op, inputs, params, progress, controller.signal),
    );
    const stopped = new Promise<never>((_, reject) =>
      controller.signal.addEventListener(
        "abort",
        () => reject(new JobFailure(jobError("CANCELLED", "Cancelled."))),
        { once: true },
      ),
    );
    return {
      promise: Promise.race([promise, stopped]),
      cancel: () => controller.abort(),
    };
  }

  const id = ++seq;
  const reusable = /^(pdf|docx|xlsx|pptx)-compress$/.test(op);
  const worker = acquire(reusable);
  let settle: ((r: ValidatedResult | JobFailure) => void) | undefined;
  const promise = new Promise<ValidatedResult>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        done(
          new JobFailure(
            jobError(
              "TIMEOUT",
              "This took longer than 10 minutes and was stopped.",
            ),
          ),
        ),
      TIMEOUT_MS,
    );
    const done = (r: ValidatedResult | JobFailure, retire = false) => {
      clearTimeout(timer);
      release(
        worker,
        reusable &&
          !retire &&
          !(r instanceof JobFailure) &&
          inputs.reduce((n, i) => n + i.bytes.byteLength, 0) <= MAX_IDLE_INPUT,
      );
      settle = undefined;
      if (r instanceof JobFailure) reject(r);
      else resolve(r);
    };
    settle = done;
    worker.onmessage = (e: MessageEvent<DocWorkerResponse>) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.type === "progress") progress(m.fraction, m.message);
      else if (m.type === "result") done(m.result, m.retire);
      else if (m.type === "error") done(new JobFailure(m.error));
    };
    worker.onerror = (e) => {
      e.preventDefault();
      done(
        new JobFailure(
          jobError(
            "WORKER_CRASHED",
            "The processing worker stopped unexpectedly. The file may be too large for this device.",
          ),
        ),
      );
    };
  });
  // Borrow all caller inputs. Transfer only fresh, independently allocated
  // compression copies. Buffer.slice() can alias the original backing store.
  const req: DocWorkerRequest = {
    type: "run",
    id,
    op,
    inputs,
    params,
  };
  try {
    if (op === "archive-extract" && inputs[0]?.kind === "gz") {
      req.gzipTrial =
        window.sessionStorage.getItem("filegpt.gzipTrial") === "rust";
    } else if ((op === "archive-extract" && inputs[0]?.kind === "zip") ||
      /^(pptx|docx|xlsx)-compress$/.test(op)) {
      req.zipTrial = zipTrial();
    } else if (op === "image-crop" || op === "image-rotate") {
      req.imageTrial =
        window.sessionStorage.getItem("filegpt.imageTrial") === "rust";
    }
  } catch {
    // Storage may be disabled. Leave the default engine selected.
  }
  try {
    if (reusable) {
      const copies = inputs.map((i) => ({ ...i, bytes: new Uint8Array(i.bytes) }));
      worker.postMessage({ ...req, inputs: copies }, copies.map((i) => i.bytes.buffer));
    } else {
      worker.postMessage(req);
    }
  } catch {
    settle?.(new JobFailure(jobError("WORKER_UNAVAILABLE", "Could not send this document to the worker.")));
  }
  return {
    promise,
    cancel: () => settle?.(new JobFailure(jobError("CANCELLED", "Cancelled."))),
  };
}

export interface LevelMeasurement {
  readonly bytes: number;
  readonly images: number;
  readonly recoded: number;
}

/**
 * Measures a document at several compression levels with real trial runs in a dedicated
 * document worker. `onLevel` fires as each level finishes. `cancel` terminates the worker, so
 * a superseded estimate stops using CPU at once.
 */
export function measureLevels(
  kind: import("./docProtocol").CompressibleKind,
  input: RunInput,
  levels: import("./docProtocol").MeasureLevel[],
  onLevel: (index: number, m: LevelMeasurement) => void,
): { promise: Promise<void>; cancel(): void } {
  const id = ++seq;
  const worker = acquire(true);
  let finish: ((err?: Error, retire?: boolean) => void) | undefined;
  const promise = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => finish?.(new JobFailure(jobError("TIMEOUT", "Document estimation timed out."))), TIMEOUT_MS);
    finish = (err, retire) => {
      clearTimeout(timer);
      release(worker, !err && !retire && input.bytes.byteLength <= MAX_IDLE_INPUT);
      finish = undefined;
      if (err) reject(err);
      else resolve();
    };
    worker.onmessage = (e: MessageEvent<DocWorkerResponse>) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.type === "level") onLevel(m.index, m);
      else if (m.type === "estimated") finish?.(undefined, m.retire);
      else if (m.type === "error") finish?.(new JobFailure(m.error));
    };
    worker.onerror = (e) => {
      e.preventDefault();
      finish?.(new Error("The estimate worker stopped."));
    };
  });
  try {
    const bytes = new Uint8Array(input.bytes);
    const req: DocWorkerRequest = {
      type: "estimate",
      zipTrial: kind !== "pdf" && zipTrial(),
      id,
      kind,
      input: { ...input, bytes },
      levels,
    };
    worker.postMessage(req, [bytes.buffer]);
  } catch {
    finish?.(new Error("Could not send this document for estimation."));
  }
  return {
    promise,
    cancel: () => finish?.(new JobFailure(jobError("CANCELLED", "Cancelled."))),
  };
}
