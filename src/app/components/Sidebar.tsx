"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { rememberTool } from "@/lib/toolHistory";
import {
  askForNewWorkspace,
  isCollapsed,
  isRoomy,
  onSidebarChange,
  setCollapsed,
} from "@/lib/sidebar";
import { ALL_TOOLS, CATEGORIES, type FileCategory } from "../catalog";
import { FileGptLogo } from "./FileGptLogo";
import { HashLink } from "./HashLink";
import { HelpDialog } from "./HelpDialog";
import {
  AssistantIcon,
  CrossIcon,
  FileIcon,
  GridIcon,
  HelpIcon,
  MenuIcon,
  PlugIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SidebarIcon,
  WorkflowIcon,
} from "./icons";
import { MegaMenu } from "./MegaMenu";
import { openSearch, SearchDialog, useSearchShortcut } from "./SearchDialog";
import { SettingsDialog } from "./SettingsDialog";
import { ThemeToggle } from "./ThemeToggle";
import { ToolIcon } from "./ToolIcon";

/** The tool groups in the sidebar. Sound and video share one entry, like the tools that make them. */
const GROUPS = [
  { id: "all", label: "All tools", of: CATEGORIES.map((c) => c.id) },
  { id: "pdf", label: "PDF", of: ["pdf"], glyph: "text" },
  { id: "images", label: "Images", of: ["images"], glyph: "image" },
  { id: "word", label: "Word", of: ["word"], glyph: "text" },
  {
    id: "powerpoint",
    label: "PowerPoint",
    of: ["powerpoint"],
    glyph: "organize",
  },
  { id: "excel", label: "Excel", of: ["excel"], glyph: "number" },
  { id: "video", label: "Media", of: ["video", "audio"], glyph: "video" },
  { id: "archives", label: "Archives", of: ["archives"], glyph: "zip" },
  { id: "data", label: "Data", of: ["data"], glyph: "convert" },
] as const satisfies readonly {
  id: "all" | FileCategory;
  label: string;
  of: readonly FileCategory[];
  glyph?: React.ComponentProps<typeof ToolIcon>["tool"]["glyph"];
}[];
type GroupId = (typeof GROUPS)[number]["id"];

/**
 * Application navigation: a sidebar on computers, an icon rail on tablets, and a drawer behind a
 * menu button on phones. Its collapsed state is applied before first paint by a script in layout.tsx.
 */
