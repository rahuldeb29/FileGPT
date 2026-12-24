import { MCPIntegrationCard } from "../components/MCPIntegrationCard";
import { McpManifest } from "../components/McpManifest";
export const metadata = { title: "MCP Integrations — FileGPT" };
const args = [
  "/absolute/path/to/FileForge/mcp/launch.cjs",
  "/absolute/path/to/inbox",
];
const command = 'node "' + args.join('" "') + '"';
const config = { command: "node", args };
export default function McpPage() {
  return (
    <main id="main" className="guide">
      <header>
        <h1>Your files. Your favorite AI assistant.</h1>
        <p>
          Give your assistant access to a dedicated folder. FileGPT processes
          files on your machine and returns file names, sizes and relative
          output paths to the client.
        </p>
      </header>
      <section>
        <h2>Prepare your workspace</h2>
        <ol>
          <li>
            Install Node.js 22.18 or newer and run <code>npm ci</code> in the
            FileGPT repository, including development dependencies.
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
      <div className="grouped mt-6">
        <MCPIntegrationCard
          name="Codex"
          detail="Run in your terminal. Check registration with codex mcp get filegpt."
          config={"codex mcp add filegpt -- " + command}
        />
        <MCPIntegrationCard
          name="Claude Code"
          detail="Run in the desired project. Check /mcp in Claude Code. Client verification pending."
          config={"claude mcp add --transport stdio filegpt -- " + command}
        />
        <MCPIntegrationCard
          name="Claude Desktop"
          detail="Open Settings → Developer → Edit Config. Merge this entry into claude_desktop_config.json. Client verification pending."
          config={JSON.stringify({ mcpServers: { filegpt: config } }, null, 2)}
        />
        <MCPIntegrationCard
          name="Other compatible clients"
          detail="Choose stdio. Use these command and argument fields in the client’s local server configuration."
          config={JSON.stringify(config, null, 2)}
        />
      </div>
      <section>
        <h2>Try a local job</h2>
        <p>
          “Inspect photo.jpg, then use compress-target to save a copy under 200
          KB.”
        </p>
        <p>
          “Merge first.pdf and second.pdf in that order and give me the result
          path.”
        </p>
        <div className="mt-4">
          <McpManifest />
        </div>
        <p>
          Call capabilities with an operation ID for settings. Use convert,
          compress, merge, organize, split, resize, extract, remove_background,
          protect_pdf or unlock_pdf with relative filenames. Supply the
          operation ID when a tool supports several formats. Use
          execute_workflow to chain up to eight operations. For background jobs,
          use status or cancel with the returned ID.
        </p>
      </section>
      <section>
        <h2>ChatGPT · In development</h2>
        <p>
          Run <code>npm run mcp:widget</code> to serve the image picker at{" "}
          <code>http://127.0.0.1:8788/mcp</code>. Connect through a configured
          Secure MCP Tunnel or HTTPS endpoint in developer mode. Ask to open
          Image Studio, then choose your image in the panel. This prototype has
          no inbox or conversation attachment access. Public directory
          distribution requires review.
        </p>
        <a
          className="mt-3 inline-block"
          href="https://developers.openai.com/apps-sdk/deploy/connect-chatgpt/"
        >
          Read the ChatGPT connection guide
        </a>
      </section>
      <section>
        <h2>Connection troubleshooting</h2>
        <p>
          If startup fails, use the full path to Node and check that both paths
          exist. For file errors, supply a plain file name and check the 50 MiB
          total limit. Results appear in a new FileGPT folder inside the inbox.
          Run <code>npm run test:mcp</code> from the repository to test both
          transports.
        </p>
      </section>
    </main>
  );
}
