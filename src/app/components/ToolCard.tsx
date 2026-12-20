import Link from "next/link";
import type { CatalogTool } from "../catalog";
import { ToolIcon } from "./ToolIcon";

/**
 * One tool in the directory: icon, name and what it does. Available tools are a single link to
 * their page. Planned tools are not links and say "Coming soon".
 */
export function ToolCard({ tool }: { tool: CatalogTool }) {
  const planned = tool.status === "planned";
  const body = (
    <>
      <ToolIcon tool={tool} />
      <span className="min-w-0">
        <strong>{tool.name}</strong>
        <span>{planned ? "Coming soon" : tool.description}</span>
      </span>
    </>
  );
  return planned ? (
    <div
      aria-disabled="true"
      data-testid={`card-${tool.slug}`}
      className="tool-card planned"
    >
      {body}
    </div>
  ) : (
    <Link
      href={`/tools/${tool.slug}`}
      data-testid={`card-${tool.slug}`}
      className="tool-card"
    >
      {body}
    </Link>
  );
}
