"use client";

import type { JobStage } from "@/core/contracts/job";
import { CheckIcon } from "./icons";
import { ProcessingStatus } from "./ProcessingStatus";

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
  message,
  onCancel,
}: {
  stage: JobStage;
  message?: string | undefined;
  onCancel(): void;
}) {
  const current = STEPS.findIndex((s) => s.stages.includes(stage));
  return (
    <div className="flex flex-col gap-4">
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
      <ProcessingStatus
        label={STAGE_LABEL[stage] + "…" + (message ? " " + message : "")}
        onCancel={onCancel}
      />
    </div>
  );
}
