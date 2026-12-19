import Link from "next/link";
import { HomeWorkspace } from "./components/HomeWorkspace";
import { ToolGrid } from "./components/ToolGrid";

export default function Home() {
  return (
    <main id="main">
      <section
        className="home-studio mx-auto max-w-[1440px] px-4 py-5 sm:px-6 sm:py-6"
        aria-labelledby="hero-title"
      >
        <div className="home-heading text-center">
          <h1 id="hero-title" className="font-semibold text-balance">
            Tell your files what to do.
          </h1>
        </div>
        <HomeWorkspace />
      </section>
      <section
        id="tools"
        aria-labelledby="tools-title"
        className="tool-library"
      >
        <ToolGrid />
      </section>
      <div className="mx-auto grid max-w-[1440px] gap-6 border-t border-line px-6 py-9 text-sm leading-relaxed text-muted md:grid-cols-3">
        <section id="workflows">
          <h2 className="mb-2 font-semibold text-ink">Workflows</h2>Combine
          steps in one request. Try &ldquo;Convert to WebP then resize to
          800px&rdquo; in the{" "}
          <Link href="/assistant" className="text-ember-text underline">
            Assistant
          </Link>
          .
        </section>
        <section id="privacy">
          <h2 className="mb-2 font-semibold text-ink">Private by default</h2>
          Browser tools process files on this device. Download results before
          closing or refreshing the tab.
        </section>
        <section id="mcp-teaser">
          <h2 className="mb-2 font-semibold text-ink">MCP integrations</h2>Give
          a compatible assistant access to a dedicated local folder.{" "}
          <Link className="text-ember-text underline" href="/mcp">
            Read the setup guide
          </Link>
          .
        </section>
      </div>
    </main>
  );
}
