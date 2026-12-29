import type { ImageFormat } from "./file";
import type { OperationId } from "./operation";

/** Every failure FileGPT can report. Stable strings: the UI and tests key off them. */
export const JOB_ERROR_CODES = [
  "EMPTY_FILE",
  "FILE_TOO_LARGE",
  "UNSUPPORTED_FORMAT",
  "CORRUPT_FILE",
  "IMAGE_TOO_LARGE",
  "UNKNOWN_OPERATION",
  "OPERATION_NOT_APPLICABLE",
  "INVALID_PARAMS",
  "DECODE_FAILED",
  "ENCODE_FAILED",
  "TARGET_UNREACHABLE",
  "VALIDATION_FAILED",
  "CANCELLED",
  "TIMEOUT",
  "WORKER_CRASHED",
  "WORKER_UNAVAILABLE",
  "INTERNAL",
  "PASSWORD_PROTECTED",
  "LIMIT_EXCEEDED",
  "UNSAFE_ARCHIVE",
  "PARSE_FAILED",
] as const;
export type JobErrorCode = (typeof JOB_ERROR_CODES)[number];

export interface JobError {
  readonly code: JobErrorCode;
  /** Human-readable, safe to show in the UI. */
  readonly message: string;
  readonly details?: Readonly<Record<string, string | number | boolean>>;
}

/** Throwable wrapper so typed errors survive `throw` inside the worker. */
export class JobFailure extends Error {
  readonly error: JobError;
  constructor(error: JobError) {
    super(error.message);
    this.name = "JobFailure";
    this.error = error;
  }
}

export function jobError(
  code: JobErrorCode,
  message: string,
  details?: JobError["details"],
): JobError {
  return details ? { code, message, details } : { code, message };
}

export function toJobError(err: unknown): JobError {
  if (err instanceof JobFailure) return err.error;
  if (isJobError(err)) return err;
  const message = err instanceof Error ? err.message : String(err);
  return jobError("INTERNAL", `Unexpected error: ${message}`);
}

export function isJobError(value: unknown): value is JobError {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as JobError).code === "string" &&
    (JOB_ERROR_CODES as readonly string[]).includes((value as JobError).code) &&
    typeof (value as JobError).message === "string"
  );
}

export type JobStage =
  "decoding" | "resizing" | "encoding" | "optimising" | "validating";

export interface JobProgress {
  readonly stage: JobStage;
  /** 0..1 */
  readonly fraction: number;
  readonly message?: string;
}

export interface JobInput {
  readonly bytes: ArrayBuffer;
  readonly name: string;
  readonly format: ImageFormat;
}

export interface JobRequest {
  /** Explicit per-tab evaluation only. No override uses the production engine. */
  readonly trial?: "rust" | "reuse" | "baseline";
  /** Only for a fixed-quality JPEG resize trial. */
  readonly sequentialJpeg?: boolean;
  readonly operation: OperationId;
  readonly params: unknown;
  readonly input: JobInput;
}

export interface ValidationCheck {
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface ValidationReport {
  readonly ok: boolean;
  readonly checks: readonly ValidationCheck[];
}

export interface JobStats {
  readonly profile?: Readonly<Record<string, number | boolean | string>>;
  readonly inputBytes: number;
  readonly outputBytes: number;
  readonly inputWidth: number;
  readonly inputHeight: number;
  readonly durationMs: number;
  /** Encoder quality actually used, when the format is lossy. */
  readonly quality?: number;
  /** Number of encoder runs (target-size search). */
  readonly attempts?: number;
  /** True when dimensions were reduced to reach a target size. */
  readonly downscaled?: boolean;
}

export interface JobResult {
  readonly bytes: ArrayBuffer;
  readonly format: ImageFormat;
  readonly mime: string;
  readonly width: number;
  readonly height: number;
  readonly filename: string;
  readonly stats: JobStats;
  readonly validation: ValidationReport;
}
