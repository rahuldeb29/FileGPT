import { MCPIntegrationCard } from "../components/MCPIntegrationCard";
import { McpManifest } from "../components/McpManifest";
export const metadata = { title: "MCP Integrations — FileForge" };
const args = [
  "/absolute/path/to/FileForge/mcp/launch.cjs",
  "/absolute/path/to/inbox",
];
const command = 'node "' + args.join('" "') + '"';
const config = { command: "node", args };
export default function McpPage() {
  return (
    <main id="main" className="mx-auto max-w-5xl space-y-8 px-4 py-12 text-ink">
      <header className="mx-auto max-w-3xl text-center">
        <p className="text-sm font-semibold text-ember-text">
          MCP Integrations · Local preview
        </p>
        <h1 className="my-4 text-4xl font-bold tracking-tight sm:text-5xl">
          Your files. Your favorite AI assistant.
        </h1>
        <p className="leading-relaxed text-muted">
          Give your assistant access to a dedicated folder. FileForge processes
          files on your machine and returns file names, sizes and relative
          output paths to the client.
        </p>
      </header>
      <section className="rounded-2xl border border-line bg-paper p-6">
        <h2 className="text-xl font-semibold">Prepare your workspace</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-muted">
          <li>
            Install Node.js 22.18 or newer and run <code>npm ci</code> in the
            FileForge repository, including development dependencies.
          </li>
          <li>
            Create an inbox with only the files you want to share. The client
            can process every regular file there. Subfolders and links are
            excluded.
          </li>
          <li>
            Replace both paths below with absolute paths. On Windows use forward
            slashes such as <code>C:/Files/Inbox</code>. Restart your client
            after setup.
          </li>
        </ol>
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <MCPIntegrationCard
          name="Codex"
          detail="Run in your terminal. Check registration with codex mcp get fileforge."
          config={"codex mcp add fileforge -- " + command}
        />
        <MCPIntegrationCard
          name="Claude Code"
          detail="Run in the desired project. Check /mcp in Claude Code. Client verification pending."
          config={"claude mcp add --transport stdio fileforge -- " + command}
        />
        <MCPIntegrationCard
          name="Claude Desktop"
          detail="Open Settings → Developer → Edit Config. Merge this entry into claude_desktop_config.json. Client verification pending."
          config={JSON.stringify(
            { mcpServers: { fileforge: config } },
            null,
            2,
          )}
        />
        <MCPIntegrationCard
          name="Other compatible clients"
          detail="Choose stdio. Use these command and argument fields in the client’s local server configuration."
          config={JSON.stringify(config, null, 2)}
        />
      </div>
      <section className="space-y-3">
        <h2 className="text-2xl font-bold">Try a local job</h2>
        <p>
          “Inspect photo.jpg, then use compress-target to save a copy under 200
          KB.”
        </p>
        <p>
          “Merge first.pdf and second.pdf in that order and give me the result
          path.”
        </p>
        <McpManifest />
        <p className="text-sm text-muted">
          Call capabilities with an operation ID for settings. Use convert,
          compress, merge, organize, split, resize, extract, remove_background,
          protect_pdf or unlock_pdf with relative filenames. Supply the operation
          ID when a tool supports several formats. Use execute_workflow to chain
          up to eight operations. For background jobs, use
          status or cancel with the returned ID.
        </p>
      </section>
      <section className="rounded-2xl border border-line p-6">
        <h2 className="text-xl font-bold">ChatGPT · In development</h2>
        <p className="mt-2 leading-relaxed text-muted">
          Run <code>npm run mcp:widget</code> to serve the image picker at{" "}
          <code>http://127.0.0.1:8788/mcp</code>. Connect through a configured
          Secure MCP Tunnel or HTTPS endpoint in developer mode. Ask to open
          Image Studio, then choose your image in the panel. This prototype has
          no inbox or conversation attachment access. Public directory
          distribution requires review.
        </p>
        <a
          className="mt-3 inline-block font-semibold text-ember-text underline"
          href="https://developers.openai.com/apps-sdk/deploy/connect-chatgpt/"
        >
          Read the ChatGPT connection guide
        </a>
      </section>
      <section>
        <h2 className="text-xl font-bold">Connection troubleshooting</h2>
        <p className="mt-2 leading-relaxed text-muted">
          If startup fails, use the full path to Node and check that both paths
          exist. For file errors, supply a plain file name and check the 50 MiB
          total limit. Results appear in a new FileForge folder inside the
          inbox. Run <code>npm run test:mcp</code> from the repository to test
          both transports.
        </p>
      </section>
    </main>
  );
}
