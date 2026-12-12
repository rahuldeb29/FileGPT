# FileForge local MCP

Install Node 22.18+ and run `npm ci` in the checkout with dev dependencies. Generate fixtures with `npm run fixtures:docs` and `npm run fixtures:office` if missing. Use `npm run test:mcp` to exercise both transports. See /mcp for copyable configurations.

## Local clients

The named tools are `inspect`, `capabilities`, `convert`, `compress`, `merge`, `organize`, `split`, `resize`, `extract`, `remove_background`, `protect_pdf`, `unlock_pdf` and `execute_workflow`. Use `capabilities` with an operation ID to inspect its parameter schema. Multi-format tools require the ID, for example `merge` with `{"files":["a.pdf","b.pdf"],"id":"pdf-merge"}`. The tool schema limits IDs to that family. Single-operation tools infer the ID. The original generic tools remain available.

SDK clients exercised stdio and authenticated loopback HTTP. MCP Inspector called the merge tool and its output reopened with eight pages. The isolated widget was tested through HTTP and Chromium. This does not establish a live connection in Codex, Claude Code, Claude Desktop or ChatGPT. The widget uses explicit file selection. See the [official ChatGPT file APIs](https://developers.openai.com/plugins/reference) for host file access.

Create an empty, dedicated inbox outside the repository. Copy only authorized files into it. For example, in PowerShell from the repository root, with an existing inbox folder:

```powershell
$launcher = (Resolve-Path mcp/launch.cjs).Path
$inbox = (Resolve-Path "$HOME/FileForgeInbox").Path
codex mcp add fileforge -- node "$launcher" "$inbox"
claude mcp add --transport stdio fileforge -- node "$launcher" "$inbox"
```

Use the command for your client. Claude Desktop can use the following entry in its local configuration after replacing both absolute paths.

```json
{"mcpServers":{"fileforge":{"command":"node","args":["C:/FileForge/mcp/launch.cjs","C:/Files/Inbox"]}}}
```

The entire top level of that folder is granted at launch. Never point it at a shared writable directory or your home directory. Only plain file names are accepted. Links and subdirectories are excluded. File names, operation settings, sizes and output paths pass through the MCP client. For sensitive PDF passwords use the local web tools, since a chat client may retain tool arguments. FileForge does not log credentials.

Call `discover` with no arguments for the runtime list, then with an id for the corresponding schema. Call `inspect` with an array of file names under `files`. Use `run` with one operation or `workflow` with ordered steps:

```json
{"files":["photo.jpg"],"steps":[{"id":"resize","params":{"width":800}},{"id":"compress-target","params":{"targetKB":200}}],"background":true}
```

Use `status` or `cancel` with the returned id. Up to 100 jobs are remembered in memory. Each job runs in a separate Node process, with a two-minute timeout and a 384 MiB V8 old-space limit. That limit excludes native buffers. Two concurrent jobs, eight steps, twenty inputs, 50 MiB per stage and 100 outputs are supported. Each step receives the previous step's outputs. Final files go into a fresh FileForge-UUID folder. Failed writes trigger cleanup. Original files stay unchanged.

## HTTP

For single-user local HTTP testing set FILEFORGE_TOKEN to a random secret of at least 32 characters and run `node mcp/launch.cjs /absolute/inbox --http`. Send bearer-authenticated Streamable HTTP requests to http://127.0.0.1:8787/mcp. Browser origins are rejected. Never expose this folder-backed service publicly. It has one grant and one job store.

## ChatGPT prototype

Run `npm run mcp:widget` for a separate, stateless MCP Apps server at http://127.0.0.1:8788/mcp. Its only tool opens a client-side image picker. It has no directory grant. The browser creates a downloadable file with canvas and a blob URL. No image bytes go to this server. Use `npm run test:widget` with Playwright Chromium installed. Actual host file selection and download permissions still need testing in ChatGPT.

Use the [OpenAI connection guide](https://developers.openai.com/apps-sdk/deploy/connect-chatgpt/) for developer mode, Secure MCP Tunnel or a reachable HTTPS deployment. Directory submission and workspace policies are separate steps. No endpoint has been published.

## Local Office export

Use `convert` with one authorized file and `id` set to `docx-to-pdf`, `pptx-to-pdf` or `xlsx-to-pdf`. For example, send `{"id":"pptx-to-pdf","files":["deck-a.pptx"]}`. Inspect the output before distribution. The same limited-fidelity exporter runs in the browser and in Node. It uses standard Western fonts, simplified graphics and cached spreadsheet values. See [Tool status](../TOOL_STATUS.md#office-to-pdf) for the supported subset.

