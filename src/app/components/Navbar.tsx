"use client";

import { FileGptLogo } from "./FileGptLogo";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ALL_TOOLS, POPULAR_TOOLS } from "../catalog";
import { HashLink } from "./HashLink";
import { usePathname } from "next/navigation";
import {
  ChevronDownIcon,
  CrossIcon,
  MenuIcon,
  PlugIcon,
  SettingsIcon,
} from "./icons";
import { forgetRecent, rememberTool } from "@/lib/toolHistory";
import { MegaMenu, MenuTool } from "./MegaMenu";
import { SearchDialog } from "./SearchDialog";
import { ThemeToggle } from "./ThemeToggle";

type MenuId = "all" | null;

export function Navbar() {
  const path = usePathname();
  const prefs = useRef<HTMLDialogElement>(null);
  const [menu, setMenu] = useState<MenuId>(null);
  const headerRef = useRef<HTMLElement>(null);
  const drawerRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenu(null);
        headerRef.current
          ?.querySelector<HTMLButtonElement>('[aria-controls="mega-all"]')
          ?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (
        !(e.target as Element).closest('#mega-all, [aria-controls="mega-all"]')
      )
        setMenu(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [menu]);

  useEffect(() => {
    const slug = /^\/tools\/([\w-]+)$/.exec(path)?.[1];
    if (slug) rememberTool(slug);
  }, [path]);

  const trigger = (id: Exclude<MenuId, null>, label: string) => (
    <button
      type="button"
      aria-expanded={menu === id}
      aria-controls={`mega-${id}`}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setMenu(id);
          requestAnimationFrame(() =>
            document.querySelector<HTMLAnchorElement>("#mega-all a")?.focus(),
          );
        }
      }}
      onClick={() => setMenu((m) => (m === id ? null : id))}
      className="nav-link"
    >
      {label}
      <ChevronDownIcon
        size={14}
        className={`transition-transform ${menu === id ? "rotate-180" : ""}`}
      />
    </button>
  );

  const closeDrawer = () => drawerRef.current?.close();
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

  return (
    <header
      ref={headerRef}
      className="forge-bar sticky top-0 z-40 border-b border-line"
    >
      <div className="forge-toolbar">
        <Link href="/" className="brand" aria-label="FileGPT home">
          <FileGptLogo width={110} className="w-[104px]" />
        </Link>

        <nav
          aria-label="Primary"
          className="hidden min-w-0 items-center gap-0.5 lg:flex"
        >
          <Link
            href="/"
            className="nav-link"
            aria-current={path === "/" ? "page" : undefined}
          >
            Workspace
          </Link>
          {trigger("all", "All Tools")}
          <HashLink
            href="/#workflows"
            onClick={openWorkflows}
            className="nav-link"
          >
            Workflows
          </HashLink>
          <Link
            href="/assistant"
            className="nav-link"
            aria-current={path === "/assistant" ? "page" : undefined}
          >
            Assistant
          </Link>
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <Link
            href="/mcp"
            data-testid="nav-mcp"
            aria-current={path === "/mcp" ? "page" : undefined}
            className="nav-link nav-mcp"
          >
            <PlugIcon size={16} />
            <span>
              MCP<span className="hidden sm:inline"> Integrations</span>
            </span>
          </Link>
          <SearchDialog />
          <ThemeToggle />
          <button
            type="button"
            aria-label="Settings"
            title="Settings"
            className="forge-icon"
            onClick={() => prefs.current?.showModal()}
          >
            <SettingsIcon size={18} />
          </button>
          <dialog
            aria-label="Workspace settings"
            ref={prefs}
            className="panel m-auto w-[min(25rem,calc(100vw-2rem))]"
            onClick={(e) => {
              if (e.target === e.currentTarget) e.currentTarget.close();
            }}
          >
            <div className="panel-title">
              <h2>Settings</h2>
              <button
                aria-label="Close settings"
                className="forge-icon"
                onClick={() => prefs.current?.close()}
              >
                <CrossIcon size={16} />
              </button>
            </div>
            <div className="grouped settings">
              <div>
                <span>Dark mode</span>
                <ThemeToggle />
              </div>
              <label>
                <span>
                  Playback
                  <small>
                    Live shows each change as it happens, Fast shortens it and
                    Instant goes straight to the result. The file is the same.
                  </small>
                </span>
                <select
                  className="mac-btn h-8 pl-3"
                  aria-label="Default playback"
                  key={path}
                  ref={(el) => {
                    if (el)
                      el.value = localStorage.getItem("forge.mode") || "Live";
                  }}
                  onChange={(e) => {
                    localStorage.setItem("forge.mode", e.target.value);
                    window.dispatchEvent(new Event("forge-mode"));
                  }}
                >
                  <option>Live</option>
                  <option>Fast</option>
                  <option>Instant</option>
                </select>
              </label>
              <div>
                <span>
                  Recent tools
                  <small>
                    Tool names are kept on this device. Your files aren’t.
                  </small>
                </span>
                <button
                  type="button"
                  className="mac-btn h-8 px-3"
                  onClick={forgetRecent}
                >
                  Clear
                </button>
              </div>
            </div>
          </dialog>
          <button
            type="button"
            onClick={() => drawerRef.current?.showModal()}
            aria-label="Open menu"
            data-testid="menu-open"
            className="forge-icon lg:hidden"
          >
            <MenuIcon size={20} />
          </button>
        </div>
      </div>

      {menu === "all" && (
        <MegaMenu
          id="mega-all"
          label="All tools"
          tools={ALL_TOOLS}
          onNavigate={() => setMenu(null)}
        />
      )}
      <dialog
        ref={drawerRef}
        aria-label="Menu"
        className="drawer ml-auto h-dvh max-h-none w-[min(20rem,100vw)] border-l border-line bg-surface p-0 text-ink"
        onClick={(e) => {
          if (e.target === drawerRef.current) closeDrawer();
        }}
      >
        <div className="flex h-13 items-center justify-between border-b border-line pr-2 pl-5">
          <span className="font-semibold">Menu</span>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="Close menu"
              className="forge-icon"
            >
              <CrossIcon size={18} />
            </button>
          </div>
        </div>
        <nav aria-label="Mobile" className="flex flex-col gap-0.5 p-3">
          <Link href="/" className="nav-link" onClick={closeDrawer}>
            Workspace
          </Link>
          <HashLink href="/#tools" onClick={closeDrawer} className="nav-link">
            All Tools
          </HashLink>
          <HashLink href="/#merge" onClick={closeDrawer} className="nav-link">
            Merge
          </HashLink>
          <HashLink
            href="/#compress"
            onClick={closeDrawer}
            className="nav-link"
          >
            Compress
          </HashLink>
          <HashLink href="/#convert" onClick={closeDrawer} className="nav-link">
            Convert
          </HashLink>
          <HashLink href="/#edit" onClick={closeDrawer} className="nav-link">
            Edit
          </HashLink>
          <Link href="/assistant" onClick={closeDrawer} className="nav-link">
            Assistant
          </Link>
          <HashLink
            href="/#workflows"
            onClick={openWorkflows}
            className="nav-link"
          >
            Workflows
          </HashLink>
          <Link href="/mcp" onClick={closeDrawer} className="nav-link">
            MCP Integrations
          </Link>
        </nav>
        <div className="border-t border-line p-3">
          <p className="px-2.5 pb-1.5 text-[13px] font-semibold text-muted">
            Popular tools
          </p>
          <ul>
            {POPULAR_TOOLS.map((t) => (
              <li key={t.slug}>
                <MenuTool tool={t} onNavigate={closeDrawer} />
              </li>
            ))}
          </ul>
        </div>
      </dialog>
    </header>
  );
}
