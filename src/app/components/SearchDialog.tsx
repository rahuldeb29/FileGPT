"use client";

import { useEffect, useRef, useState } from "react";
import {
  AVAILABLE_TOOLS,
  POPULAR_TOOLS,
  categoryLabel,
  searchTools,
} from "../catalog";
import { SearchIcon } from "./icons";
import { MenuTool } from "./MegaMenu";

/**
 * Global tool search (Ctrl/⌘ K). A native modal <dialog>, so focus trapping, Escape and the
 * backdrop come from the browser.
 */
export function SearchDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [active, highlight] = useState(0);
  const results = query.trim()
    ? searchTools(query, AVAILABLE_TOOLS)
    : POPULAR_TOOLS;
  const move = (index: number) => {
    if (!results.length) return;
    const next = (index + results.length) % results.length;
    highlight(next);
    document
      .getElementById("match-" + next)
      ?.scrollIntoView({ block: "nearest" });
  };

  const open = () => {
    setQuery("");
    highlight(0);
    ref.current?.showModal();
  };
  const close = () => ref.current?.close();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (ref.current?.open) close();
        else open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={open}
        data-testid="search-open"
        title="Search tools (Ctrl K)"
        aria-label="Search tools"
        className="inline-flex size-10 items-center justify-center gap-2 rounded-lg text-ink-soft transition-colors hover:bg-paper hover:text-ink"
      >
        <SearchIcon size={18} className="shrink-0" />
        <span className="hidden xl:inline">Search</span>
        <kbd className="ml-auto hidden xl:inline">Ctrl K</kbd>
      </button>

      <dialog
        ref={ref}
        aria-label="Search tools"
        className="m-auto mt-[12vh] w-[min(36rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-lift"
        onClick={(e) => {
          if (e.target === ref.current) close();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            // Follow the link through the same file-preserving handler as pointer selection.
            ref.current
              ?.querySelector<HTMLAnchorElement>("#match-" + active + " a")
              ?.click();
          }}
          className="flex items-center gap-2 border-b border-line px-4"
        >
          <SearchIcon size={18} className="shrink-0 text-muted" />
          <label htmlFor="global-search" className="sr-only">
            Search tools
          </label>
          <input
            id="global-search"
            autoFocus
            type="search"
            value={query}
            aria-controls="search-results"
            aria-autocomplete="list"
            aria-activedescendant={
              results.length ? "match-" + active : undefined
            }
            onKeyDown={(event) => {
              if (event.key === "Escape" && !event.nativeEvent.isComposing) {
                // Native search fields otherwise consume the first Escape to clear the query.
                event.preventDefault();
                close();
                return;
              }
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                move(active + (event.key === "ArrowDown" ? 1 : -1));
              }
            }}
            onChange={(e) => {
              setQuery(e.currentTarget.value);
              highlight(0);
              ref.current?.querySelector("ul")?.scrollTo(0, 0);
            }}
            placeholder="Find a tool: “compress”, “png”, “pdf”…"
            className="my-2 h-10 min-w-0 flex-1 rounded-lg bg-transparent px-2 text-base text-ink placeholder:text-muted"
          />
          <button
            type="button"
            onClick={close}
            className="shrink-0 rounded-md px-2 py-1 text-xs text-muted hover:bg-paper hover:text-ink"
          >
            Esc
          </button>
        </form>
        <p className="px-4 pt-3 text-xs font-medium text-muted" role="status">
          {query.trim()
            ? results.length +
              (results.length === 1 ? " matching tool" : " matching tools")
            : "Popular tools"}
        </p>
        <ul
          id="search-results"
          role="listbox"
          className="max-h-[55vh] overflow-y-auto p-2"
          aria-label="Results"
        >
          {results.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-muted">
              No tools match “{query}”.
            </li>
          )}
          {results.map((t, index) => (
            <li
              key={t.slug}
              id={"match-" + index}
              role="option"
              aria-selected={index === active}
              onPointerMove={() => highlight(index)}
              className="flex items-center rounded-lg aria-selected:bg-ember-soft"
            >
              <div className="min-w-0 flex-1">
                <MenuTool tool={t} onNavigate={close} />
              </div>
              <span className="hidden shrink-0 px-2 text-xs text-muted sm:block">
                {categoryLabel(t.category)}
              </span>
            </li>
          ))}
        </ul>
        <div className="border-t border-line px-4 py-3 text-xs text-muted">
          ↑ ↓ Navigate　　 Enter Open　　 Esc Close
        </div>
      </dialog>
    </>
  );
}
