import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { realpathSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { isAbsolute, parse } from "node:path";
import { z } from "zod";
import { nativeOps } from "@/core/docs/native";
import { executionSchema } from "@/core/execution";
import { fileName } from "./access";
import { lookup, start } from "./jobs";

const folder = process.argv[2];
if (!folder || !isAbsolute(folder))
  throw Error("Provide an absolute path to a dedicated input directory.");
const root = realpathSync(folder);
if (root === parse(root).root || !statSync(root).isDirectory())
  throw Error("Choose a dedicated folder.");
const files = z.array(fileName).min(1).max(20);
const { step, steps } = executionSchema(nativeOps.map((o) => o.id));
const families = {
  convert: /^convert-|-(?:convert|to-.+)$/,
  compress: /^compress-target$|-compress$/,
  merge: /-merge$/,
  organize: /-organize$/,
  split: /-split$/,
  resize: /^resize$/,
  extract: /-extract-|^pdf-to-text$/,
  remove_background: /^image-background$/,
  protect_pdf: /^pdf-protect$/,
  unlock_pdf: /^pdf-unlock$/,
};
const aliases = new Map(
  Object.entries(families).map(([name, re]) => {
    const ids = nativeOps.map((o) => o.id).filter((id) => re.test(id));
    const id = z.enum(ids);
    return [
      name,
      step.extend({
        files,
        id: ids.length === 1 ? id.default(ids[0]) : id,
        background: z.boolean().default(false),
      }),
    ] as const;
  }),
);
const job = z.strictObject({ id: z.uuid() });
const schemas = {
  discover: z.strictObject({ id: z.string().max(80).optional() }),
  inspect: z.strictObject({ files }),
  run: step.extend({ files, background: z.boolean().default(false) }),
  workflow: z.strictObject({
    files,
    steps,
    background: z.boolean().default(false),
  }),
  status: job,
  cancel: job,
};
const descriptions = {
  discover:
    "List operation IDs or supply id to get its settings schema. Use before run.",
  inspect:
    "Read file formats and byte sizes for named files in the authorized folder.",
  run: "Process files by operation id. Use discover for conversion, compression, resize, metadata, merge, organize, split and extraction settings. Paths are relative to the authorized folder.",
  workflow:
    "Run ordered operations in memory. Each step consumes all previous outputs. Only final files are saved.",
  status: "Check job status and output paths by job id.",
  cancel: "Cancel a running job by job id.",
};
function connect() {
  const server = new Server(
    { name: "fileforge", version: "0.1.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: Object.entries({
      ...schemas,
      capabilities: schemas.discover,
      execute_workflow: schemas.workflow,
      ...Object.fromEntries(aliases),
    }).map(([name, schema]) => ({
      name,
      description:
        descriptions[name as keyof typeof descriptions] ??
        (name === "capabilities"
          ? descriptions.discover
          : name === "execute_workflow"
            ? descriptions.workflow
            : "Local " +
              name +
              ". Use capabilities with the operation ID for parameters."),
      inputSchema: {
        ...z.toJSONSchema(schema, { io: "input" }),
        type: "object" as const,
        additionalProperties: false,
      },
    })),
  }));
  server.setRequestHandler(
    CallToolRequestSchema,
    async ({ params: { name: requested, arguments: args } }, extra) => {
      const alias = aliases.get(requested);
      const name = alias
        ? "run"
        : requested === "capabilities"
          ? "discover"
          : requested === "execute_workflow"
            ? "workflow"
            : requested;
      function reply(data: Record<string, unknown>) {
        return {
          structuredContent: data,
          content: [{ type: "text" as const, text: JSON.stringify(data) }],
          isError: data.state === "failed",
        };
      }
      try {
        const input = alias ? alias.parse(args) : (args ?? {});
        if (JSON.stringify(input).length > 128000) throw Error();
        if (name === "discover") {
          const { id } = schemas.discover.parse(input);
          const operations = nativeOps
            .filter((o) => !id || o.id === id)
            .map(({ params, ...o }) => ({
              ...o,
              ...(id
                ? {
                    params: z.toJSONSchema(params, {
                      io: "input",
                      unrepresentable: "any",
                    }),
                  }
                : {}),
            }));
          return reply({ operations });
        }
        if (name === "status" || name === "cancel")
          return reply(lookup(job.parse(input).id, name === "cancel"));
        if (name === "inspect")
          return reply(
            await start(
              { root, files: schemas.inspect.parse(input).files, steps: [] },
              false,
              extra.signal,
            ),
          );
        if (name === "run" || name === "workflow") {
          const data = schemas[name].parse(input);
          const steps =
            "steps" in data
              ? data.steps
              : [{ id: data.id, params: data.params }];
          return reply(
            await start(
              { root, files: data.files, steps },
              data.background,
              extra.signal,
            ),
          );
        }
      } catch {
        return reply({ state: "failed", code: "INVALID_REQUEST" });
      }
      return reply({ state: "failed", code: "UNKNOWN_TOOL" });
    },
  );
  return server;
}
async function main() {
  if (process.argv[3] !== "--http")
    return connect().connect(new StdioServerTransport());
  const token = process.env.FILEFORGE_TOKEN;
  if (!token || token.length < 32)
    throw Error(
      "Set FILEFORGE_TOKEN to a long random secret (32+ characters).",
    );
  createServer(async (req, res) => {
    if (
      req.url !== "/mcp" ||
      req.headers.host !== "127.0.0.1:8787" ||
      req.headers.origin ||
      req.headers.authorization !== "Bearer " + token
    ) {
      res.writeHead(403).end();
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    try {
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of req) {
        if ((total += chunk.length) > 256000) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString());
      if (Array.isArray(body)) throw Error();
      const server = connect();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on("close", () => void server.close());
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  }).listen(8787, "127.0.0.1");
}
void main();
