/** Run against next start on loopback with native ffmpeg and ffprobe in PATH. */
import { chromium, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

const base = process.argv[2] ?? "http://127.0.0.1:3146";
assert.equal(new URL(base).hostname, "127.0.0.1");
const dir = "test-results/release/media";
mkdirSync(dir, { recursive: true });
async function main() {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const cdp = await browser.newBrowserCDPSession();
    const workers: string[] = [],
      modules: string[] = [];
    async function open(kind: "audio" | "video") {
      const p = await context.newPage();
      p.on("worker", (w) => {
        if (w.url().endsWith("/convert-media.worker.js")) workers.push(kind);
      });
      p.on("request", (r) => {
        if (r.url().endsWith("/ffmpeg-core.wasm")) modules.push(kind);
      });
      p.on("pageerror", (e) => console.log("page error", e.message));
      await p.goto(base + "/tools/" + kind + "-converter");
      await p.locator("html[data-drop-ready]").waitFor({ state: "attached" });
      await p
        .getByTestId("file-input")
        .setInputFiles(
          "tests/fixtures/docs/forge-" +
            (kind === "audio" ? "audio.wav" : "video.mp4"),
        );
      await p.getByLabel("Output format").waitFor();
      return p;
    }
    async function memory(label: string) {
      const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
      if (process.platform === "win32") {
        const ids = processInfo
          .map((p) => p.id)
          .filter((n) => Number.isSafeInteger(n) && n > 0);
        const bytes = execFileSync(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            "(Get-Process -Id " +
              ids.join(",") +
              " -ErrorAction SilentlyContinue | Measure-Object -Property WorkingSet64 -Sum).Sum",
          ],
          { encoding: "utf8", windowsHide: true },
        );
        console.log(
          label,
          "Chromium summed working set MiB",
          Math.round(Number(bytes) / 1048576),
        );
      }
    }
    async function start(p: Page) {
      const t = performance.now();
      await p.getByTestId("run").click();
      return t;
    }
    async function finish(
      p: Page,
      t: number,
      label: string,
      codec: string,
      channels?: number,
    ) {
      await p.getByTestId("result").waitFor({ timeout: 360000 });
      const elapsed = Math.round(performance.now() - t);
      const [download] = await Promise.all([
        p.waitForEvent("download"),
        p.getByTestId("download").click(),
      ]);
      const file = dir + "/" + label + "-" + download.suggestedFilename();
      await download.saveAs(file);
      const result = JSON.parse(
        execFileSync(
          "ffprobe",
          [
            "-v",
            "error",
            "-show_entries",
            "format=duration,size:stream=codec_name,channels,sample_rate",
            "-of",
            "json",
            file,
          ],
          { encoding: "utf8" },
        ),
      );
      assert.ok(Math.abs(Number(result.format.duration) - 2) < 0.35);
      assert.equal(result.streams[0].codec_name, codec);
      if (channels) assert.equal(result.streams[0].channels, channels);
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-xerror",
        "-i",
        file,
        "-f",
        "null",
        "-",
      ]);
      console.log(label, elapsed + " ms", JSON.stringify(result));
      await p.getByTestId("result-adjust").click();
    }
    async function cancel(p: Page) {
      await p.getByTestId("cancel").click();
      await p.getByText(/Cancelled\. Your original files/).waitFor();
      assert.equal(await p.getByTestId("download").count(), 0);
    }
    const a = await open("audio"),
      v = await open("video");
    await v.getByLabel("Output format").selectOption("webm");
    await memory("before");
    await finish(a, await start(a), "cold", "mp3", 2);
    await finish(a, await start(a), "repeat", "mp3", 2);
    await a.getByLabel("Channels").selectOption("1");
    await a.getByLabel("Output format").selectOption("flac");
    await finish(a, await start(a), "warm", "flac", 1);
    assert.deepEqual(workers, ["audio"]);
    assert.deepEqual(modules, ["audio"]);
    await memory("warm");
    // A real competing tab holds the same lock until the queued UI job cancels.
    await v.evaluate(() => {
      void navigator.locks.request(
        "filegpt-media",
        () =>
          new Promise<void>((resolve) =>
            window.addEventListener("release-test-lock", () => resolve(), {
              once: true,
            }),
          ),
      );
    });
    await v.waitForFunction(async () =>
      (await navigator.locks.query()).held?.some(
        (l) => l.name === "filegpt-media",
      ),
    );
    await start(a);
    await v.waitForFunction(async () =>
      (await navigator.locks.query()).pending?.some(
        (l) => l.name === "filegpt-media",
      ),
    );
    await cancel(a);
    await v.evaluate(() =>
      window.dispatchEvent(new Event("release-test-lock")),
    );
    await start(v);
    await v.waitForFunction(async () =>
      (await navigator.locks.query()).held?.some(
        (l) => l.name === "filegpt-media",
      ),
    );
    await cancel(v);
    console.log("queued and active cancellations recovered");
    const video = await start(v);
    const audio = await start(a);
    const overlap = await a.evaluate(() => navigator.locks.query());
    console.log("overlap", overlap);
    assert.equal(
      overlap.held?.filter((l) => l.name === "filegpt-media").length,
      1,
    );
    assert.equal(
      overlap.pending?.filter((l) => l.name === "filegpt-media").length,
      1,
    );
    await Promise.all([
      finish(v, video, "cross-video", "vp8"),
      finish(a, audio, "cross-audio", "flac", 1),
    ]);
    await memory("after jobs");
    console.log("worker starts", workers, "module requests", modules);
    const deadline = Date.now() + 68000;
    while (
      [a, v].some((p) =>
        p.workers().some((w) => w.url().endsWith("/convert-media.worker.js")),
      )
    ) {
      assert(Date.now() < deadline, "idle worker retained");
      await new Promise((r) => setTimeout(r, 1000));
    }
    await memory("after idle");
    console.log("idle workers released");
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
