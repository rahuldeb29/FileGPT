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
  return { title: `${tool.name} — FileForge`, description: tool.lead };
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
        className="mx-auto max-w-[1600px] px-4 pt-8 pb-14 sm:px-6 sm:pt-12"
      >
        <div className="mx-auto flex max-w-2xl flex-col items-center text-center">
          <ToolIcon tool={tool} size="lg" />
          <h1
            id="tool-title"
            className="mt-4 text-[2rem] leading-tight font-bold tracking-tight text-ink sm:text-5xl"
          >
            {tool.name}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-pretty text-muted sm:text-lg">
            {tool.lead}
          </p>
        </div>
        <div className="mx-auto mt-7 max-w-6xl sm:mt-9">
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

      <section aria-labelledby="related-title" className="border-t border-line">
        <div className="mx-auto max-w-[1600px] px-4 py-12 sm:px-6">
          <h2
            id="related-title"
            className="mb-5 text-2xl font-bold tracking-tight text-ink"
          >
            More {categoryLabel(tool.category)} tools
          </h2>
          <ul className="grid gap-3 min-[480px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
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
