"use client";

import type { ImageFormat } from "@/core/contracts/file";
import type { OperationId } from "@/core/contracts/operation";
import { registry } from "@/core/registry/registry";
import { DOC_OPS } from "@/core/docs/ops";
import { PLANNED_TOOLS, toolForDocOp, toolForOperation } from "../catalog";
import { ToolIcon } from "./ToolIcon";

/**
 * Contextual actions for the detected file: only operations that are implemented and accept
 * this format. Planned tools for the same file type are named, but not offered.
 */
export function OperationSelector({
  format,
  active,
  disabled,
  onPick,
  onDocOp,
}: {
  format: ImageFormat;
  active: OperationId;
  disabled: boolean;
  onPick(id: OperationId): void;
  /** Open the selected images in a document operation (JPG to PDF, Remove Metadata…). */
  onDocOp?(id: string): void;
}) {
  const more = DOC_OPS.filter(
    (o) => o.accepts.includes(format) && o.id !== "zip-create",
  );
  const ops = registry.list().filter((o) => o.accepts.includes(format));
  const soon = PLANNED_TOOLS.filter((t) => t.category === "images");
  return (
    <div>
      <p className="mb-2 text-sm font-semibold text-ink" id="ops-label">
        What do you want to do?
      </p>
      <div
        role="group"
        aria-labelledby="ops-label"
        className="grid gap-1.5 sm:grid-cols-2"
      >
        {ops.map((o, i) => {
          const tool = toolForOperation(o.id);
          const selected = o.id === active;
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={selected}
              disabled={disabled}
              data-testid={`tool-${o.id}`}
              onClick={() => onPick(o.id)}
              className={[
                "flex min-w-0 items-center gap-2 rounded-xl border px-2 py-2 text-left text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                ops.length % 2 === 1 && i === ops.length - 1
                  ? "sm:col-span-2"
                  : "",
                selected
                  ? "border-ember bg-ember-soft text-ink"
                  : "border-line text-ink-soft hover:border-line-strong hover:text-ink",
              ].join(" ")}
            >
              <ToolIcon tool={tool} size="sm" />
              <span className="min-w-0 truncate">{tool.name}</span>
            </button>
          );
        })}
      </div>
      {onDocOp && more.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <span>More for these images:</span>
          {more.map((o) => (
            <button
              key={o.id}
              type="button"
              disabled={disabled}
              data-testid={`tool-${o.id}`}
              onClick={() => onDocOp(o.id)}
              className="rounded-full border border-line px-2.5 py-1 font-medium text-ink-soft hover:border-line-strong hover:text-ink disabled:opacity-50"
            >
              {toolForDocOp(o.id).name}
            </button>
          ))}
        </div>
      )}
      {soon.length > 0 && (
        <p className="mt-2.5 text-xs leading-relaxed text-muted">
          Coming soon for images: {soon.map((t) => t.name).join(", ")}.
        </p>
      )}
    </div>
  );
}
