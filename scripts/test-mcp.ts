import assert from "node:assert/strict";
import { mkdtemp, copyFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";

async function test(http: boolean) {
  const root = await mkdtemp(join(tmpdir(), "forge-"));
  const client = new Client({ name: "fileforge-test", version: "1" });
  const args = [resolve("mcp/launch.cjs"), root];
  const token = randomUUID();
  const child = http
    ? spawn(process.execPath, [...args, "--http"], {
        env: { ...process.env, FILEFORGE_TOKEN: token },
        stdio: "inherit",
      })
    : undefined;
  try {
    for (const file of [
      "text-3p.pdf",
      "text-5p.pdf",
      "photo.jpg",
      "people.csv",
      "deck-a.pptx",
    ])
      await copyFile(join("tests/fixtures/docs", file), join(root, file));
    const url = new URL("http://127.0.0.1:8787/mcp");
    if (http) {
      let response;
      for (let i = 0; i < 100 && !response; i++) {
        await new Promise((r) => setTimeout(r, 100));
        response = await fetch(url).catch(() => undefined);
      }
      assert.equal(response?.status, 403);
    }
    await client.connect(
      http
        ? new StreamableHTTPClientTransport(url, {
            requestInit: { headers: { Authorization: "Bearer " + token } },
          })
        : new StdioClientTransport({
            command: process.execPath,
            args,
            cwd: tmpdir(),
          }),
    );
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const name of [
      "inspect",
      "capabilities",
      "convert",
      "compress",
      "merge",
      "organize",
      "split",
      "resize",
      "extract",
      "remove_background",
      "protect_pdf",
      "unlock_pdf",
      "execute_workflow",
    ])
      assert.ok(names.includes(name), name);
    async function call(
      name: string,
      input: Record<string, unknown>,
      error = false,
    ) {
      const res = await client.callTool({ name, arguments: input });
      assert.equal(
        !!res.isError,
        error,
        JSON.stringify(res.content).slice(0, 250),
      );
      return res.structuredContent as {
        files: { path: string }[];
        operations: unknown[];
        state: string;
        id: string;
        inspection: { kind: string }[];
      };
    }
    assert.ok((await call("capabilities", {})).operations.length > 40);
    assert.equal(
      (await call("discover", { id: "pdf-merge" })).operations.length,
      1,
    );
    await call("inspect", { files: ["../outside.pdf"] }, true);
    await call(
      "run",
      { files: ["photo.jpg"], id: "resize", params: { width: 2, bogus: true } },
      true,
    );
    assert.equal(
      (await call("inspect", { files: ["photo.jpg"] })).inspection[0].kind,
      "jpeg",
    );
    const output = async (result: Awaited<ReturnType<typeof call>>) =>
      readFile(join(root, result.files[0].path));
    const picture = unzipSync(
      await output(
        await call("run", {
          id: "pptx-image",
          files: ["deck-a.pptx", "photo.jpg"],
          params: { slide: 3 },
        }),
      ),
    );
    assert.match(
      strFromU8(picture["ppt/slides/slide3.xml"]),
      /FileForge picture/,
    );
    const original = await readFile(join(root, "photo.jpg"));
    assert.ok(Object.values(picture).some((entry) => original.equals(entry)));
    const merged = await output(
      await call("merge", {
        files: ["text-3p.pdf", "text-5p.pdf"],
        id: "pdf-merge",
      }),
    );
    assert.equal((await PDFDocument.load(merged)).getPageCount(), 8);
    if (!http) {
      const slides = await output(
        await call("convert", { id: "pptx-to-pdf", files: ["deck-a.pptx"] }),
      );
      assert.equal((await PDFDocument.load(slides)).getPageCount(), 4);
      const organized = await output(
        await call("run", {
          id: "pdf-organize",
          files: ["text-3p.pdf"],
          params: { plan: [{ file: 0, page: 1, rotate: 90 }] },
        }),
      );
      const doc = await PDFDocument.load(organized);
      assert.equal(doc.getPageCount(), 1);
      assert.equal(doc.getPage(0).getRotation().angle, 90);
      const text = await output(
        await call("run", {
          id: "pdf-to-text",
          files: ["text-3p.pdf"],
          params: { pages: "2" },
        }),
      );
      assert.match(text.toString(), /quick brown fox/);
      const plain = await output(
        await call("workflow", {
          files: ["text-3p.pdf"],
          steps: [
            { id: "pdf-protect", params: { password: "SamplePass!" } },
            { id: "pdf-unlock", params: { password: "SamplePass!" } },
          ],
        }),
      );
      assert.equal((await PDFDocument.load(plain)).getPageCount(), 3);
    }
    const img = await output(
      await call("workflow", {
        files: ["photo.jpg"],
        steps: [
          { id: "resize", params: { width: 160 } },
          { id: "compress-target", params: { targetKB: 12 } },
        ],
      }),
    );
    assert.ok(img.length <= 12288);
    assert.ok((await sharp(img).metadata()).width <= 160);
    const pending = await call("run", {
      files: ["photo.jpg"],
      id: "convert-png",
      background: true,
    });
    await call("cancel", { id: pending.id });
    assert.equal((await call("status", { id: pending.id })).state, "cancelled");
    console.log(http ? "HTTP passed" : "stdio passed");
  } finally {
    await client.close();
    child?.kill();
    await rm(root, { recursive: true, force: true });
  }
}
test(false)
  .then(() => test(true))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
