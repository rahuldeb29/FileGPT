"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ALL_TOOLS, POPULAR_TOOLS } from "../catalog";
import { HashLink } from "./HashLink";
import { usePathname } from "next/navigation";
import { ChevronDownIcon, CrossIcon, MenuIcon } from "./icons";
import { MegaMenu, MenuTool } from "./MegaMenu";
import { SearchDialog } from "./SearchDialog";
import { ThemeToggle } from "./ThemeToggle";

type MenuId = "all" | "convert" | null;

const link =
  "inline-flex h-10 items-center gap-1 rounded-lg px-3 text-[15px] font-medium whitespace-nowrap text-ink-soft transition-colors hover:bg-paper hover:text-ink";


export function Navbar() {
  const path = usePathname();
  const prefs = useRef<HTMLDialogElement>(null);
  const [menu, setMenu] = useState<MenuId>(null);
  const headerRef = useRef<HTMLElement>(null);
  const drawerRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    const onDown = (e: MouseEvent) => {
      if (!headerRef.current?.contains(e.target as Node)) setMenu(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [menu]);

  const trigger = (id: Exclude<MenuId, null>, label: string) => (
    <button
      type="button"
      aria-expanded={menu === id}
      aria-controls={`mega-${id}`}
      onClick={() => setMenu((m) => (m === id ? null : id))}
      className={`${link} ${menu === id ? "bg-paper text-ink" : ""}`}
    >
      {label}
      <ChevronDownIcon
        size={16}
        className={`transition-transform ${menu === id ? "rotate-180" : ""}`}
      />
    </button>
  );

  const closeDrawer = () => drawerRef.current?.close();

  return (
    <header
      ref={headerRef}
      className="forge-bar sticky top-0 z-40 border-b border-line"
    >
      <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-2 px-4 sm:px-6">
        <Link
          href="/"
          className="mr-2 flex shrink-0 items-center gap-2 rounded-lg text-ink xl:mr-4"
          aria-label="FileForge home"
        >
          <svg
            width="27"
            height="27"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5" />
          </svg>
          <span className="hidden text-[21px] font-semibold tracking-tight min-[360px]:inline">
            FileForge
          </span>
        </Link>

        <nav
          aria-label="Primary"
          className="hidden min-w-0 items-center mx-auto gap-1 lg:flex"
        >
          <Link
            href="/"
            className={link}
            aria-current={path === "/" ? "page" : undefined}
          >
            Workspace
          </Link>
          {trigger("all", "All Tools")}
          <HashLink href="/#workflows" className={link}>
            Workflows
          </HashLink>
          <Link
            href="/assistant"
            className={link}
            aria-current={path === "/assistant" ? "page" : undefined}
          >
            Assistant
          </Link>
        </nav>

        <div className="ml-auto flex items-center gap-0 lg:ml-0">
          <Link
            href="/mcp"
            data-testid="nav-mcp"
            aria-current={path === "/mcp" ? "page" : undefined}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-[15px] font-semibold whitespace-nowrap text-ink transition-colors hover:bg-paper sm:px-3"
          >
            MCP<span className="hidden sm:inline"> Integrations</span>
          </Link>
          <SearchDialog />
          <ThemeToggle className="hidden sm:inline-flex" />
          <button
            type="button"
            aria-label="Settings"
            title="Settings"
            className="forge-icon"
            onClick={() => prefs.current?.showModal()}
          >
            <Sliders />
          </button>
          <dialog
            ref={prefs}
            className="m-auto w-80 rounded-2xl border border-line bg-surface p-5 text-ink shadow-xl"
          >
            <div className="flex items-center justify-between">
              <strong>Settings</strong>
              <button
                aria-label="Close settings"
                className="forge-icon"
                onClick={() => prefs.current?.close()}
              >
                <CrossIcon size={18} />
              </button>
            </div>
            <div className="flex items-center justify-between py-3 text-sm">
              Dark mode
              <ThemeToggle />
            </div>
            <label className="flex items-center justify-between text-sm">
              Default playback
              <select
                className="rounded-lg border border-line bg-paper p-2"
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
          </dialog>
          <button
            type="button"
            onClick={() => drawerRef.current?.showModal()}
            aria-label="Open menu"
            data-testid="menu-open"
            className="inline-flex size-10 items-center justify-center rounded-lg text-ink-soft hover:bg-paper hover:text-ink lg:hidden"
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
      {menu === "convert" && (
        <MegaMenu
          id="mega-convert"
          label="Convert"
          tools={ALL_TOOLS.filter((t) => t.intent === "convert")}
          onNavigate={() => setMenu(null)}
        />
      )}

      <dialog
        ref={drawerRef}
        aria-label="Menu"
        className="ml-auto h-dvh max-h-none w-[min(22rem,100vw)] border-l border-line bg-surface p-0 text-ink"
        onClick={(e) => {
          if (e.target === drawerRef.current) closeDrawer();
        }}
      >
        <div className="flex h-16 items-center justify-between border-b border-line px-4">
          <span className="font-bold">Menu</span>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="Close menu"
              className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-paper"
            >
              <CrossIcon size={20} />
            </button>
          </div>
        </div>
        <nav aria-label="Mobile" className="flex flex-col gap-0.5 p-3">
          <HashLink href="/#tools" onClick={closeDrawer} className={link}>
            All Tools
          </HashLink>
          <HashLink href="/#merge" onClick={closeDrawer} className={link}>
            Merge
          </HashLink>
          <HashLink href="/#compress" onClick={closeDrawer} className={link}>
            Compress
          </HashLink>
          <HashLink href="/#convert" onClick={closeDrawer} className={link}>
            Convert
          </HashLink>
          <HashLink href="/#edit" onClick={closeDrawer} className={link}>
            Edit
          </HashLink>
          <Link href="/assistant" onClick={closeDrawer} className={link}>
            Assistant
          </Link>
          <HashLink href="/#workflows" onClick={closeDrawer} className={link}>
            Workflows
          </HashLink>
          <Link
            href="/mcp"
            onClick={closeDrawer}
            className={`${link} font-semibold text-ink`}
          >
            MCP Integrations
          </Link>
        </nav>
        <div className="border-t border-line p-3">
          <p className="px-2 pb-2 text-xs font-semibold tracking-wide text-muted uppercase">
            Popular tools
          </p>
          <ul className="space-y-0.5">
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

export function Sliders() {
  return (
    <svg
      aria-hidden
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    >
      <path d="M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9" />
      <circle cx="8" cy="6" r="2" />
      <circle cx="16" cy="12" r="2" />
      <circle cx="10" cy="18" r="2" />
    </svg>
  );
}
