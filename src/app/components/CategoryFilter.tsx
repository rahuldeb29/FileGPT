"use client";

import { CATEGORIES, type FileCategory } from "../catalog";

export type CategoryValue = "all" | FileCategory;

/** iLovePDF-style category pills. Each is a toggle button; the active one is pressed. */
export function CategoryFilter({
  value,
  onChange,
}: {
  value: CategoryValue;
  onChange(v: CategoryValue): void;
}) {
  const options: { id: CategoryValue; label: string }[] = [
    { id: "all", label: "All" },
    ...CATEGORIES,
  ];
  return (
    <div
      role="group"
      aria-label="Filter tools by file type"
      className="category-strip"
    >
      <div className="flex w-max items-center gap-1">
        {options.map((o) => {
          const selected = o.id === value;
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={selected}
              data-testid={`category-${o.id}`}
              onClick={() => onChange(o.id)}
              className="category-tab"
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
