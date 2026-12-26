import Link from "next/link";
import { CATEGORIES, type CatalogTool, type FileCategory } from "../catalog";
import { ToolIcon } from "./ToolIcon";

/** A tool in a menu or search list: a link when it works, plain text marked "Soon" when planned. */
export function MenuTool({
  tool,
  onNavigate,
}: {
  tool: CatalogTool;
  onNavigate?: () => void;
}) {
  const inner = (
    <>
      <ToolIcon tool={tool} size="sm" />
      <span className="min-w-0 truncate">{tool.name}</span>
    </>
  );
  return tool.status === "planned" ? (
    <span aria-disabled="true" className="menu-tool opacity-60">
      {inner}
      <small className="ml-auto text-muted">Soon</small>
    </span>
  ) : (
    <Link
      href={`/tools/${tool.slug}`}
      // These lists are long and open briefly, so nothing is fetched until a choice is made.
      prefetch={false}
      onClick={onNavigate}
      className="menu-tool"
    >
      {inner}
    </Link>
  );
}

/**
 * Tools grouped by file type: all of them, or the types in `only`. The trigger and dismissal
 * (Escape, outside click) live in the Sidebar.
 */
export function MegaMenu({
  id,
  label,
  tools,
  only,
  onNavigate,
}: {
  id: string;
  label: string;
  tools: readonly CatalogTool[];
  only: readonly FileCategory[];
  onNavigate(): void;
}) {
  return (
    <div
      id={id}
      role="region"
      aria-label={label}
      className="tools-menu"
      data-wide={only.length > 2}
    >
      <div>
        {CATEGORIES.filter((c) => only.includes(c.id)).map((c) => (
          <section key={c.id}>
            <h2>{c.label}</h2>
            <ul>
              {tools
                .filter((t) => t.category === c.id)
                .map((t) => (
                  <li key={t.slug}>
                    <MenuTool tool={t} onNavigate={onNavigate} />
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
