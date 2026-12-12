"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { categoryLabel, searchTools } from "../catalog";
import { SearchIcon } from "./icons";
import { MenuTool } from "./MegaMenu";

/**
 * Global tool search (Ctrl/⌘ K). A native modal <dialog>, so focus trapping, Escape and the
 * backdrop come from the browser.
 */
export function SearchDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const router = useRouter();
  const results = searchTools(query);

  const open = () => {
    setQuery("");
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
        aria-label="Search tools"
        className="inline-flex size-10 items-center justify-center gap-2 rounded-lg text-ink-soft transition-colors hover:bg-paper hover:text-ink xl:w-52 xl:justify-start xl:border xl:border-line-strong xl:bg-paper xl:px-3 xl:text-sm xl:text-muted"
      >
        <SearchIcon size={18} className="shrink-0" />
        <span className="hidden flex-1 text-left xl:inline">Search tools</span>
        <kbd className="hidden rounded border border-line-strong bg-surface px-1.5 font-mono text-[11px] text-muted xl:inline">
          Ctrl K
        </kbd>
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
            const first = results.find((t) => t.status === "available");
            if (first) {
              close();
              router.push(`/tools/${first.slug}`);
            }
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
            onChange={(e) => setQuery(e.currentTarget.value)}
            placeholder="Find a tool: “compress”, “png”, “pdf”…"
            className="h-14 w-full bg-transparent text-base text-ink placeholder:text-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={close}
            className="shrink-0 rounded-md px-2 py-1 text-xs text-muted hover:bg-paper hover:text-ink"
          >
            Esc
          </button>
        </form>
        <ul className="max-h-[55vh] overflow-y-auto p-2" aria-label="Results">
          {results.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-muted">
              No tools match “{query}”.
            </li>
          )}
          {results.map((t) => (
            <li key={t.slug} className="flex items-center">
              <div className="min-w-0 flex-1">
                <MenuTool tool={t} onNavigate={close} />
              </div>
              <span className="hidden shrink-0 px-2 text-xs text-muted sm:block">
                {categoryLabel(t.category)}
              </span>
            </li>
          ))}
        </ul>
      </dialog>
    </>
  );
}
