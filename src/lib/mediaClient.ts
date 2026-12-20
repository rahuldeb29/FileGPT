import { docOp } from "@/core/docs/ops";
import { KIND_INFO, sniffUniversal } from "@/core/docs/kinds";
import type { MediaSettings } from "@/core/docs/media";
import type { RunInput } from "@/engines/run";
import { stem, type ValidatedResult, type Progress } from "@/engines/types";
import type { DocJob } from "./docClient";
import { JobFailure, jobError } from "@/core/contracts/job";

/** Encoding fills a processor core, so one file is encoded at a time, across tabs where possible. */
const LOCK = "filegpt-media";
const IDLE_MS = 60_000;
const LIMIT_MS = 360_000;
let idle: Worker | undefined;
let sleep: ReturnType<typeof setTimeout> | undefined;
let last: Promise<unknown> = Promise.resolve();

function wake() {
  clearTimeout(sleep);
  const worker =
    idle ?? new Worker("/convert-media.worker.js", { type: "module" });
  idle = undefined;
  return worker;
}
function rest(worker: Worker) {
  worker.onmessage = worker.onerror = null;
  idle = worker;
  sleep = setTimeout(() => {
    idle?.terminate();
    idle = undefined;
  }, IDLE_MS);
}
function inTurn<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> {
  // Keep a local queue even if an embedded browser denies access to Web Locks.
  // Cancelling a waiter rejects it immediately without advancing the queue.
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    last = last
      .then(async () => {
        signal.throwIfAborted();
        let acquired = false;
        try {
          if (navigator.locks) {
            return (await navigator.locks.request(LOCK, { signal }, () => {
              acquired = true;
              signal.throwIfAborted();
              return run();
            })) as T;
          }
        } catch (error) {
          // Never run an encode twice if the callback itself failed.
          if (
            acquired ||
            signal.aborted ||
            !(error instanceof DOMException) ||
            !["SecurityError", "NotSupportedError", "NotAllowedError"].includes(
              error.name,
            )
          )
            throw error;
        }
        return run();
      })
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

export function mediaJob(
  id: string,
  input: RunInput,
  raw: unknown,
  progress: Progress,
): DocJob {
  const controller = new AbortController();
  const { signal } = controller;
  const cancelled = () => new JobFailure(jobError("CANCELLED", "Cancelled."));
  const op = docOp(id);
  const parsed = op?.params.safeParse(raw);
  if (!parsed?.success || !op?.accepts.includes(input.kind))
    return {
      promise: Promise.reject(Error("Check format and settings.")),
      cancel() {},
    };
  const settings = parsed.data as MediaSettings;
  const queued = setTimeout(
    () => controller.abort(new Error("The converter is busy. Try again.")),
    LIMIT_MS,
  );

  const encode = () =>
    new Promise<ValidatedResult>((resolve, reject) => {
      const started = Date.now();
      clearTimeout(queued);
      const worker = wake();
      const stop = () => fail(cancelled());
      const timer = setTimeout(
        () => fail(Error("Media processing timed out.")),
        LIMIT_MS,
      );
      function finish() {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
      }
      function fail(e: Error) {
        finish();
        worker.onmessage = worker.onerror = null;
        worker.terminate();
        reject(e);
      }
      signal.addEventListener("abort", stop);
      worker.onerror = () =>
        fail(Error("Unable to load the local media engine."));
      worker.onmessage = ({
        data,
      }: {
        data: { error?: string; fraction?: number; bytes?: Uint8Array };
      }) => {
        if (data.fraction !== undefined) {
          progress(data.fraction, "Converting on your device");
          return;
        }
        const bytes = data.bytes;
        if (!bytes) return fail(Error(data.error || "Transcoding failed."));
        const name = stem(input.name) + "-converted." + settings.format;
        if (sniffUniversal(bytes, name) !== settings.format)
          return fail(Error("Unexpected output format."));
        finish();
        rest(worker);
        resolve({
          outputs: [{ bytes, name, mime: KIND_INFO[settings.format].mime }],
          notes: [
            "Encoded locally with FFmpeg. Player support varies by codec.",
          ],
          facts: { "Output size": bytes.length.toLocaleString() + " bytes" },
          durationMs: Date.now() - started,
          inputBytes: input.bytes.length,
          outputBytes: bytes.length,
          validation: {
            ok: true,
            checks: [
              {
                name: "Format and duration",
                passed: true,
                detail: "Output reopened with FFprobe",
              },
            ],
          },
        });
      };
      try {
        progress(0, "Getting the converter ready");
        worker.postMessage({ bytes: input.bytes, settings });
      } catch {
        fail(Error("Could not start the local converter."));
      }
    });

  progress(0, "Waiting for the local converter");
  return {
    promise: inTurn(signal, encode).finally(() => clearTimeout(queued)),
    cancel: () => controller.abort(cancelled()),
  };
}