export function Sidebar() {
  const path = usePathname();
  const collapsed = useSyncExternalStore(
    onSidebarChange,
    () => !isRoomy() || isCollapsed(),
    () => false,
  );
  const shortcut = useSearchShortcut();
  const [group, show] = useState<GroupId | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tip, setTip] = useState<{ text: string; top: number } | null>(null);
  const aside = useRef<HTMLElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const settings = useRef<HTMLDialogElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  const closeDrawer = () => drawer.current?.close();
  const toggle = useCallback(() => {
    setTip(null);
    show(null);
    if (isRoomy()) return setCollapsed(!isCollapsed());
    if (drawer.current?.open) return drawer.current.close();
    setDrawerOpen(true);
    drawer.current?.showModal();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.shiftKey ||
        e.altKey ||
        e.key.toLowerCase() !== "b" ||
        // Ctrl+B is bold in the document editors.
        (e.target as HTMLElement).isContentEditable
      )
        return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  useEffect(() => {
    if (!group || drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      show(null);
      aside.current
        ?.querySelector<HTMLElement>(`[aria-controls="mega-${group}"]`)
        ?.focus();
    };
    const onDown = (e: MouseEvent) => {
      if (
        !(e.target as Element).closest(".tools-menu, [aria-controls^='mega-']")
      )
        show(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [group, drawerOpen]);

  useEffect(() => {
    const slug = /^\/tools\/([\w-]+)$/.exec(path)?.[1];
    if (slug) rememberTool(slug);
  }, [path]);

  const openWorkflows = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    closeDrawer();
    const picker = document.querySelector<HTMLDialogElement>(
      "dialog[data-workflows]",
    );
    if (picker) {
      event.preventDefault();
      picker.showModal();
    }
  };

  /** In the rail, the name of the item under the pointer or with the focus. */
  const name = (e: React.SyntheticEvent) => {
    const item = (e.target as Element).closest<HTMLElement>(
      ".side-item, .side-toggle",
    );
    if (!item || aside.current!.offsetWidth > 100) return setTip(null);
    const box = item.getBoundingClientRect();
    const text =
      item.dataset.tip ?? item.querySelector("span")?.textContent ?? "";
    setTip({ text, top: box.top + box.height / 2 });
  };

  const selected = GROUPS.find((g) => g.id === group);
  const tools = selected && (
    <MegaMenu
      id={"mega-" + selected.id}
      label={selected.id === "all" ? "All tools" : selected.label + " tools"}
      tools={ALL_TOOLS}
      only={selected.of}
      onNavigate={() => {
        show(null);
        closeDrawer();
      }}
    />
  );

  /** The same entries in the sidebar and in the drawer. */
  const entries = (inDrawer: boolean) => {
    const page = (href: string) => (path === href ? "page" : undefined);
    const nav = inDrawer ? closeDrawer : undefined;
    return (
      <>
        <button
          type="button"
          className="side-item side-search"
          data-testid={inDrawer ? undefined : "search-open"}
          data-tip={`Search (${shortcut})`}
          aria-label="Search tools"
          onClick={() => {
            closeDrawer();
            openSearch();
          }}
        >
          <SearchIcon size={18} />
          <span>Search</span>
          <kbd>{shortcut}</kbd>
        </button>
        <nav aria-label={inDrawer ? "Menu" : "Primary"} className="side-scroll">
          <section>
            <h2>Workspace</h2>
            <Link
              href="/"
              className="side-item"
              onClick={() => {
                askForNewWorkspace();
                nav?.();
              }}
            >
              <PlusIcon size={18} />
              <span>New workspace</span>
            </Link>
            <Link
              href="/"
              className="side-item"
              aria-current={page("/")}
              onClick={nav}
            >
              <FileIcon size={18} />
              <span>Workspace</span>
            </Link>
            <HashLink
              href="/#workflows"
              className="side-item"
              onClick={openWorkflows}
            >
              <WorkflowIcon size={18} />
              <span>Workflows</span>
            </HashLink>
          </section>
          <section>
            <h2>Tools</h2>
            {GROUPS.map((g) => (
              <button
                key={g.id}
                type="button"
                className="side-item"
                aria-expanded={group === g.id}
                aria-controls={"mega-" + g.id}
                onClick={() => {
                  setTip(null);
                  show(group === g.id ? null : g.id);
                }}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowRight") return;
                  e.preventDefault();
                  show(g.id);
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLElement>(`#mega-${g.id} a`)
                      ?.focus(),
                  );
                }}
              >
                {"glyph" in g ? (
                  <ToolIcon
                    tool={{ category: g.id, glyph: g.glyph }}
                    size="sm"
                  />
                ) : (
                  <GridIcon size={18} />
                )}
                <span>{g.label}</span>
              </button>
            ))}
          </section>
          <section>
            <h2>Integrations</h2>
            <Link
              href="/assistant"
              className="side-item"
              aria-current={page("/assistant")}
              onClick={nav}
            >
              <AssistantIcon size={18} />
              <span>Assistant</span>
            </Link>
            <Link
              href="/mcp"
              className="side-item"
              data-testid={inDrawer ? undefined : "nav-mcp"}
              aria-current={page("/mcp")}
              onClick={nav}
            >
              <PlugIcon size={18} />
              <span>MCP integrations</span>
            </Link>
          </section>
        </nav>
        <div className="side-foot">
          <ThemeToggle className="side-item" label="Appearance" />
          <button
            type="button"
            className="side-item"
            aria-label="Settings"
            onClick={() => {
              closeDrawer();
              settings.current?.showModal();
            }}
          >
            <SettingsIcon size={18} />
            <span>Settings</span>
          </button>
          <button
            type="button"
            className="side-item"
            onClick={() => {
              closeDrawer();
              help.current?.showModal();
            }}
          >
            <HelpIcon size={18} />
            <span>Help</span>
          </button>
        </div>
      </>
    );
  };

  return (
    <>
      <aside
        ref={aside}
        className="sidebar"
        aria-label="Application"
        onPointerOver={(e) => e.pointerType === "mouse" && name(e)}
        onPointerLeave={() => setTip(null)}
        onFocus={name}
        onBlur={() => setTip(null)}
      >
        <div className="side-head">
          <Link href="/" className="brand" aria-label="FileGPT home">
            <FileGptLogo width={110} className="w-[104px]" />
          </Link>
          <button
            type="button"
            className="side-toggle forge-icon"
            data-testid="nav-toggle"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            data-tip="Expand sidebar"
            onClick={toggle}
          >
            <SidebarIcon size={18} />
          </button>
        </div>
        {entries(false)}
      </aside>
      {tip && (
        <div className="side-tip" style={{ top: tip.top }} aria-hidden>
          {tip.text}
        </div>
      )}
      {!drawerOpen && tools}

      <header className="forge-bar">
        <button
          type="button"
          className="forge-icon"
          aria-label="Open menu"
          data-testid="menu-open"
          onClick={toggle}
        >
          <MenuIcon size={20} />
        </button>
        <Link href="/" className="brand" aria-label="FileGPT home">
          <FileGptLogo width={110} className="w-[104px]" />
        </Link>
        <button
          type="button"
          className="forge-icon"
          aria-label="Search tools"
          onClick={openSearch}
        >
          <SearchIcon size={18} />
        </button>
      </header>
      <dialog
        ref={drawer}
        aria-label="Menu"
        className="drawer"
        onClose={() => {
          setDrawerOpen(false);
          show(null);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeDrawer();
        }}
        onTouchStart={(e) => {
          const t = e.touches[0]!;
          swipe.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          const from = swipe.current,
            t = e.changedTouches[0]!;
          swipe.current = null;
          if (!from) return;
          const x = from.x - t.clientX;
          if (x > 60 && x > 2 * Math.abs(from.y - t.clientY)) closeDrawer();
        }}
      >
        {drawerOpen && (
          <div className="drawer-body">
            <div className="side-head">
              {selected ? (
                <button
                  type="button"
                  className="side-item"
                  onClick={() => show(null)}
                >
                  ← {selected.label}
                </button>
              ) : (
                <FileGptLogo width={110} className="w-[104px]" />
              )}
              <button
                type="button"
                className="forge-icon"
                aria-label="Close menu"
                onClick={closeDrawer}
              >
                <CrossIcon size={18} />
              </button>
            </div>
            {selected ? tools : entries(true)}
          </div>
        )}
      </dialog>
      <SearchDialog openSettings={() => settings.current?.showModal()} />
      <SettingsDialog ref={settings} />
      <HelpDialog ref={help} />
    </>
  );
}
