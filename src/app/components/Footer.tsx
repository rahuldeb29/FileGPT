import Link from "next/link";
import { AVAILABLE_TOOLS, POPULAR_TOOLS } from "../catalog";
import { HashLink } from "./HashLink";
import { AnvilMark } from "./icons";

export function Footer() {
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto grid max-w-[1600px] gap-10 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        <div>
          <p className="flex items-center gap-2 text-lg font-bold text-ink">
            <span className="flex size-7 items-center justify-center rounded-lg bg-ember text-white">
              <AnvilMark size={16} />
            </span>
            FileForge
          </p>
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted">
            File tools that run in your browser. No uploads, no accounts, no
            tracking.
          </p>
        </div>
        <nav aria-label="Available tools">
          <p className="text-sm font-semibold text-ink">Popular tools</p>
          <ul className="mt-3 space-y-2 text-sm">
            {POPULAR_TOOLS.map((t) => (
              <li key={t.slug}>
                <Link
                  href={`/tools/${t.slug}`}
                  className="text-muted hover:text-ink"
                >
                  {t.name}
                </Link>
              </li>
            ))}
            <li>
              <HashLink
                href="/#tools"
                className="font-medium text-ember-text hover:underline"
              >
                All {AVAILABLE_TOOLS.length} tools
              </HashLink>
            </li>
          </ul>
        </nav>
        <nav aria-label="Workspace" className="space-y-3 text-sm">
          <p className="font-semibold">Workspace</p>
          <Link className="block text-muted" href="/assistant">
            Assistant
          </Link>
          <HashLink className="block text-muted" href="/#workbench">
            Open files
          </HashLink>
        </nav>
        <nav aria-label="FileForge">
          <p className="text-sm font-semibold text-ink">FileForge</p>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <Link href="/mcp" className="text-muted hover:text-ink">
                MCP Integrations
              </Link>
            </li>
            <li>
              <HashLink
                href="/#workflows"
                className="text-muted hover:text-ink"
              >
                Workflows
              </HashLink>
            </li>
            <li>
              <HashLink href="/#privacy" className="text-muted hover:text-ink">
                Privacy
              </HashLink>
            </li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-line">
        <p className="mx-auto max-w-[1600px] px-4 py-5 text-xs text-muted sm:px-6">
          Files are processed on your device wherever a tool supports it. Today
          every available tool runs entirely in your browser.
        </p>
      </div>
    </footer>
  );
}
