/** Messages between the page and the document worker (src/worker/doc.worker.ts). */
import type { JobError } from "@/core/contracts/job";
import type { RunInput } from "@/engines/run";
import type { ValidatedResult } from "@/engines/types";

export interface MeasureLevel {
  readonly quality: number | null;
  readonly maxDim: number | null;
}

export type CompressibleKind = "pdf" | "pptx" | "docx" | "xlsx";

export type DocWorkerRequest =
  | {
      type: "run";
      gzipTrial?: boolean;
      zipTrial?: boolean;
      imageTrial?: boolean;
      id: number;
      op: string;
      inputs: RunInput[];
      params: unknown;
    }
  | {
      /** Trial compression at each level, for size estimates. */
      type: "estimate";
      zipTrial?: boolean;
      id: number;
      kind: CompressibleKind;
      input: RunInput;
      levels: MeasureLevel[];
    };

export type DocWorkerResponse =
  | { type: "progress"; id: number; fraction: number; message: string }
  | {
      type: "result";
      id: number;
      result: ValidatedResult;
      retire?: boolean;
      transforms?: { rust: number; canvas: number };
    }
  | { type: "error"; id: number; error: JobError }
  | {
      type: "level";
      id: number;
      index: number;
      bytes: number;
      images: number;
      recoded: number;
    }
  | { type: "estimated"; id: number; retire?: boolean };
