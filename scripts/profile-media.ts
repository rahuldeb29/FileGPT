/** Production browser benchmark. Start Next on 127.0.0.1:3120 before running. */
import { chromium, type Browser } from "playwright";
import sharp from "sharp";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { cpus, totalmem, platform } from "node:os";

const names = [
  "png",
  "jpeg",
  "convert20",
  "resize50",
  "resize100",
  "background",
  "audio",
] as const;
type Work = (typeof names)[number];
const asks: Record<Work, string> = {
  png: '@"2023-03-28 (6).png" convert it to webp',
  jpeg: "Compress this image to under 5 MB",
  convert20: "Convert all images to WebP",
  resize50: "Resize all images to 320 pixels wide",
  resize100: "Resize all images to 320 pixels wide",
  background: "Remove the background from this image",
  audio: "Convert this audio to MP3",
};
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
// Unlike tests/fixtures/large.jpg (regenerated noise), these inputs are stable across test runs.
function texture(width: number, height: number, seed = 723) {
  const bytes = Buffer.alloc(width * height * 3);
  for (let i = 0; i < bytes.length; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    bytes[i] = seed & 255;
  }
  return sharp(bytes, { raw: { width, height, channels: 3 } });
}
async function inputs(name: Work) {
  const file = (name: string, buffer: Buffer) => ({
    name,
    buffer,
    mimeType: "application/octet-stream",
  });
  if (name === "png")
    return [
      file("2023-03-28 (6).png", await texture(700, 480).png().toBuffer()),
    ];
  if (name === "jpeg")
    return [
      file(
        "photo.jpg",
        await texture(4000, 2800).jpeg({ quality: 90 }).toBuffer(),
      ),
    ];
  if (name === "background")
    return [
      file(
        "bottle.png",
        await sharp(
          Buffer.from(
            '<svg width="600" height="500" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="500" fill="#eee"/><rect x="190" y="135" width="210" height="275" fill="#183765" rx="48"/><rect x="235" y="55" width="120" height="100" fill="#292829" rx="16"/><circle cx="295" cy="278" r="60" fill="#ff642f"/></svg>',
          ),
        )
          .png()
          .toBuffer(),
      ),
    ];
  if (name === "audio")
    return [
      file("audio.wav", readFileSync("tests/fixtures/docs/forge-audio.wav")),
    ];
  const files = [];
  for (
    let i = 0;
    i < (name === "convert20" ? 20 : name === "resize100" ? 100 : 50);
    i++
  )
    files.push(
      file(
        "frame-" + i + ".jpg",
        await texture(480, 360, i + 1)
          .jpeg({ quality: 82 })
          .toBuffer(),
      ),
    );
  return files;
}

async function verify(name: Work, bytes: Buffer) {
  if (name === "audio") {
    const info = JSON.parse(
      execFileSync(
        "ffprobe",
        ["-v", "error", "-show_streams", "-of", "json", "pipe:0"],
        { input: bytes, windowsHide: true, encoding: "utf8" },
      ),
    );
    assert.equal(info.streams[0].codec_name, "mp3");
    const pcm = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-xerror",
        "-i",
        "pipe:0",
        "-ac",
        "1",
        "-ar",
        "44100",
        "-f",
        "s16le",
        "pipe:1",
      ],
      { input: bytes, windowsHide: true },
    );
    assert(Math.abs(pcm.length / 88200 - 2) < 0.15);
    return;
  }
  const image = sharp(bytes);
  const { width, height, format } = await image.metadata();
  const expected = {
    png: [700, 480, "webp"],
    jpeg: [4000, 2800, "jpeg"],
    convert20: [480, 360, "webp"],
    resize50: [320, 240, "jpeg"],
    resize100: [320, 240, "jpeg"],
    background: [600, 500, "png"],
  };
  assert.deepEqual([width, height, format], expected[name]);
  const pixels = await image.raw().toBuffer();
  if (name === "background")
    assert(pixels[3] < 30 && pixels[(250 * 600 + 300) * 4 + 3] > 220);
  if (name === "jpeg") assert(bytes.length < 5 * 1024 * 1024);
}

