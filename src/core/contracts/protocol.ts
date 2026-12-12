import type { JobError, JobProgress, JobRequest, JobResult } from "./job";

/**
 * Versioned message protocol between the UI thread and the processing worker.
 * Bump PROTOCOL_VERSION on any breaking change; both sides reject other versions.
 */
export const PROTOCOL_VERSION = 1 as const;

export type WorkerRequestMessage = {
  readonly v: typeof PROTOCOL_VERSION;
  readonly type: "run";
  readonly id: string;
  readonly job: JobRequest;
};

export type WorkerResponseMessage =
  | {
      readonly v: typeof PROTOCOL_VERSION;
      readonly type: "progress";
      readonly id: string;
      readonly progress: JobProgress;
    }
  | {
      readonly v: typeof PROTOCOL_VERSION;
      readonly type: "result";
      readonly id: string;
      readonly result: JobResult;
    }
  | {
      readonly v: typeof PROTOCOL_VERSION;
      readonly type: "error";
      readonly id: string;
      readonly error: JobError;
    };

export function isWorkerResponse(
  value: unknown,
): value is WorkerResponseMessage {
  if (typeof value !== "object" || value === null) return false;
  const m = value as { v?: unknown; type?: unknown; id?: unknown };
  return (
    m.v === PROTOCOL_VERSION &&
    typeof m.id === "string" &&
    (m.type === "progress" || m.type === "result" || m.type === "error")
  );
}

export function isWorkerRequest(value: unknown): value is WorkerRequestMessage {
  if (typeof value !== "object" || value === null) return false;
  const m = value as {
    v?: unknown;
    type?: unknown;
    id?: unknown;
    job?: unknown;
  };
  return (
    m.v === PROTOCOL_VERSION &&
    m.type === "run" &&
    typeof m.id === "string" &&
    typeof m.job === "object" &&
    m.job !== null
  );
}
