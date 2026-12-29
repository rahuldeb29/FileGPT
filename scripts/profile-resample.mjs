// Compare pixel kernels separately from lossy encoders and UI. No network.
import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright";
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

const { hash } = JSON.parse(readFileSync("src/worker/rust-image.json"));
const js = (
  await build({
    stdin: {
      contents:
        'export {resizeRust} from "./src/worker/rustImage";export {render} from "./src/worker/codecs"',
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "esm",
    write: false,
  })
).outputFiles[0].contents;
const inputs = {
  photo: await sharp("tests/fixtures/docs/photo.jpg")
    .resize(3000, 2000)
    .png()
    .toBuffer(),
  text: await sharp(
    Buffer.from(
      '<svg width="1000" height="650"><rect width="100%" height="100%" fill="white"/>' +
        Array.from(
          { length: 32 },
          (_, i) =>
            '<text x="20" y="' +
            (20 + i * 19) +
            '" font-size="14">FileGPT 2026 • Invoice 0184 / Sample small text, 100 KB — €12.95</text>',
        ).join("") +
        "</svg>",
    ),
  )
    .png()
    .toBuffer(),
  alpha: await sharp(
    Buffer.from(
      '<svg width="720" height="480"><circle cx="360" cy="240" r="212" fill="#3055ed" fill-opacity="0.7"/></svg>',
    ),
  )
    .png()
    .toBuffer(),
};
const routes = {
  "/": ["text/html", "<title>Pixels</title>"],
  "/module": ["text/javascript", Buffer.from(js)],
  ["/rust/image-" + hash + ".wasm"]: [
    "application/wasm",
    readFileSync("public/rust/image-" + hash + ".wasm"),
  ],
};
for (const [name, input] of Object.entries(inputs))
  routes["/" + name] = ["image/png", input];
const sizes = [
  ["photo", 900, 600],
  ["text", 600, 390],
  ["alpha", 360, 240],
];
for (const [name, w, h] of sizes)
  routes["/ref-" + name] = [
    "application/octet-stream",
    await sharp(inputs[name])
      .resize(w, h, { fit: "fill", kernel: "lanczos3" })
      .ensureAlpha()
      .raw()
      .toBuffer(),
  ];
const channel = process.argv[2] ?? "chromium";
const launch = () =>
  channel === "msedge"
    ? chromium.launch({ channel })
    : { chromium, firefox, webkit }[channel].launch();

// Summed process working sets include shared pages. Samples may miss short peaks.
async function sample(browser) {
  if (process.platform !== "win32" || !["chromium", "msedge"].includes(channel))
    return () => ({});
  const session = await browser.newBrowserCDPSession();
  const ids = (await session.send("SystemInfo.getProcessInfo")).processInfo.map(
    (p) => Number(p.id),
  );
  const proc = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      "$ids=@(" +
        ids.join(",") +
        "); for ($i=0;$i -lt 1200;$i++) { (Get-Process -Id $ids -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum; Start-Sleep -Milliseconds 100 }",
    ],
    { windowsHide: true },
  );
  let data = "";
  proc.stdout.on("data", (chunk) => {
    data += chunk;
  });
  await new Promise((resolve) => proc.stdout.once("data", resolve));
  return (finish = true) => {
    if (finish) proc.kill();
    const values = data.trim().split(/\s+/).map(Number);
    return {
      samples: values.length,
      start: values[0],
      peak: Math.max(...values),
      end: values.at(-1),
    };
  };
}

for (const engine of ["canvas", "reuse", "rust"]) {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.route("**/*", (route) => {
      const entry = routes[new URL(route.request().url()).pathname];
      return entry
        ? route.fulfill({ contentType: entry[0], body: entry[1] })
        : route.abort();
    });
    await page.goto("http://127.0.0.1/");
    const stop = await sample(browser);
    let rows;
    try {
      rows = await page.evaluate(
        async ({ engine, sizes }) => {
          const { render, resizeRust } = await import("/module");
          const rows = [];
          for (const [name, w, h] of sizes) {
            const bitmap = await createImageBitmap(
              await (await fetch("/" + name)).blob(),
            );
            const times = [];
            let result;
            for (let i = 0; i < 5; i++) {
              const t = performance.now();
              result =
                engine === "rust"
                  ? await resizeRust(bitmap, w, h)
                  : {
                      image: render(
                        bitmap,
                        w,
                        h,
                        undefined,
                        engine === "reuse",
                      ),
                    };
              times.push(performance.now() - t);
              if (!result) throw Error("Unexpected kernel fallback: " + name);
              if (i < 4) result.release?.();
            }
            bitmap.close();
            const data = result.image.data;
            const ref = new Uint8Array(
              await (await fetch("/ref-" + name)).arrayBuffer(),
            );
            if (
              data.length !== ref.length ||
              (name === "alpha" &&
                (data[3] !== 0 ||
                  Math.abs(data[4 * (120 * 360 + 180) + 3] - 179) > 2))
            )
              throw Error("Invalid pixels");
            let sum = 0;
            for (let i = 0; i < ref.length; i += 4) {
              for (let c = 0; c < 3; c++)
                sum +=
                  ((ref[i + c] * ref[i + 3] - data[i + c] * data[i + 3]) /
                    255) **
                  2;
              sum += (ref[i + 3] - data[i + 3]) ** 2;
            }
            result.release?.();
            rows.push({
              engine,
              name,
              times,
              metrics: result.metrics,
              rgbaPSNR: 10 * Math.log10((255 ** 2 * data.length) / sum),
            });
          }
          return rows;
        },
        { engine, sizes },
      );
      await page.waitForTimeout(500);
      if (process.argv.includes("--retention")) {
        console.log(engine, "after 500ms", stop(false));
        await page.waitForTimeout(2500);
        console.log(engine, "after 3s", stop(false));
        await page.close();
        await new Promise((resolve) => setTimeout(resolve, 1500));
        console.log(engine, "after page close", stop(false));
      }
    } finally {
      console.log(channel, browser.version(), engine, "workingSet", stop());
    }
    for (const row of rows) console.log(JSON.stringify(row));
  } finally {
    await browser.close();
  }
}
