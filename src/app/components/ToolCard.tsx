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
      <ToolIcon tool={tool} />
      <span>
        <span className="block text-[15px] leading-snug font-semibold tracking-tight text-ink">
          {tool.name}
        </span>
        <span className="mt-1 block text-[13px] leading-snug text-muted">
          {tool.description}
        </span>
      </span>
    </>
  );

  if (tool.status === "planned") {
    return (
      <div
        aria-disabled="true"
        data-testid={`card-${tool.slug}`}
        className="tool-card planned"
      >
        {body}
        <span className="text-xs text-muted">Coming soon</span>
      </div>
    );
  }

  return (
    <Link
      href={`/tools/${tool.slug}`}
      data-testid={`card-${tool.slug}`}
      className="tool-card"
    >
      {body}
    </Link>
  );
}
