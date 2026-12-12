"use client";

import type { DetectedFile } from "@/core/contracts/file";
import { formatBytes } from "@/core/limits";
import { AlertIcon } from "./icons";

/** The active file: a large preview with its detected format, dimensions and size. */
export function FilePreview({
  detected,
  previewUrl,
  actions,
}: {
  detected: DetectedFile;
  previewUrl: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="checker flex h-56 items-center justify-center overflow-hidden rounded-xl border border-line sm:h-80 lg:h-[26rem]">
        {/* eslint-disable-next-line @next/next/no-img-element -- local blob: URL, nothing to optimise */}
        <img
          src={previewUrl}
          alt={`Preview of ${detected.name}`}
          draggable={false}
          className="max-h-full max-w-full object-contain"
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="w-full min-w-0 sm:w-auto sm:flex-1">
          <p
            className="truncate font-semibold text-ink"
            title={detected.name}
            data-testid="file-name"
          >
            {detected.name}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted">
            <span
              data-testid="file-format"
              className="font-semibold text-cat-images dark:text-ink"
            >
              {detected.label}
            </span>
            <span aria-hidden>·</span>
            <span data-testid="file-dims" className="tabular-nums">
              {detected.width}×{detected.height}
            </span>
            <span aria-hidden>·</span>
            <span className="tabular-nums">{formatBytes(detected.size)}</span>
          </p>
        </div>
        {actions}
      </div>
      {detected.warnings.map((w) => (
        <p
          key={w.code}
          data-testid="warning"
          className="flex gap-2 rounded-lg bg-warn-soft px-3 py-2.5 text-sm leading-relaxed text-warn"
        >
          <AlertIcon size={17} className="mt-px shrink-0" />
          {w.message}
        </p>
      ))}
    </div>
  );
}
