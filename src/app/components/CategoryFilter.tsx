"use client";

import { ALL_TOOLS, CATEGORIES, type FileCategory } from "../catalog";

export type CategoryValue = "all" | FileCategory;

/**
 * One paper swatch per file type above the directory. Each is a toggle button; the active one is
 * pressed and stands taller. The count is decorative, so the button keeps its plain name.
 */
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
          style={
            o.id === "all"
              ? undefined
              : ({
                  "--stock": `var(--color-cat-${o.id})`,
                } as React.CSSProperties)
          }
        >
          <span aria-hidden>
            {o.id === "all"
              ? ALL_TOOLS.length
              : ALL_TOOLS.filter((t) => t.category === o.id).length}
          </span>
          {o.label}
        </button>
      ))}
    </div>
  );
}
