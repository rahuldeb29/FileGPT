import Link from "next/link";
import { HashLink } from "./HashLink";

/** One quiet row, like a status bar. The directory on the home page lists every tool. */
export function Footer() {
  return (
    <footer className="forge-footer">
      <p>Every tool runs in your browser. Files are never uploaded.</p>
      <nav aria-label="FileGPT">
        <HashLink href="/#tools">All tools</HashLink>
        <HashLink href="/#workflows">Workflows</HashLink>
        <Link href="/assistant">Assistant</Link>
        <Link href="/mcp">MCP Integrations</Link>
        <HashLink href="/#privacy">Privacy</HashLink>
      </nav>
    </footer>
  );
}
