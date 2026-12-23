"use client";

import { useDeferredValue, useState, useSyncExternalStore } from "react";
import { useToolHistory } from "@/lib/toolHistory";
import { ALL_TOOLS, CATEGORIES, searchTools } from "../catalog";
import { CategoryFilter, type CategoryValue } from "./CategoryFilter";
import { SearchIcon } from "./icons";
import { PinButton } from "./PinButton";
import { ToolCard } from "./ToolCard";

/** Navigation shortcuts land on /#merge, /#compress… and prefill the search. */
const HASH_QUERY: Record<string, string> = {
  "#merge": "merge",
  "#compress": "compress",
  "#convert": "convert",
  "#edit": "edit",
};

/** The most used tools come first in their group. */
const FIRST = [
  "merge-pdf",
  "compress-pdf",
  "edit-pdf",
  "pdf-to-word",
  "organize-pdf",
  "split-pdf",
  "pdf-to-jpg",
  "insert-images-in-pdf",
  "compress-image",
  "jpg-to-pdf",
  "remove-background",
  "resize-image",
  "word-to-pdf",
  "merge-powerpoint",
  "excel-to-pdf",
];
function rank(slug: string) {
  const index = FIRST.indexOf(slug);
  return index < 0 ? FIRST.length : index;
}
const subscribeHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

/** The tool directory: every tool in its file type's group, narrowed by a tab or a search. */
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
  const { pinned, recent } = useToolHistory();
  const own = [...pinned, ...recent.filter((s) => !pinned.includes(s))]
    .map((slug) =>
      ALL_TOOLS.find((t) => t.slug === slug && t.status !== "planned"),
    )
    .filter((t) => t !== undefined);
  // Typing stays responsive while the long list catches up.
  const shown = searchTools(useDeferredValue(query), ALL_TOOLS);
  const groups = CATEGORIES.filter(
    (c) => category === "all" || c.id === category,
  )
    .map((c) => ({
      ...c,
      tools: shown
        .filter((t) => t.category === c.id)
        .sort((a, b) => rank(a.slug) - rank(b.slug)),
    }))
    .filter((g) => g.tools.length > 0);
  const count = groups.reduce((sum, g) => sum + g.tools.length, 0);

  return (
    <>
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
        <div className="search-field">
          <label htmlFor="tool-search" className="sr-only">
            Search tools
          </label>
          <SearchIcon size={16} />
          <input
            id="tool-search"
            type="search"
            value={query}
            onChange={(e) => setTyped({ hash, value: e.currentTarget.value })}
            placeholder="Search tools"
            data-testid="tool-search"
          />
        </div>
      </div>
      <span className="sr-only" role="status">
        {count} tools shown
      </span>

      {category === "all" && !query && own.length > 0 && (
        <section
          className="library-group"
          aria-labelledby="tools-own"
          data-testid="tools-own"
        >
          <h3 id="tools-own">Favourite and recent</h3>
          <ul>
            {own.map((t) => (
              <li key={t.slug}>
                <ToolCard tool={t} />
                <PinButton tool={t} pinned={pinned.includes(t.slug)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <div data-testid="tools-available">
        {groups.map((g) => (
          <section
            key={g.id}
            className="library-group"
            aria-labelledby={"tools-" + g.id}
            style={
              {
                "--stock": `var(--color-cat-${g.id})`,
              } as React.CSSProperties
            }
          >
            <h3 id={"tools-" + g.id}>
              {g.label} <span>{g.tools.length}</span>
            </h3>
            <ul>
              {g.tools.map((t) => (
                <li key={t.slug}>
                  <ToolCard tool={t} />
                  {t.status !== "planned" && (
                    <PinButton tool={t} pinned={pinned.includes(t.slug)} />
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {!count && (
        <p className="py-12 text-center text-muted">
          No tools match “{query}”.{" "}
          <button
            type="button"
            className="font-medium text-ember-text hover:underline"
            onClick={() => {
              setTyped({ hash, value: "" });
              setCategory("all");
            }}
          >
            Show all tools
          </button>
        </p>
      )}
    </>
  );
}
