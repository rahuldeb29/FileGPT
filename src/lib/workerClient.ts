/**
 * Browser worker adapter: a promise API over the processing worker.
 *  - request ids correlate responses
 *  - progress callbacks
 *  - cancel = terminate the worker (the only way to stop WASM mid-encode) + lazy respawn
 *  - timeout and crash recovery reject pending jobs with typed errors
 *  - input bytes are transferred, not copied
 */
import {
  jobError,
  type JobError,
  type JobProgress,
  type JobRequest,
  type JobResult,
} from "@/core/contracts/job";
import {
  PROTOCOL_VERSION,
  isWorkerResponse,
  type WorkerRequestMessage,
} from "@/core/contracts/protocol";
import { LIMITS } from "@/core/limits";

/** The subset of the Worker API the client uses — lets tests inject a fake. */
export interface WorkerLike {
  postMessage(message: WorkerRequestMessage, transfer: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export type WorkerFactory = () => WorkerLike;

export class JobRejected extends Error {
  readonly error: JobError;
  constructor(error: JobError) {
    super(error.message);
    this.name = "JobRejected";
    this.error = error;
  }
}

interface Pending {
  detach(): void;
  resolve(result: JobResult): void;
  reject(err: JobRejected): void;
  onProgress: ((p: JobProgress) => void) | undefined;
  timer: ReturnType<typeof setTimeout>;
}

export interface RunOptions {
  onProgress?: (p: JobProgress) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export class WorkerClient {
  private worker: WorkerLike | null = null;
  private readonly pending = new Map<string, Pending>();
  private seq = 0;
  private recycle = false;

  constructor(
    private readonly factory: WorkerFactory,
    private readonly defaults: { timeoutMs: number } = {
      timeoutMs: LIMITS.jobTimeoutMs,
    },
  ) {}

  get busy(): boolean {
    return this.pending.size > 0;
  }

  run(job: JobRequest, opts: RunOptions = {}): Promise<JobResult> {
    if (opts.signal?.aborted) {
      return Promise.reject(
        new JobRejected(jobError("CANCELLED", "Cancelled.")),
      );
    }
    let worker: WorkerLike;
    try {
      worker = this.ensureWorker();
    } catch {
      return Promise.reject(
        new JobRejected(
          jobError(
            "WORKER_UNAVAILABLE",
            "This browser can't start a background worker.",
          ),
        ),
      );
    }
    const id = `job-${++this.seq}`;

    return new Promise<JobResult>((resolve, reject) => {
      const timeoutMs = opts.timeoutMs ?? this.defaults.timeoutMs;
      const timer = setTimeout(() => {
        this.failAll(
          jobError(
            "TIMEOUT",
            `Processing took longer than ${Math.round(timeoutMs / 1000)} seconds.`,
          ),
        );
      }, timeoutMs);
      const abort = () => this.cancel();
      this.pending.set(id, {
        detach: () => opts.signal?.removeEventListener("abort", abort),
        resolve,
        reject,
        onProgress: opts.onProgress,
        timer,
      });

      opts.signal?.addEventListener("abort", abort, {
        once: true,
      });

      const message: WorkerRequestMessage = {
        v: PROTOCOL_VERSION,
        type: "run",
        id,
        job,
      };
      try {
        worker.postMessage(message, [job.input.bytes]);
      } catch {
        this.settle(id);
        reject(
          new JobRejected(
            jobError(
              "WORKER_UNAVAILABLE",
              "Could not send this file to the worker.",
            ),
          ),
        );
      }
    });
  }

  /** Stop all running work immediately. The next run() spawns a fresh worker. */
  cancel(): void {
    this.failAll(jobError("CANCELLED", "Cancelled."));
  }

  dispose(): void {
    this.cancel();
  }

  private ensureWorker(): WorkerLike {
    if (this.worker) return this.worker;
    const w = this.factory();
    w.onmessage = (event) => this.onMessage(event.data);
    w.onerror = (event) => {
      event.preventDefault?.();
      this.failAll(
        jobError(
          "WORKER_CRASHED",
          "The processing worker stopped unexpectedly. Please try again.",
        ),
      );
    };
    this.worker = w;
    return w;
  }

  private onMessage(data: unknown): void {
    if (!isWorkerResponse(data)) return;
    const p = this.pending.get(data.id);
    if (!p) return; // late message from a cancelled job
    switch (data.type) {
      case "progress":
        p.onProgress?.(data.progress);
        return;
      case "result":
        if (Number(data.result.stats?.profile?.linear) > 16 * 1024 * 1024)
          this.recycle = true;
        this.settle(data.id);
        p.resolve(data.result);
        return;
      case "error":
        // A failed codec may have grown its heap before reporting metrics.
        this.recycle = true;
        this.settle(data.id);
        p.reject(new JobRejected(data.error));
        return;
    }
  }

  private settle(id: string): void {
    const p = this.pending.get(id);
    p?.detach();
    if (p) clearTimeout(p.timer);
    this.pending.delete(id);
    // A reference timeout alone leaves committed WASM pages in the process.
    // Wait for any other in-flight jobs before retiring the entire worker.
    if (!this.busy && this.recycle) this.dispose();
  }

  /** Reject everything in flight and discard the worker (it may be wedged mid-encode). */
  private failAll(error: JobError): void {
    const entries = [...this.pending.values()];
    for (const p of entries) {
      p.detach();
      clearTimeout(p.timer);
    }
    this.pending.clear();
    this.recycle = false;
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.terminate();
      this.worker = null;
    }
    for (const p of entries) p.reject(new JobRejected(error));
  }
}

/** Default factory: the bundled module worker. */
export function createProcessingWorker(): WorkerLike {
  return new Worker(
    new URL("../worker/processing.worker.ts", import.meta.url),
    {
      type: "module",
      name: "filegpt-processing",
    },
  ) as unknown as WorkerLike;
}
