"use client";

import { useState, useSyncExternalStore } from "react";
import { ALL_TOOLS, categoryLabel, searchTools } from "../catalog";
import { CategoryFilter, type CategoryValue } from "./CategoryFilter";
import { SearchIcon } from "./icons";
import { ToolCard } from "./ToolCard";

/** Navigation shortcuts land on /#merge, /#compress… and prefill the search. */
const HASH_QUERY: Record<string, string> = {
  "#merge": "merge",
  "#compress": "compress",
  "#convert": "convert",
  "#edit": "edit",
};

const featured = [
  "merge-pdf",
  "compress-pdf",
  "edit-pdf",
  "jpg-to-pdf",
  "pdf-to-word",
  "compress-image",
  "merge-powerpoint",
  "create-zip",
];
function priority(slug: string) {
  const rank = featured.indexOf(slug);
  return rank < 0 ? featured.length : rank;
}
const subscribeHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

/** The tool directory: category filter, search, and a responsive grid of tool cards. */
export function ToolGrid() {
  const hash = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash,
    () => "",
  );
  const [category, setCategory] = useState<CategoryValue>("all");
  // A query the user typed wins until the hash changes again.
  const [typed, setTyped] = useState<{ hash: string; value: string } | null>(
    null,
  );
  const query =
    typed && typed.hash === hash ? typed.value : (HASH_QUERY[hash] ?? "");

  const inCategory =
    category === "all"
      ? ALL_TOOLS
      : ALL_TOOLS.filter((t) => t.category === category);
  const shown = searchTools(query, inCategory);
  const available = shown
    .filter((t) => t.status === "available")
    .sort((a, b) => priority(a.slug) - priority(b.slug));
  const planned = shown.filter((t) => t.status === "planned");

  const grid = "library-grid";
  return (
    <div>
      {/* Anchors for the navigation shortcuts. */}
      {Object.keys(HASH_QUERY).map((h) => (
        <span
          key={h}
          id={h.slice(1)}
          className="block scroll-mt-24"
          aria-hidden
        />
      ))}

      <div className="library-toolbar">
        <h2 id="tools-title">All tools</h2>
        <CategoryFilter value={category} onChange={setCategory} />
        <div className="library-search">
          <label htmlFor="tool-search" className="sr-only">
            Search tools
          </label>
          <div className="relative">
            <SearchIcon
              size={18}
              className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
            />
            <input
              id="tool-search"
              type="search"
              value={query}
              onChange={(e) => setTyped({ hash, value: e.currentTarget.value })}
              placeholder="Search tools"
              data-testid="tool-search"
              className="w-full rounded-lg border border-line bg-surface py-2 pr-3 pl-10 text-sm text-ink placeholder:text-muted focus:border-ember focus:outline-none"
            />
          </div>
        </div>
      </div>

      <div className="mt-4 space-y-6">
        <span className="sr-only" role="status">
          {available.length} available tools
        </span>
        {available.length > 0 && (
          <div>
            <h3 className="sr-only">
              Available now{" "}
              <span className="font-normal text-muted">
                · runs on your device
              </span>
            </h3>
            <ul className={grid} data-testid="tools-available">
              {available.map((t) => (
                <li key={t.slug}>
                  <ToolCard tool={t} />
                </li>
              ))}
            </ul>
          </div>
        )}
        {planned.length > 0 && (
          <div>
            <h3 className="mb-3 text-sm font-semibold text-ink">
              Coming soon{" "}
              <span className="font-normal text-muted">
                · not available yet
              </span>
            </h3>
            <ul className={grid}>
              {planned.map((t) => (
                <li key={t.slug}>
                  <ToolCard tool={t} />
                </li>
              ))}
            </ul>
          </div>
        )}
        {available.length === 0 && planned.length > 0 && category !== "all" && (
          <p className="text-sm text-muted">
            No {categoryLabel(category)} tools are available yet. The ones above
            are planned.
          </p>
        )}
        {shown.length === 0 && (
          <p className="rounded-xl border border-dashed border-line-strong p-8 text-center text-muted">
            No tools match “{query}”.{" "}
            <button
              type="button"
              className="font-medium text-ember-text underline underline-offset-4"
              onClick={() => setTyped({ hash, value: "" })}
            >
              Clear the search
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