async function profile(browser: Browser, name: Work, trial: string) {
  const files = await inputs(name);
  console.log(
    JSON.stringify({
      name,
      inputs: files.length,
      bytes: files.reduce((n, f) => n + f.buffer.length, 0),
      sha256: sha(Buffer.concat(files.map((f) => f.buffer))),
    }),
  );
  const page = await browser.newPage();
  const sequential = process.env.JPEG_TRIAL === "sequential";
  if (trial && sequential)
    await page.addInitScript(() => {
      sessionStorage.setItem("filegpt.jpegTrial", "sequential");
    });
  if (trial)
    await page.addInitScript((engine) => {
      sessionStorage.setItem("filegpt.imageTrial", engine);
      sessionStorage.setItem("filegpt.maskTrial", engine);
      const samples: Record<string, number | string | boolean>[] = [];
      Object.assign(window, { samples });
      const seen = new WeakSet<Worker>();
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (
        this: Worker,
        ...args: unknown[]
      ) {
        if (!seen.has(this)) {
          seen.add(this);
          this.addEventListener("message", ({ data }) => {
            if (data?.result?.stats?.profile)
              samples.push(data.result.stats.profile);
            if (data?.outputs && typeof data.rustMask === "boolean")
              samples.push({ rustMask: data.rustMask, ...data.timings });
          });
        }
        return Reflect.apply(send, this, args);
      };
    }, trial);
  const cdp = await browser.newBrowserCDPSession();
  const cpu = async () =>
    new Map(
      (await cdp.send("SystemInfo.getProcessInfo")).processInfo.map((p) => [
        p.id,
        p.cpuTime,
      ]),
    );
  let workers = 0;
  page.on("worker", () => workers++);
  await page.addInitScript(() => {
    localStorage.setItem("forge.mode", "Instant");
    const records: number[] = [];
    Object.assign(window, { records });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) records.push(e.duration);
    }).observe({ type: "longtask" });
  });
  try {
    await page.goto(process.env.PROFILE_URL ?? "http://127.0.0.1:3120/");
    await page.locator("html[data-drop-ready]").waitFor({ state: "attached" });
    console.log({
      trial,
      home: await page.evaluate(() => {
        const resources = performance.getEntriesByType(
          "resource",
        ) as PerformanceResourceTiming[];
        return {
          scripts: resources
            .filter((r) => r.name.includes(".js"))
            .reduce((n, r) => n + r.transferSize, 0),
          wasm: resources.filter((r) => r.name.includes(".wasm")).length,
        };
      }),
    });
    await page.getByTestId("file-input").setInputFiles(files);
    await page
      .getByRole("button", { name: "Reference file", exact: true })
      .waitFor();
    await page
      .getByTestId("doc-file-kind")
      .filter({ hasText: "Checking" })
      .first()
      .waitFor({ state: "hidden" });
    const times = [];
    const field = page.getByTestId("command"),
      downloads = page.getByTestId("assistant-download");
    for (let run = 0; run < 3; run++) {
      if (run) {
        await page
          .getByRole("button", { name: "Undo result", exact: true })
          .click();
        await downloads.first().waitFor({ state: "hidden" });
      }
      await field.fill(asks[name]);
      await page.evaluate(() => {
        (window as unknown as { records: number[] }).records.length = 0;
      });
      const before = await cpu(),
        previous = workers;
      const start = performance.now();
      await field.press("Enter");
      await page
        .locator(
          '[data-testid="job"][data-phase="completed"] [data-testid="assistant-download"], [data-phase="failed"], [data-testid="question"]',
        )
        .first()
        .waitFor({ timeout: 120000 });
      const elapsed = Math.round(performance.now() - start);
      const after = await cpu();
      if (trial && name === "background") {
        const frames = await page.evaluate(() =>
          (
              window as unknown as {
                samples: ({ rustMask: boolean } & Record<string, number | boolean>)[];
              }
          ).samples.splice(0),
        );
        assert.deepEqual(frames.map(f => f.rustMask), [trial === "rust"]);
        for (const stage of ["decode", "preprocess", "inference", "postprocess", "encode", "validate"]) {
          const ms = frames[0]![stage + "Ms"];
          assert(typeof ms === "number" && Number.isFinite(ms) && ms >= 0);
        }
        console.log(JSON.stringify({ trial, run, mask: frames[0] }));
      }
      if (trial && name.startsWith("resize")) {
        const samples = await page.evaluate(() =>
          (
            window as unknown as {
              samples: Record<string, number | string | boolean>[];
            }
          ).samples.splice(0),
        );
        assert.equal(samples.length, files.length);
        assert(
          samples.every(
            (s) =>
              s.engine === (trial === "baseline" ? "canvas" : trial) &&
              s.sequential === sequential,
          ),
          JSON.stringify(samples[0]),
        );
        const totals = Object.fromEntries(
          Object.keys(samples[0]!)
            .filter((k) => k !== "engine")
            .map((k) => [k, samples.reduce((n, s) => n + Number(s[k]), 0)]),
        );
        console.log(
          JSON.stringify({
            trial,
            sequential,
            run,
            totals,
            peakLinearPerInstance: Math.max(
              ...samples.map((s) => Number(s.linear ?? 0)),
            ),
          }),
        );
      }
      const long = await page.evaluate(
        () => (window as unknown as { records: number[] }).records,
      );
      assert.equal(
        await downloads.count(),
        files.length,
        (
          await page
            .locator('[data-testid="job"], [data-testid="question"]')
            .allTextContents()
        )
          .join(" ")
          .slice(0, 400),
      );
      const digests = new Set<string>();
      let size = 0;
      for (const button of await downloads.all()) {
        const [d] = await Promise.all([
          page.waitForEvent("download"),
          button.evaluate((b: HTMLElement) => b.click()),
        ]);
        const bytes = readFileSync(await d.path());
        await verify(name, bytes);
        if (trial && name.startsWith("resize"))
          assert.equal(
            !!(await sharp(bytes).metadata()).isProgressive,
            !sequential,
          );
        digests.add(sha(bytes));
        size += bytes.length;
        await d.delete();
      }
      assert.equal(digests.size, files.length);
      const cpuMs = Math.round(
        1000 *
          [...after].reduce(
            (n, [pid, value]) => n + value - (before.get(pid) ?? 0),
            0,
          ),
      );
      console.log(
        JSON.stringify({
          name,
          run,
          elapsed,
          workers: workers - previous,
          cpuMs,
          blockingMs: long.reduce((n, d) => n + Math.max(0, d - 50), 0),
          size,
          digest: sha(Buffer.from([...digests].sort().join(""))),
        }),
      );
      times.push(elapsed);
    }
    console.log(
      JSON.stringify({ name, medianMs: times.sort((a, b) => a - b)[1] }),
    );
  } finally {
    await page.close();
    await cdp.detach();
  }
}

async function main() {
  const browser = await chromium.launch();
  try {
    console.log(
      JSON.stringify({
        chromium: browser.version(),
        os: platform(),
        cpu: cpus()[0].model,
        threads: cpus().length,
        ram: totalmem(),
        sharp: sharp.versions.sharp,
      }),
    );
    for (const name of names) {
      if (process.argv.length > 2 && !process.argv.slice(2).includes(name))
        continue;
      try {
        for (const trial of (process.env.IMAGE_TRIALS ?? "").split(","))
          await profile(browser, name, trial);
      } catch (e) {
        process.exitCode = 1;
        console.error(name, e);
      }
    }
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  process.exitCode = 1;
  console.error(e);
});
