"use client";

import { formatBytes } from "@/core/limits";
import { CrossIcon, FileIcon, PlusIcon } from "./icons";

export interface QueueItem {
  readonly id: string;
  readonly file: File;
  /** Filled in once detection finishes. */
  readonly info?: { readonly ok: boolean; readonly label: string };
}

/**
 * The selected files. One is active in the workspace at a time; choose another to work on it.
 */
export function FileQueue({
  items,
  activeId,
  disabled,
  onSelect,
  onRemove,
  onAdd,
}: {
  items: readonly QueueItem[];
  activeId: string | null;
  disabled: boolean;
  onSelect(id: string): void;
  onRemove(id: string): void;
  onAdd(): void;
}) {
  return (
    <div
      className="rounded-2xl border border-line bg-surface p-3"
      data-testid="file-queue"
    >
      <div className="mb-2 flex items-center justify-between gap-3 px-1">
        <p className="text-sm font-semibold text-ink">
          Your files{" "}
          <span className="font-normal text-muted">· {items.length}</span>
        </p>
        <button
          type="button"
          onClick={onAdd}
          disabled={disabled}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-ember-text hover:bg-ember-soft disabled:opacity-50"
        >
          <PlusIcon size={16} /> Add files
        </button>
      </div>
      <ul
        className="flex snap-x gap-2 overflow-x-auto pb-1"
        aria-label="Selected files"
      >
        {items.map((it) => {
          const active = it.id === activeId;
          return (
            <li key={it.id} className="relative w-52 shrink-0 snap-start">
              <button
                type="button"
                aria-pressed={active}
                disabled={disabled}
                onClick={() => onSelect(it.id)}
                className={[
                  "flex w-full items-center gap-2.5 rounded-xl border py-2 pr-8 pl-2.5 text-left transition-colors disabled:cursor-not-allowed",
                  active
                    ? "border-ember bg-ember-soft"
                    : "border-line hover:border-line-strong",
                ].join(" ")}
              >
                <FileIcon
                  size={20}
                  className={`shrink-0 ${it.info && !it.info.ok ? "text-bad" : "text-muted"}`}
                />
                <span className="min-w-0">
                  <span
                    className="block truncate text-sm font-medium text-ink"
                    title={it.file.name}
                  >
                    {it.file.name}
                  </span>
                  <span
                    className={`block text-xs ${it.info && !it.info.ok ? "text-bad" : "text-muted"}`}
                  >
                    {it.info ? it.info.label : "Checking…"} ·{" "}
                    {formatBytes(it.file.size)}
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => onRemove(it.id)}
                disabled={disabled}
                aria-label={`Remove ${it.file.name}`}
                className="absolute top-1/2 right-1.5 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-paper hover:text-ink disabled:opacity-50"
              >
                <CrossIcon size={14} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
