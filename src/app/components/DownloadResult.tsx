"use client";

import type { JobResult } from "@/core/contracts/job";
import type { OperationId } from "@/core/contracts/operation";
import { FORMATS } from "@/core/detect/signatures";
import { formatBytes } from "@/core/limits";
import { registry } from "@/core/registry/registry";
import { toolForOperation } from "../catalog";
import { FormatTag } from "./FormatTag";
import { AlertIcon, CheckIcon, CrossIcon, DownloadIcon } from "./icons";
import { ToolIcon } from "./ToolIcon";

/**
 * Success state. Every number here comes from the actual output bytes, which passed
 * validation before this panel could render.
 */
export function DownloadResult({
  result,
  url,
  downloadName,
  operation,
  onAdjust,
  onContinue,
  onNew,
}: {
  result: JobResult;
  url: string;
  downloadName: string;
  operation: OperationId;
  onAdjust(): void;
  onContinue(next?: OperationId): void;
  onNew(): void;
}) {
  const { stats } = result;
  const ratio = stats.outputBytes / stats.inputBytes;
  const pct = Math.round(Math.abs(ratio - 1) * 1000) / 10;
  const smaller = ratio < 1;
  const noSavings = operation === "compress-target" && !smaller;
  const passed = result.validation.checks.filter((c) => c.passed).length;
  const related = registry
    .list()
    .filter((o) => o.id !== operation && o.accepts.includes(result.format))
    .slice(0, 3);

  return (
    <div
      className="flex flex-col gap-5"
      data-testid="result"
      aria-live="polite"
    >
      <div>
        <p
          className={
            "inline-flex items-center gap-2 text-sm font-semibold " +
            (noSavings ? "text-warn" : "text-ok")
          }
        >
          {noSavings ? (
            <AlertIcon size={18} />
          ) : (
            <span className="flex size-6 items-center justify-center rounded-full bg-ok-soft">
              <CheckIcon size={15} />
            </span>
          )}
          {noSavings
            ? "No size reduction. Review the result or adjust settings."
            : "Done. Your file is ready."}
        </p>
        <p className="mt-1 truncate text-sm text-muted" title={downloadName}>
          {downloadName}
        </p>
      </div>

      <div className="rounded-xl border border-line bg-paper p-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs text-muted">Original</p>
            <p className="font-semibold text-ink-soft tabular-nums">
              {formatBytes(stats.inputBytes)}
            </p>
          </div>
          <span aria-hidden className="pb-0.5 text-muted">
            →
          </span>
          <div className="text-right">
            <p className="text-xs text-muted">Result</p>
            <p
              className="font-semibold text-ink tabular-nums"
              data-testid="output-size"
            >
              {formatBytes(stats.outputBytes)}
            </p>
          </div>
        </div>
        <p
          className={`mt-3 text-3xl font-bold tracking-tight tabular-nums ${smaller ? "text-ok" : "text-warn"}`}
        >
          {smaller ? "−" : "+"}
          {pct}%
          <span className="ml-2 text-sm font-medium text-muted">
            {smaller ? "smaller" : ratio === 1 ? "unchanged" : "larger"}
          </span>
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div className="min-w-0">
          <dt className="text-xs text-muted">Dimensions</dt>
          <dd className="mt-0.5 text-ink tabular-nums">
            <span data-testid="output-dims">
              {result.width}×{result.height}
            </span>
            {stats.downscaled && (
              <span className="ml-1.5 rounded bg-warn-soft px-1.5 py-0.5 text-xs text-warn">
                reduced
              </span>
            )}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted">Format</dt>
          <dd className="mt-0.5 inline-flex items-center gap-1.5 text-ink">
            <FormatTag format={result.format} />
            {FORMATS[result.format].label}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted">
            {stats.attempts ? `Quality (${stats.attempts} tries)` : "Quality"}
          </dt>
          <dd className="mt-0.5 text-ink tabular-nums">
            {stats.quality ?? (result.format === "png" ? "Lossless" : "—")}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted">Time</dt>
          <dd className="mt-0.5 text-ink tabular-nums">
            {stats.durationMs < 1000
              ? `${stats.durationMs} ms`
              : `${(stats.durationMs / 1000).toFixed(1)} s`}
          </dd>
        </div>
      </dl>

      <div>
        <p className="mb-1.5 text-xs text-muted">
          {passed} of {result.validation.checks.length} checks passed
        </p>
        <ul
          className="flex flex-wrap gap-1.5"
          data-testid="validation"
          aria-label="Validation checks"
        >
          {result.validation.checks.map((c) => (
            <li
              key={c.name}
              title={c.detail}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${c.passed ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad"}`}
            >
              {c.passed ? <CheckIcon size={12} /> : <CrossIcon size={12} />}
              {c.name}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-col gap-2">
        <a
          href={url}
          download={downloadName}
          data-testid="download"
          className="inline-flex h-14 items-center justify-center gap-2 rounded-xl bg-ember px-6 text-lg font-semibold text-white shadow-card transition-colors hover:bg-ember-hover"
        >
          <DownloadIcon size={20} className="shrink-0" />
          Download file
        </a>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onNew}
            data-testid="process-another"
            className="h-11 rounded-xl border border-line-strong text-sm font-semibold text-ink transition-colors hover:border-ink/40"
          >
            Process another file
          </button>
          <button
            type="button"
            onClick={onAdjust}
            data-testid="adjust"
            className="h-11 rounded-xl border border-line-strong text-sm font-semibold text-ink transition-colors hover:border-ink/40"
          >
            Adjust settings
          </button>
        </div>
      </div>

      <div className="border-t border-line pt-4">
        <p className="text-sm font-semibold text-ink">
          Keep working on this result
        </p>
        <p className="mt-0.5 text-xs text-muted">
          The output becomes the input of the next tool.
        </p>
        <div className="mt-2.5 flex flex-col gap-1.5">
          {related.map((o) => {
            const t = toolForOperation(o.id);
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => onContinue(o.id)}
                className="flex items-center gap-2.5 rounded-xl border border-line px-2.5 py-2 text-left text-sm font-medium text-ink-soft transition-colors hover:border-line-strong hover:text-ink"
              >
                <ToolIcon tool={t} size="sm" />
                {t.name}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => onContinue()}
            data-testid="continue"
            className="rounded-xl px-2.5 py-2 text-left text-sm font-medium text-ember-text hover:bg-ember-soft"
          >
            Use the result with another tool →
          </button>
        </div>
      </div>
    </div>
  );
}
