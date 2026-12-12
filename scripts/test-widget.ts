import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { chromium } from "@playwright/test";
import { serveWidget } from "../mcp/widget";
import assert from "node:assert/strict";
import sharp from "sharp";
async function test() {
  const server = serveWidget();
  const client = new Client({ name: "widget-test", version: "1" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL("http://127.0.0.1:8788/mcp")),
    );
    const tools = await client.listTools();
    assert.deepEqual(
      tools.tools.map((t) => t.name),
      ["open_image_studio"],
    );
    const result = await client.callTool({
      name: "open_image_studio",
      arguments: {},
    });
    assert.ok(!result.isError);
    const { contents } = await client.readResource({
      uri: "ui://fileforge/image-studio.html",
    });
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      page.on("pageerror", (e) => console.log(e.message));
      page.setDefaultTimeout(90000);
      assert.ok("text" in contents[0]);
      await page.setContent(contents[0].text);
      await page
        .locator("input[type=file]")
        .setInputFiles("tests/fixtures/docs/photo.jpg");
      await page.getByRole("spinbutton").fill("120");

      await page.getByRole("button", { name: "Convert image" }).click();
      await page.locator("p[role]").filter({ hasText: /./ }).waitFor();
      console.log(await page.locator("p[role]").textContent());
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("link").click(),
      ]);
      const meta = await sharp(await download.path()).metadata();
      assert.equal(meta.width, 120);
      assert.equal(meta.format, "png");
      console.log("Widget HTTP, resource and PNG download passed");
    } finally {
      await browser.close();
    }
  } finally {
    await client.close();
    server.close();
  }
}
void test();
