import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  AVAILABLE_TOOLS,
  categoryLabel,
  toolBySlug,
  type AvailableTool,
  type DocTool,
} from "../../catalog";
import { ToolCard } from "../../components/ToolCard";
import { ToolIcon } from "../../components/ToolIcon";
import { HomeWorkspace } from "../../components/HomeWorkspace";
import { Workbench } from "../../components/Workbench";

/** One page per available tool. Planned tools have no page, so they cannot look usable. */
export function generateStaticParams() {
  return AVAILABLE_TOOLS.map((t) => ({ slug: t.slug }));
}

function available(slug: string): AvailableTool {
  const tool = toolBySlug(slug);
  if (!tool || tool.status !== "available") notFound();
  return tool;
}

export async function generateMetadata({
  params,
}: PageProps<"/tools/[slug]">): Promise<Metadata> {
  const tool = available((await params).slug);
  return { title: `${tool.name} — FileGPT`, description: tool.lead };
}

export default async function ToolPage({ params }: PageProps<"/tools/[slug]">) {
  const tool = available((await params).slug);
  const related = AVAILABLE_TOOLS.filter(
    (t) => t.slug !== tool.slug && t.category === tool.category,
  ).slice(0, 12);

  return (
    <main id="main">
      <section
        aria-labelledby="tool-title"
        className="studio tool-studio"
        style={
          {
            "--stock": `var(--color-cat-${tool.category})`,
          } as React.CSSProperties
        }
      >
        <div className="tool-heading">
          <ToolIcon tool={tool} size="lg" />
          <h1 id="tool-title">{tool.name}</h1>
          <p>{tool.lead}</p>
        </div>
        <div className="min-w-0">
          {tool.operation === "pdf-compose" ? (
            <HomeWorkspace />
          ) : tool.engine === "image" ? (
            <Workbench
              initialOp={tool.operation}
              dropTitle="Drop your images here"
              dropHint={`${tool.inputs.map((f) => f.toUpperCase()).join(", ")} · one or several files.`}
            />
          ) : (
            <Workbench
              initialDocOp={tool.operation}
              dropTitle={dropTitle(tool)}
              dropHint={dropHint(tool)}
            />
          )}
        </div>
      </section>

      <section aria-labelledby="related-title" className="tool-library">
        <div className="library-group">
          <h2 id="related-title">More {categoryLabel(tool.category)} tools</h2>
          <ul>
            {related.map((t) => (
              <li key={t.slug}>
                <ToolCard tool={t} />
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}

function dropTitle(tool: DocTool): string {
  const what =
    tool.inputs[0] === "any"
      ? "files"
      : tool.inputs.length > 3
        ? "files"
        : tool.inputs.map((f) => f.toUpperCase()).join(" or ") + " files";
  return tool.minFiles > 1
    ? `Drop your ${what} here (${tool.minFiles} or more)`
    : `Drop your ${what} here`;
}

function dropHint(tool: DocTool): string {
  const formats =
    tool.inputs[0] === "any"
      ? "Any files"
      : tool.inputs.map((f) => f.toUpperCase()).join(", ");
  const count =
    tool.maxFiles === 1
      ? "one file"
      : tool.minFiles > 1
        ? `${tool.minFiles} to ${tool.maxFiles} files`
        : `up to ${tool.maxFiles} files`;
  return `${formats} · ${count}. Nothing is uploaded.`;
}
