import Link from "next/link";
import type { CatalogTool } from "../catalog";
import { ToolIcon } from "./ToolIcon";

/**
 * One tool in the directory. Available tools are a single full-card link to their page.
 * Planned tools are not links, are announced as unavailable, and say "Coming soon".
 */
export function ToolCard({ tool }: { tool: CatalogTool }) {
  const body = (
    <>
      <ToolIcon tool={tool} size="sm" />
      <span className="mt-2 block text-[16px] leading-snug font-semibold tracking-tight text-ink">
        {tool.name}
      </span>
      <span className="mt-1.5 block text-sm leading-relaxed text-muted">
        {tool.description}
      </span>
    </>
  );

  if (tool.status === "planned") {
    return (
      <div
        aria-disabled="true"
        data-testid={`card-${tool.slug}`}
        className="relative h-full rounded-xl border border-dashed border-line-strong bg-surface/60 p-5 [&>span:first-child]:opacity-55"
      >
        {body}
        <span className="absolute top-4 right-4 rounded-full bg-paper-deep px-2 py-0.5 text-[11px] font-medium text-muted">
          Coming soon
        </span>
      </div>
    );
  }

  return (
    <Link
      href={`/tools/${tool.slug}`}
      data-testid={`card-${tool.slug}`}
      className="group block h-full rounded-xl border border-line bg-surface p-4 transition-colors duration-150 hover:border-ember"
    >
      {body}
    </Link>
  );
}
