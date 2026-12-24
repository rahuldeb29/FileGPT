"use client";

import type { JobError } from "@/core/contracts/job";
import { docOp } from "@/core/docs/ops";
import type { OrgState } from "@/core/organizer/types";
import type { ValidatedResult } from "@/engines/types";
import { AlertIcon } from "../icons";
import { DocProgress, ResultPanel } from "../DocWorkbench";
import { useOrg } from "./context";

export type ExportPhase =
  | { s: "idle" }
  | { s: "running"; fraction: number; message: string }
  | { s: "done"; result: ValidatedResult; urls: string[] }
  | { s: "failed"; error: JobError };

export function ExportSettings({
  state,
  selected,
  name,
  onName,
  warnings,
  busy,
  onExport,
  onExportSelected,
  compact,
}: {
  state: OrgState;
  selected: number;
  name: string;
  onName(v: string): void;
  warnings: readonly string[];
  busy: boolean;
  onExport(): void;
  onExportSelected(): void;
  compact?: boolean;
}) {
  const { adapter } = useOrg();
  const noun = adapter.noun;
  const used = new Set(
    state.order.map((id) => state.items[id]!.sourceId).filter(Boolean),
  ).size;
  return (
    <div className="flex flex-col gap-4">
      <dl
        className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1.5 border-b border-line pb-3 text-[13px]"
        data-testid="org-summary"
      >
        <dt className="text-muted">Files used</dt>
        <dd className="text-right font-medium text-ink tabular-nums">
          {used} of {state.sources.length}
        </dd>
        <dt className="text-muted">
          {noun.many[0]!.toUpperCase() + noun.many.slice(1)}
        </dt>
        <dd
          className="text-right font-semibold text-ink tabular-nums"
          data-testid="org-total"
        >
          {state.order.length}
        </dd>
        <dt className="text-muted">Selected</dt>
        <dd className="text-right font-medium text-ink tabular-nums">
          {selected}
        </dd>
        <dt className="text-muted">Format</dt>
        <dd className="text-right font-medium text-ink">
          {adapter.kind === "pdf" ? "PDF" : "PowerPoint (editable)"}
        </dd>
      </dl>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-ink">File name</span>
        <span className="flex items-center rounded-lg border border-line-strong bg-surface focus-within:border-ember">
          <input
            value={name}
            onChange={(e) => onName(e.target.value)}
            maxLength={120}
            data-testid="org-name"
            className="h-10 min-w-0 flex-1 bg-transparent px-3 text-sm text-ink focus:outline-none"
          />
          <span className="pr-3 text-sm text-muted">.{adapter.kind}</span>
        </span>
      </label>
      {warnings.length > 0 && (
        <ul
          className="flex flex-col gap-2 text-[13px] leading-relaxed text-muted"
          data-testid="org-warnings"
        >
          {warnings.map((w) => (
            <li key={w} className="flex gap-2">
              <AlertIcon size={15} className="mt-0.5 shrink-0 text-warn" />
              <span className="min-w-0 wrap-anywhere">{w}</span>
            </li>
          ))}
        </ul>
      )}
      {!compact && (
        <button
          type="button"
          onClick={onExport}
          disabled={busy || state.order.length === 0}
          data-testid="org-export"
          className="h-11 rounded-lg bg-ember text-sm font-semibold text-on-ember shadow-card transition-colors hover:bg-ember-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {used > 1 ? "Merge & export" : "Export"}{" "}
          {adapter.kind === "pdf" ? "PDF" : "PowerPoint"}
        </button>
      )}
      <button
        type="button"
        onClick={onExportSelected}
        disabled={busy || selected === 0}
        data-testid="org-export-selected"
        className="h-10 rounded-lg border border-line-strong text-sm font-medium text-ink-soft hover:border-ink/40 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 disabled:hidden"
      >
        Export selected only{selected ? ` (${selected})` : ""}
      </button>
      <p className="text-center text-xs text-muted">
        Saved locally. Originals stay unchanged.
      </p>
    </div>
  );
}

export function ExportStatus({
  phase,
  onCancel,
  onBack,
  onRetry,
  onUseResults,
  onNew,
}: {
  phase: Exclude<ExportPhase, { s: "idle" }>;
  onCancel(): void;
  onBack(): void;
  onRetry(): void;
  onUseResults(): void;
  onNew(): void;
}) {
  const { adapter } = useOrg();
  if (phase.s === "running")
    return (
      <DocProgress
        fraction={phase.fraction}
        message={phase.message}
        onCancel={onCancel}
      />
    );
  if (phase.s === "failed")
    return (
      <div className="flex flex-col gap-3">
        <div
          role="alert"
          data-testid="job-error"
          data-code={phase.error.code}
          className="flex gap-2.5 rounded-lg bg-bad-soft p-3 text-sm leading-relaxed text-bad"
        >
          <AlertIcon size={18} className="mt-0.5 shrink-0" />
          <p>{phase.error.message}</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onRetry}
            className="h-10 flex-1 rounded-lg bg-ember text-sm font-semibold text-on-ember hover:bg-ember-hover"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={onBack}
            className="h-10 flex-1 rounded-lg border border-line-strong text-sm font-medium text-ink-soft hover:text-ink"
          >
            Back to organizer
          </button>
        </div>
      </div>
    );
  return (
    <ResultPanel
      op={docOp(adapter.exportOp)!}
      result={phase.result}
      urls={phase.urls}
      onAdjust={onBack}
      adjustLabel="Back to organizer"
      onUseResults={onUseResults}
      onNew={onNew}
    />
  );
}
