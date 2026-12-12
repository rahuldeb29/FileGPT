"use client";

import type { JobStage } from "@/core/contracts/job";
import { CheckIcon } from "./icons";

const STEPS: readonly { stages: readonly JobStage[]; label: string }[] = [
  { stages: ["decoding"], label: "Read" },
  { stages: ["resizing"], label: "Resize" },
  { stages: ["encoding", "optimising"], label: "Encode" },
  { stages: ["validating"], label: "Check" },
];

const STAGE_LABEL: Record<JobStage, string> = {
  decoding: "Reading the image",
  resizing: "Resampling pixels",
  encoding: "Encoding",
  optimising: "Optimising losslessly",
  validating: "Checking the result",
};

/** Real progress from the worker: stage stepper, progress bar and cancel. */
export function ProcessingProgress({
  stage,
  fraction,
  message,
  onCancel,
}: {
  stage: JobStage;
  fraction: number;
  message?: string | undefined;
  onCancel(): void;
}) {
  const pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
  const current = STEPS.findIndex((s) => s.stages.includes(stage));
  return (
    <div className="flex flex-col gap-4" data-testid="progress">
      <ol className="grid grid-cols-4 gap-1.5 text-xs font-medium" aria-hidden>
        {STEPS.map((s, i) => (
          <li key={s.label} className="flex flex-col gap-1.5">
            <span
              className={`h-1 rounded-full ${i < current ? "bg-ok" : i === current ? "bg-ember" : "bg-paper-deep"}`}
            />
            <span
              className={`flex items-center gap-1 ${i < current ? "text-ok" : i === current ? "text-ink" : "text-muted"}`}
            >
              {i < current && <CheckIcon size={12} />}
              {s.label}
            </span>
          </li>
        ))}
      </ol>
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <p
            className="min-w-0 truncate text-sm font-medium text-ink"
            aria-live="polite"
          >
            {STAGE_LABEL[stage]}…
            {message ? (
              <span className="font-normal text-muted"> {message}</span>
            ) : null}
          </p>
          <span className="font-mono text-sm text-muted tabular-nums">
            {pct}%
          </span>
        </div>
        <div
          role="progressbar"
          aria-label={STAGE_LABEL[stage]}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="mt-2 h-2 overflow-hidden rounded-full bg-paper-deep"
        >
          <div
            className="h-full rounded-full bg-ember transition-[width] duration-300"
            style={{ width: `${Math.max(3, pct)}%` }}
          />
        </div>
      </div>
      <button
        type="button"
        onClick={onCancel}
        data-testid="cancel"
        className="h-11 rounded-xl border border-line-strong text-sm font-semibold text-ink-soft transition-colors hover:border-bad hover:text-bad"
      >
        Cancel
      </button>
    </div>
  );
}
