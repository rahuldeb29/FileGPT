"use client";

import { CATEGORIES, type FileCategory } from "../catalog";

export type CategoryValue = "all" | FileCategory;

/** File-type tabs above the directory. Each is a toggle button; the active one is pressed. */
export function CategoryFilter({
  value,
  onChange,
}: {
  value: CategoryValue;
  onChange(v: CategoryValue): void;
}) {
  return (
    <div
      role="group"
      aria-label="Filter tools by file type"
      className="category-strip"
    >
      {[{ id: "all" as const, label: "All" }, ...CATEGORIES].map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={o.id === value}
          data-testid={`category-${o.id}`}
          onClick={() => onChange(o.id)}
          className="category-tab"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
