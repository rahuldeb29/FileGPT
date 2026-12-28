import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { hash } from "../../src/worker/rust-image.json";

const path = "/rust/image-" + hash + ".wasm";
async function open(page: Page, trial: string) {
  await page.addInitScript((engine) => {
    localStorage.setItem("forge.mode", "Instant");
    sessionStorage.setItem("filegpt.imageTrial", engine);
    const events: string[] = [];
    Object.assign(window, { events });
    const post = Worker.prototype.postMessage;
    const tracked = new WeakSet<Worker>();
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      if (!tracked.has(this)) {
        this.addEventListener("message", ({ data }) => {
          if (data?.type === "result" && data.result?.stats)
            events.push(data.result.stats.profile?.engine ?? "standard");
        });
        tracked.add(this);
      }
      return Reflect.apply(post, this, args);
    };
  }, trial);
  await page.goto("/");
  await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
  const buffer = await sharp(
    Buffer.from(
      '<svg width="320" height="200"><rect x="80" y="20" width="160" height="160" fill="blue" opacity="0.5"/></svg>',
    ),
  )
    .png()
    .toBuffer();
  await page
    .getByTestId("file-input")
    .setInputFiles({ name: "source.png", mimeType: "image/png", buffer });
  await expect(page.getByTestId("file-dims")).toHaveText("320×200");
  return buffer;
}
async function ask(page: Page, text = "Resize this image to 160x100") {
  const field = page.getByTestId("command");
  await field.fill(text);
  await field.press("Enter");
}
async function download(page: Page, format = "png") {
  const job = page.getByTestId("job");
  await expect(job).toHaveAttribute("data-phase", "completed");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    job.getByTestId("assistant-download").click(),
  ]);
  const bytes = await readFile(await file.path());
  expect(await sharp(bytes).metadata()).toMatchObject({
    width: 160,
    height: 100,
    format,
  });
  const rgba = await sharp(bytes).ensureAlpha().raw().toBuffer();
  expect(rgba[3]).toBe(0);
  expect(Math.abs(rgba[(50 * 160 + 80) * 4 + 3]! - 128)).toBeLessThanOrEqual(2);
}
const engines = (page: Page) =>
  page.evaluate(() => (window as unknown as { events: string[] }).events);
test("lazy Rust resize verifies real pixels, asset headers and byte-exact undo", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith(path)) requests.push(path);
  });
  const original = await open(page, "rust");
  expect(requests).toHaveLength(0);
  const response = page.waitForResponse((r) => r.url().endsWith(path));
  await ask(page);
  await download(page);
  const headers = (await response).headers();
  expect(headers["content-type"]).toContain("application/wasm");
  expect(headers["cache-control"]).toContain("immutable");
  expect(await engines(page)).toEqual(["rust"]);
  await page.getByRole("button", { name: "Undo result" }).click();
  const restored = await page
    .getByRole("img", { name: "Preview of source.png" })
    .evaluate(async (img: HTMLImageElement) =>
      Array.from(new Uint8Array(await (await fetch(img.src)).arrayBuffer())),
    );
  expect(Buffer.from(restored)).toEqual(original);
});
test("missing module keeps alpha and dimensions through Canvas", async ({
  page,
}) => {
  await page.route("**" + path, (r) => r.abort());
  await open(page, "rust");
  await ask(page);
  await download(page);
  expect(await engines(page)).toEqual(["canvas"]);
});
test("abort during module load terminates the lease and permits a fresh result", async ({
  page,
}) => {
  await open(page, "rust");
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    "**" + path,
    async (route) => {
      await hold;
      await route.abort().catch(() => {});
    },
    { times: 1 },
  );
  const request = page.waitForRequest((r) => r.url().endsWith(path));
  try {
    await ask(page);
    await request;
    await page.getByRole("button", { name: "Stop processing" }).click();
    await expect(page.getByTestId("assistant-download")).toHaveCount(0);
  } finally {
    release();
  }
  await ask(page);
  await download(page);
  expect(await engines(page)).toEqual(["rust"]);
});

for (const engine of ["baseline", "rust"]) {
  test(
    engine + " resize and convert preserves transparency",
    async ({ page }) => {
      await open(page, engine);
      const start = Date.now();
      await ask(page, "Resize this image to 160x100 and save it as WebP");
      await expect(page.getByTestId("job")).toHaveAttribute(
        "data-phase",
        "completed",
      );
      console.log(engine, Date.now() - start, "ms");
      await download(page, "webp");
      expect(await engines(page)).toEqual(
        engine === "rust" ? ["rust"] : ["canvas", "standard"],
      );
    },
  );
}
