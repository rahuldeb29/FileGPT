"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ALL_TOOLS, POPULAR_TOOLS } from "../catalog";
import { HashLink } from "./HashLink";
import { AnvilMark, ChevronDownIcon, CrossIcon, MenuIcon } from "./icons";
import { MegaMenu, MenuTool } from "./MegaMenu";
import { SearchDialog } from "./SearchDialog";
import { ThemeToggle } from "./ThemeToggle";

type MenuId = "all" | "convert" | null;

const link =
  "inline-flex h-10 items-center gap-1 rounded-lg px-3 text-[15px] font-medium whitespace-nowrap text-ink-soft transition-colors hover:bg-paper hover:text-ink";

const SHORTCUTS: { href: `/#${string}`; label: string }[] = [
  { href: "/#merge", label: "Merge" },
  { href: "/#compress", label: "Compress" },
  { href: "/#edit", label: "Edit" },
  { href: "/#workflows", label: "Workflows" },
];

/**
 * Compact iLovePDF-style navigation. Full menu at ≥1280 px; below that, a drawer. MCP
 * Integrations and search stay in the bar at every width.
 */
export function Navbar() {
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
      className="sticky top-0 z-40 border-b border-line bg-surface"
    >
      <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-2 px-4 sm:px-6">
        <Link
          href="/"
          className="mr-2 flex shrink-0 items-center gap-2 rounded-lg text-ink xl:mr-4"
          aria-label="FileGPT home"
        >
          <span className="flex size-8 items-center justify-center rounded-lg bg-ember text-white">
            <AnvilMark size={18} />
          </span>
          <span className="hidden text-lg font-bold tracking-tight min-[360px]:inline">
            FileGPT
          </span>
        </Link>

        <nav
          aria-label="Primary"
          className="hidden min-w-0 items-center gap-0.5 xl:flex"
        >
          {trigger("all", "All Tools")}
          <HashLink href={SHORTCUTS[0]!.href} className={link}>
            {SHORTCUTS[0]!.label}
          </HashLink>
          <HashLink href={SHORTCUTS[1]!.href} className={link}>
            {SHORTCUTS[1]!.label}
          </HashLink>
          {trigger("convert", "Convert")}
          <HashLink href={SHORTCUTS[2]!.href} className={link}>
            {SHORTCUTS[2]!.label}
          </HashLink>
          <Link href="/assistant" className={link}>
            Assistant
          </Link>
          <HashLink href={SHORTCUTS[3]!.href} className={link}>
            {SHORTCUTS[3]!.label}
          </HashLink>
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <Link
            href="/mcp"
            data-testid="nav-mcp"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-[15px] font-semibold whitespace-nowrap text-ink transition-colors hover:bg-paper sm:px-3"
          >
            <span className="size-2 rounded-full bg-ember" aria-hidden />
            MCP<span className="hidden sm:inline"> Integrations</span>
          </Link>
          <SearchDialog />
          <ThemeToggle className="hidden sm:inline-flex" />
          <button
            type="button"
            onClick={() => drawerRef.current?.showModal()}
            aria-label="Open menu"
            data-testid="menu-open"
            className="inline-flex size-10 items-center justify-center rounded-lg text-ink-soft hover:bg-paper hover:text-ink xl:hidden"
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
