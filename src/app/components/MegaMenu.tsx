import Link from "next/link";
import { CATEGORIES, type CatalogTool } from "../catalog";
import { CATEGORY_BG } from "./ToolIcon";
import { ToolIcon } from "./ToolIcon";

/** A list entry in a mega menu: a link when the tool works, plain text marked "Soon" when planned. */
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
      {tool.status === "planned" && (
        <span className="ml-auto shrink-0 rounded bg-paper-deep px-1.5 py-px text-[10px] font-medium text-muted">
          Soon
        </span>
      )}
    </>
  );
  if (tool.status === "planned") {
    return (
      <span
        aria-disabled="true"
        className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-muted [&>span:first-child]:opacity-50"
      >
        {inner}
        <span className="sr-only">(coming soon)</span>
      </span>
    );
  }
  return (
    <Link
      href={`/tools/${tool.slug}`}
      onClick={onNavigate}
      className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm font-medium text-ink transition-colors hover:bg-paper"
    >
      {inner}
    </Link>
  );
}

/**
 * Mega menu panel: tools grouped by file type. Rendered under the header when its trigger is
 * open; the trigger and dismissal (Escape, outside click) live in the Navbar.
 */
export function MegaMenu({
  id,
  label,
  tools,
  onNavigate,
}: {
  id: string;
  label: string;
  tools: readonly CatalogTool[];
  onNavigate(): void;
}) {
  const groups = CATEGORIES.map((c) => ({
    ...c,
    tools: tools.filter((t) => t.category === c.id),
  })).filter((g) => g.tools.length > 0);
  return (
    <div
      id={id}
      role="region"
      aria-label={label}
      className="absolute inset-x-0 top-full border-b border-line bg-surface shadow-lift animate-fade"
    >
      <div className="mx-auto grid max-w-[1600px] gap-x-6 gap-y-6 px-6 py-6 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
        {groups.map((g) => (
          <div key={g.id} className="min-w-0">
            <p className="mb-2 flex items-center gap-2 px-2 text-xs font-semibold tracking-wide text-muted uppercase">
              <span
                className={`size-2 rounded-full ${CATEGORY_BG[g.id]}`}
                aria-hidden
              />
              {g.label}
            </p>
            <ul className="space-y-0.5">
              {g.tools.map((t) => (
                <li key={t.slug}>
                  <MenuTool tool={t} onNavigate={onNavigate} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
