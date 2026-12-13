import Link from "next/link";
import { HomeWorkspace } from "./components/HomeWorkspace";
import { ToolGrid } from "./components/ToolGrid";

export default function Home() {
  return (
    <main id="main">
      <section
        className="home-studio mx-auto max-w-[1440px] px-4 py-8 sm:px-6 sm:py-10"
        aria-labelledby="hero-title"
      >
        <div className="home-heading mb-6 text-center">
          <h1
            id="hero-title"
            className="text-3xl font-semibold tracking-tight text-balance sm:text-[2.5rem]"
          >
            Your file tools, in one place
          </h1>
          <p className="mt-2 text-sm text-muted sm:text-base">
            Open a file to preview it, choose a tool or tell the Assistant what
            to do.
          </p>
        </div>
        <HomeWorkspace />
      </section>
      <section
        id="tools"
        aria-labelledby="tools-title"
        className="mx-auto max-w-[1440px] scroll-mt-4 border-t border-line px-4 py-7 sm:px-6"
      >
        <h2
          id="tools-title"
          className="mb-5 text-center text-2xl font-semibold tracking-tight"
        >
          All tools
        </h2>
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
