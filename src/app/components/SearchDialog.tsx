"use client";

import Link from "next/link";
import {
  Fragment,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useToolHistory } from "@/lib/toolHistory";
import {
  AVAILABLE_TOOLS,
  POPULAR_TOOLS,
  categoryLabel,
  searchTools,
} from "../catalog";
import {
  BoltIcon,
  MoonIcon,
  PlugIcon,
  SearchIcon,
  SettingsIcon,
  UploadIcon,
} from "./icons";
import { MenuTool } from "./MegaMenu";

interface Action {
  readonly label: string;
  /** Other words that should find it. */
  readonly words: string;
  readonly icon: React.ReactNode;
  readonly href?: string;
  run?(): void;
}

const press = (selector: string) =>
  document.querySelector<HTMLElement>(selector)?.click();

const ACTIONS: readonly Action[] = [
  {
    label: "Choose files",
    words: "open add upload attach browse",
    icon: <UploadIcon size={16} />,
    run() {
      const picker = document.querySelector<HTMLElement>(
        "#workbench input[type=file]",
      );
      if (picker) picker.click();
      else press("header a.brand");
    },
  },
  {
    label: "Switch between light and dark",
    words: "theme mode appearance night",
    icon: <MoonIcon size={16} />,
    run: () => press("header [data-testid=theme-toggle]"),
  },
  {
    label: "Open settings",
    words: "preferences playback live fast instant",
    icon: <SettingsIcon size={16} />,
    run: () => press("header [aria-label=Settings]"),
  },
  {
    label: "FileGPT Assistant",
    words: "chat ask command request",
    icon: <BoltIcon size={16} />,
    href: "/assistant",
  },
  {
    label: "MCP Integrations",
    words: "connect claude codex client server",
    icon: <PlugIcon size={16} />,
    href: "/mcp",
  },
];

const noop = () => () => {};

/**
 * Tool and action search (Ctrl/⌘ K). A native modal <dialog>, so focus trapping, Escape and the
 * backdrop come from the browser.
 */
export function SearchDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [active, highlight] = useState(0);
  const shortcut = useSyncExternalStore(
    noop,
    () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K"),
    () => "Ctrl K",
  );
  const { pinned, recent } = useToolHistory();
  const own = [...new Set([...pinned, ...recent])]
    .map((slug) => AVAILABLE_TOOLS.find((t) => t.slug === slug))
    .filter((t) => t !== undefined)
    .slice(0, 8);
  // The field answers each key at once. The matches may follow a moment later.
  const asked = useDeferredValue(query);
  const waiting = useRef(false);
  const words = asked.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const tools = words.length
    ? searchTools(asked, AVAILABLE_TOOLS)
    : [...own, ...POPULAR_TOOLS.filter((t) => !own.includes(t))];
  const actions = ACTIONS.filter((a) =>
    words.every((w) => (a.label + " " + a.words).toLowerCase().includes(w)),
  );
  const total = tools.length + actions.length;
  const move = (index: number) => {
    if (!total) return;
    const next = (index + total) % total;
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

  const choose = () =>
    // Follow the link through the same file-preserving handler as pointer selection.
    ref.current
      ?.querySelector<HTMLElement>(
        `#match-${active} :is(a, button:not(:disabled))`,
      )
      ?.click();
  useEffect(() => {
    // Enter pressed before the matches caught up opens what was typed, not what was listed.
    if (!waiting.current || asked !== query) return;
    waiting.current = false;
    choose();
  });

  const option = (index: number) => ({
    id: "match-" + index,
    role: "option" as const,
    "aria-selected": index === active,
    onPointerMove: () => highlight(index),
  });

  return (
    <>
      <button
        type="button"
        onClick={open}
        data-testid="search-open"
        title={`Search tools (${shortcut})`}
        aria-label="Search tools"
        className="forge-icon search-open"
      >
        <SearchIcon size={17} />
        <span>Search</span>
        <kbd>{shortcut}</kbd>
      </button>

      <dialog
        ref={ref}
        aria-label="Search tools"
        className="palette"
        onClick={(e) => {
          if (e.target === ref.current) close();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (asked === query) choose();
            else waiting.current = true;
          }}
        >
          <SearchIcon size={19} />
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
            aria-activedescendant={total ? "match-" + active : undefined}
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
            placeholder="Search tools and actions"
          />
          <button type="button" onClick={close} aria-label="Close search">
            <kbd>Esc</kbd>
          </button>
        </form>
        <p className="sr-only" role="status">
          {words.length
            ? `${total} ${total === 1 ? "match" : "matches"}`
            : own.length
              ? "Your tools and popular tools"
              : "Popular tools"}
        </p>
        <ul id="search-results" role="listbox" aria-label="Results">
          {!total && (
            <li role="presentation" className="empty">
              Nothing matches “{query}”.
            </li>
          )}
          {tools.length > 0 && (
            <li role="presentation" className="label">
              {words.length
                ? "Tools"
                : own.length
                  ? "Favourite and recent"
                  : "Popular tools"}
            </li>
          )}
          {tools.map((t, index) => (
            <Fragment key={t.slug}>
              {!words.length && own.length > 0 && index === own.length && (
                <li role="presentation" className="label">
                  Popular tools
                </li>
              )}
              <li {...option(index)}>
                <MenuTool tool={t} onNavigate={close} />
                <small>{categoryLabel(t.category)}</small>
              </li>
            </Fragment>
          ))}
          {actions.length > 0 && (
            <li role="presentation" className="label">
              Actions
            </li>
          )}
          {actions.map((a, n) => (
            <li key={a.label} {...option(tools.length + n)}>
              {a.href ? (
                <Link href={a.href} onClick={close} className="menu-tool">
                  <i>{a.icon}</i>
                  {a.label}
                </Link>
              ) : (
                <button
                  type="button"
                  className="menu-tool"
                  onClick={() => {
                    close();
                    a.run?.();
                  }}
                >
                  <i>{a.icon}</i>
                  {a.label}
                </button>
              )}
            </li>
          ))}
        </ul>
        <footer aria-hidden>
          <kbd>↑</kbd>
          <kbd>↓</kbd> Move
          <kbd>Enter</kbd> Open
        </footer>
      </dialog>
    </>
  );
}
