import Link from "next/link";
import { HomeWorkspace } from "./components/HomeWorkspace";
import { ToolGrid } from "./components/ToolGrid";

export default function Home() {
  return (
    <main id="main">
      <section className="studio home-studio" aria-labelledby="hero-title">
        <div className="home-heading">
          <h1 id="hero-title">Tell your files what to do.</h1>
          <p>
            Drop in a PDF, photo, document or video, then pick a tool or type
            what you want in plain words.
          </p>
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
      <div className="home-notes">
        <section id="workflows">
          <h2>Workflows</h2>
          <p>
            Combine steps in one request. Try &ldquo;Convert to WebP then resize
            to 800px&rdquo; in the <Link href="/assistant">Assistant</Link>.
          </p>
        </section>
        <section id="privacy">
          <h2>Private by default</h2>
          <p>
            Browser tools process files on this device. Download results before
            closing or refreshing the tab.
          </p>
        </section>
        <section id="mcp-teaser">
          <h2>MCP Integrations</h2>
          <p>
            Give a compatible assistant access to a dedicated local folder.{" "}
            <Link href="/mcp">Read the setup guide</Link>.
          </p>
        </section>
      </div>
    </main>
  );
}
