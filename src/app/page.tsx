import Link from "next/link";
import { toolBySlug, type CatalogTool } from "./catalog";
import {
  ArrowRightIcon,
  CheckIcon,
  LockIcon,
  ShieldIcon,
} from "./components/icons";
import { ToolGrid } from "./components/ToolGrid";
import { ToolIcon } from "./components/ToolIcon";
import { Workbench } from "./components/Workbench";

/** Real chains: each step's result feeds the next via "Keep working on this result". */
const WORKFLOWS: { title: string; detail: string; steps: string[] }[] = [
  {
    title: "Fit a photo under an upload limit",
    detail:
      "Turn any image into a JPG, then squeeze it under the size a form accepts.",
    steps: ["convert-to-jpg", "compress-image"],
  },
  {
    title: "Prepare images for a website",
    detail:
      "Scale large photos down to the width your page needs, then save them as WebP.",
    steps: ["resize-image", "convert-to-webp"],
  },
  {
    title: "Shrink a screenshot, keep it sharp",
    detail:
      "Resize a big screenshot, then save it as a lossless, optimised PNG.",
    steps: ["resize-image", "convert-to-png"],
  },
];

export default function Home() {
  return (
    <main id="main">
      <section
        aria-labelledby="hero-title"
        className="mx-auto max-w-[1600px] px-4 pt-8 pb-12 sm:px-6 sm:pt-12 sm:pb-16"
      >
        <div className="mx-auto max-w-3xl text-center">
          <h1
            id="hero-title"
            className="text-[2rem] leading-tight font-bold tracking-tight text-balance text-ink sm:text-5xl"
          >
            Every tool you need for your files, in one place.
          </h1>
          <p className="mt-3 text-base leading-relaxed text-pretty text-muted sm:text-lg">
            Convert, compress, merge, split and edit your files in seconds.
            Free, simple and processed privately on your device wherever
            supported.
          </p>
        </div>
        <div className="mx-auto mt-7 max-w-6xl sm:mt-9">
          <Workbench />
        </div>
      </section>

      <section
        id="tools"
        aria-labelledby="tools-title"
        className="scroll-mt-20 border-t border-line"
      >
        <div className="mx-auto max-w-[1600px] px-4 py-14 sm:px-6">
          <div className="mx-auto mb-7 max-w-2xl text-center">
            <h2
              id="tools-title"
              className="text-3xl font-bold tracking-tight text-ink sm:text-4xl"
            >
              All tools
            </h2>
            <p className="mt-2 text-muted">
              Pick a tool to open it, or drop a file above and FileForge will
              suggest the right ones.
            </p>
          </div>
          <ToolGrid />
        </div>
      </section>

      <section
        id="workflows"
        aria-labelledby="workflows-title"
        className="scroll-mt-20 border-t border-line bg-surface"
      >
        <div className="mx-auto max-w-[1600px] px-4 py-14 sm:px-6">
          <div className="mb-7 max-w-2xl">
            <h2
              id="workflows-title"
              className="text-3xl font-bold tracking-tight text-ink sm:text-4xl"
            >
              Workflows
            </h2>
            <p className="mt-2 text-muted">
              Chain tools together. After each step, pick the next tool under{" "}
              <span className="font-medium text-ink">
                Keep working on this result
              </span>
              ; the output becomes the next input, with no re-uploading.
            </p>
          </div>
          <ul className="grid gap-3 md:grid-cols-3">
            {WORKFLOWS.map((w) => {
              const steps = w.steps
                .map((s) => toolBySlug(s))
                .filter((t): t is CatalogTool => Boolean(t));
              return (
                <li
                  key={w.title}
                  className="flex flex-col rounded-xl border border-line bg-paper p-5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {steps.map((t, i) => (
                      <span key={t.slug} className="flex items-center gap-2">
                        {i > 0 && (
                          <ArrowRightIcon size={16} className="text-muted" />
                        )}
                        <span className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface py-1 pr-2.5 pl-1 text-sm font-medium text-ink">
                          <ToolIcon tool={t} size="sm" />
                          {t.name}
                        </span>
                      </span>
                    ))}
                  </div>
                  <h3 className="mt-4 text-lg font-bold tracking-tight text-ink">
                    {w.title}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted">
                    {w.detail}
                  </p>
                  <Link
                    href={`/tools/${steps[0]!.slug}`}
                    className="mt-4 inline-flex items-center gap-1.5 self-start text-sm font-semibold text-ember-text hover:underline hover:underline-offset-4"
                  >
                    Start with {steps[0]!.name} <ArrowRightIcon size={16} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section aria-labelledby="mcp-teaser" className="border-t border-line">
        <div className="mx-auto grid max-w-[1600px] items-center gap-8 px-4 py-14 sm:px-6 lg:grid-cols-2">
          <div>
            <p className="inline-flex rounded-full bg-warn-soft px-2.5 py-0.5 text-xs font-medium text-warn">
              In development
            </p>
            <h2
              id="mcp-teaser"
              className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl"
            >
              Your files. Your favorite AI assistant.
            </h2>
            <p className="mt-3 max-w-xl leading-relaxed text-muted">
              FileForge&apos;s tools are being made available to ChatGPT, Claude
              and other MCP-compatible apps, so you can ask for a conversion
              instead of clicking through one.
            </p>
            <Link
              href="/mcp"
              className="mt-5 inline-flex h-11 items-center gap-2 rounded-xl border border-line-strong bg-surface px-5 text-sm font-semibold text-ink transition-colors hover:border-ink/40"
            >
              About MCP Integrations <ArrowRightIcon size={16} />
            </Link>
          </div>
          <ul className="flex flex-col gap-2" aria-label="Example requests">
            {[
              "Compress this photo to under 200 KB.",
              "Resize these images to 1200 pixels wide.",
              "Convert this PNG to WebP.",
            ].map((c) => (
              <li
                key={c}
                className="rounded-2xl rounded-bl-sm border border-line bg-surface px-4 py-3 text-ink-soft shadow-card"
              >
                “{c}”
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section
        id="privacy"
        aria-label="Privacy"
        className="scroll-mt-20 border-t border-line bg-surface"
      >
        <ul className="mx-auto grid max-w-[1600px] gap-6 px-4 py-10 sm:px-6 md:grid-cols-3">
          {[
            {
              icon: <LockIcon size={20} />,
              title: "Processed on your device",
              body: "Available tools run in your browser. There is no upload server.",
            },
            {
              icon: <ShieldIcon size={20} />,
              title: "No account needed",
              body: "Open a tool and use it. Nothing to sign up for, nothing stored.",
            },
            {
              icon: <CheckIcon size={20} />,
              title: "Checked before download",
              body: "Every result is re-read and verified before you can save it.",
            },
          ].map((p) => (
            <li key={p.title} className="flex gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-ok-soft text-ok">
                {p.icon}
              </span>
              <span>
                <span className="block font-semibold text-ink">{p.title}</span>
                <span className="mt-0.5 block text-sm leading-relaxed text-muted">
                  {p.body}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
