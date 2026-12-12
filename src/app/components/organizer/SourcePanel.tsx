"use client";

import { useState } from "react";
import { remainingCount } from "@/core/organizer/commands";
import { sourceColor, type OrgState } from "@/core/organizer/types";
import { formatBytes } from "@/core/limits";
import { useOrg } from "./context";
import { FilterIcon, SelectIcon, TrashIcon } from "./icons";
import { PlusIcon } from "../icons";

export function SourcePanel({
  state,
  filter,
  loading,
  onFilter,
  onSelectSource,
  onRemoveSource,
  onAdd,
}: {
  state: OrgState;
  filter: string | null;
  loading: readonly string[];
  onFilter(id: string | null): void;
  onSelectSource(id: string): void;
  onRemoveSource(id: string): void;
  onAdd(): void;
}) {
  const { adapter } = useOrg();
  const [open, setOpen] = useState<string | null>(null);
  const noun = adapter.noun;
  return (
    <section
      aria-label="Source files"
      className="flex flex-col gap-2"
      data-testid="org-sources"
    >
      <div className="flex items-center justify-between px-1">
        <h3 className="text-sm font-semibold text-ink">
          Files{" "}
          <span className="font-normal text-muted">
            · {state.sources.length}
          </span>
        </h3>
        {filter && (
          <button
            type="button"
            onClick={() => onFilter(null)}
            className="text-xs font-medium text-ember-text hover:underline"
          >
            Show all
          </button>
        )}
      </div>
      <ul className="flex flex-col gap-1.5">
        {state.sources.map((s) => {
          const c = sourceColor(s.color);
          const left = remainingCount(state, s.id);
          const expanded = open === s.id;
          const active = filter === s.id;
          return (
            <li
              key={s.id}
              data-testid="org-source"
              className={`rounded-xl border bg-surface ${active ? "border-ember" : "border-line"}`}
              style={{ borderLeft: `4px solid ${c.solid}` }}
            >
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : s.id)}
                aria-expanded={expanded}
                className="flex w-full min-w-0 items-start gap-2 px-2.5 pt-2 pb-1.5 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span
                    className="block truncate text-sm font-medium text-ink"
                    title={s.name}
                  >
                    {s.name}
                  </span>
                  <span
                    className="block text-xs text-muted"
                    data-testid="org-source-count"
                  >
                    {s.kind.toUpperCase()} · {formatBytes(s.size)} · {left} of{" "}
                    {s.itemCount} {s.itemCount === 1 ? noun.one : noun.many}
                  </span>
                </span>
              </button>
              {expanded && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 px-2.5 pb-1.5 text-xs">
                  <dt className="text-muted">Colour</dt>
                  <dd className="text-ink-soft">{c.name}</dd>
                  {Object.entries(s.meta).map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-muted">{k}</dt>
                      <dd className="truncate text-ink-soft" title={v}>
                        {v}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              <div className="flex gap-0.5 px-1.5 pb-1.5">
                <button
                  type="button"
                  onClick={() => onSelectSource(s.id)}
                  disabled={left === 0}
                  className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-ink-soft hover:bg-paper hover:text-ink disabled:opacity-40"
                  aria-label={`Select all ${noun.many} from ${s.name}`}
                >
                  <SelectIcon size={14} /> Select
                </button>
                <button
                  type="button"
                  onClick={() => onFilter(active ? null : s.id)}
                  disabled={left === 0}
                  aria-pressed={active}
                  className={`inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs hover:bg-paper disabled:opacity-40 ${active ? "text-ember-text" : "text-ink-soft hover:text-ink"}`}
                  aria-label={`Show only ${s.name}`}
                  data-testid="org-source-filter"
                >
                  <FilterIcon size={14} /> {active ? "Filtered" : "Filter"}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveSource(s.id)}
                  className="ml-auto inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-ink-soft hover:bg-bad-soft hover:text-bad"
                  aria-label={`Remove ${s.name} and its ${noun.many}`}
                  data-testid="org-source-remove"
                >
                  <TrashIcon size={14} />
                </button>
              </div>
            </li>
          );
        })}
        {loading.map((name) => (
          <li
            key={name}
            className="flex items-center gap-2 rounded-xl border border-dashed border-line px-3 py-2.5 text-xs text-muted"
          >
            <span
              className="size-3 animate-spin rounded-full border-2 border-line-strong border-t-ember motion-reduce:animate-none"
              aria-hidden
            />
            Reading {name}…
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onAdd}
        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong text-sm font-medium text-ink-soft hover:border-ember hover:text-ember"
      >
        <PlusIcon size={16} /> Add{" "}
        {adapter.kind === "pdf" ? "PDFs" : "presentations"}
      </button>
    </section>
  );
}
