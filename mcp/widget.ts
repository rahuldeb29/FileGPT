import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

const uri = "ui://fileforge/image-studio.html";
const mimeType = "text/html;profile=mcp-app";
const text = readFileSync(join(__dirname, "widget.html"), "utf8");
export function widget() {
  const server = new McpServer({ name: "fileforge-widget", version: "0.1.0" });
  server.registerResource("Image Studio", uri, { mimeType }, async () => ({
    contents: [
      {
        uri,
        mimeType,
        text,
        _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } },
      },
    ],
  }));
  server.registerTool(
    "open_image_studio",
    {
      description:
        "Open FileForge for local image resizing and conversion. Select a file in the panel.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
      _meta: { ui: { resourceUri: uri }, "openai/outputTemplate": uri },
    },
    async () => ({
      content: [
        {
          type: "text",
          text: "Choose an image in FileForge to process it locally.",
        },
      ],
    }),
  );
  return server;
}
export function serveWidget() {
  return createServer(async (req, res) => {
    if (req.url !== "/mcp" || req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    const server = widget();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => void server.close());
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  }).listen(8788, "127.0.0.1");
}
if (require.main === module) serveWidget();
