"use client";

import { CATEGORIES, type FileCategory } from "../catalog";

export type CategoryValue = "all" | FileCategory;

/** iLovePDF-style category pills. Each is a toggle button; the active one is pressed. */
export function CategoryFilter({
  value,
  onChange,
  counts,
}: {
  value: CategoryValue;
  onChange(v: CategoryValue): void;
  counts: Record<CategoryValue, number>;
}) {
  const options: { id: CategoryValue; label: string }[] = [
    { id: "all", label: "All" },
    ...CATEGORIES,
  ];
  return (
    <div
      role="group"
      aria-label="Filter tools by file type"
      className="-mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0"
    >
      <div className="flex w-max gap-2 sm:w-auto sm:flex-wrap sm:justify-center">
        {options.map((o) => {
          const selected = o.id === value;
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={selected}
              data-testid={`category-${o.id}`}
              onClick={() => onChange(o.id)}
              className={[
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-4 py-2 text-[15px] font-medium transition-colors",
                selected
                  ? "border-ink bg-ink text-paper"
                  : "border-line-strong bg-surface text-ink-soft hover:border-ink/40 hover:text-ink",
              ].join(" ")}
            >
              {o.label}
              <span
                className={`text-xs tabular-nums ${selected ? "text-paper/70" : "text-muted"}`}
              >
                {counts[o.id]}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
