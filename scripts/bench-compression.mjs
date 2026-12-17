// Requires the repository fixtures and Playwright Chromium. Routes are fulfilled in memory.
import { build } from "esbuild";
import { chromium } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
const root = "test-results/compression-after";
mkdirSync(root, { recursive: true });
const files = new Map();
const doc = (name) => readFileSync("tests/fixtures/docs/" + name);
const photo = doc("photo.jpg");
async function fixture(mb) {
  let width = 2200 * Math.sqrt(mb / 5);
  for (let i = 0; i < 8; i++) {
    const b = await sharp(photo)
      .resize(Math.round(width))
      .jpeg({ quality: 99, chromaSubsampling: "4:4:4" })
      .toBuffer();
    const ratio = (mb * 1e6) / b.length;
    if (Math.abs(1 - ratio) < 0.05) return b;
    width *= Math.sqrt(ratio);
  }
  throw Error("Check fixture sizing");
}
for (const mb of [5, 10]) files.set(mb + ".jpeg", await fixture(mb));
files.set(
  "alpha.png",
  await sharp(photo).resize(1800, 1200).ensureAlpha(0.55).png().toBuffer(),
);
files.set("batch.jpeg", photo);
files.set("resume.pdf", readFileSync("tests/fixtures-resume.pdf"));
files.set("scan.pdf", doc("photos-2p.pdf"));
const pdf = await PDFDocument.create();
pdf.setCreationDate(new Date(0));
pdf.setModificationDate(new Date(0));
const jpg = await pdf.embedJpg(photo);
for (let n = 1; n <= 50; n++) {
  const p = pdf.addPage([540, 720]);
  p.drawText("Field observations " + n, { x: 32, y: 640 });
  if (n % 2) p.drawImage(jpg, { x: 32, y: 100, width: 460, height: 320 });
}
files.set("mixed.pdf", Buffer.from(await pdf.save()));
files.set("slides.pptx", doc("deck-a.pptx"));
files.set("report.docx", doc("report-a.docx"));
for (const path of [
  "jpeg/codec/enc/mozjpeg_enc",
  "webp/codec/enc/webp_enc",
  "webp/codec/enc/webp_enc_simd",
  "png/codec/pkg/squoosh_png_bg",
  "oxipng/codec/pkg/squoosh_oxipng_bg",
])
  files.set(
    basename(path) + ".wasm",
    readFileSync("node_modules/@jsquash/" + path + ".wasm"),
  );
for (const file of ["pdf-security.worker.js", "qpdf/qpdf.js", "qpdf/qpdf.wasm"])
  files.set(file, readFileSync("public/" + file));
function instrument() {
  let metrics;
  const send = self.postMessage.bind(self);
  self.postMessage = (message, ...args) =>
    send(
      {
        ...message,
        metrics: { ...metrics, work: performance.now() - metrics.start },
      },
      ...args,
    );
  self.addEventListener(
    "message",
    () =>
      (metrics = {
        start: performance.now(),
        decode: 0,
        encode: 0,
        calls: 0,
        wasm: 0,
      }),
  );
  const bitmap = self.createImageBitmap.bind(self);
  self.createImageBitmap = async (...args) => {
    const start = performance.now();
    const result = await bitmap(...args);
    metrics.decode += performance.now() - start;
    return result;
  };
  for (const name of ["instantiate", "instantiateStreaming"]) {
    const original = WebAssembly[name];
    WebAssembly[name] = async (...args) => {
      const start = performance.now();
      const result = await original(...args);
      metrics.wasm += performance.now() - start;
      return result;
    };
  }
  self.profile = async (fn, args) => {
    const start = performance.now();
    metrics.calls++;
    try {
      return await fn(...args);
    } finally {
      metrics.encode += performance.now() - start;
    }
  };
}
for (const kind of ["processing", "doc", "estimate"]) {
  const bundle = await build({
    entryPoints: ["src/worker/" + kind + ".worker.ts"],
    bundle: true,
    format: "esm",
    platform: "browser",
    write: false,
    banner: { js: "(" + instrument.toString() + ")();" },
    plugins: [
      {
        name: "timings",
        setup(b) {
          b.onLoad({ filter: /[\\/]worker[\\/]codecs.ts$/ }, ({ path }) => ({
            loader: "ts",
            contents:
              readFileSync(path, "utf8").replace(
                "export async function encode(",
                "async function measured(",
              ) +
              "export function encode(...args){return self.profile(measured,args)}",
          }));
        },
      },
    ],
  });
  files.set(kind + ".js", bundle.outputFiles[0].contents);
}
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname.slice(1);
    if (!path)
      return route.fulfill({
        contentType: "text/html",
        body: "<title>Local benchmark</title>",
      });
    if (path.startsWith("out/")) {
      writeFileSync(
        root + "/" + basename(path),
        route.request().postDataBuffer(),
      );
      return route.fulfill({ body: "ok" });
    }
    const body = files.get(path);
    if (!body) return route.abort();
    return route.fulfill({
      body: Buffer.from(body),
      contentType: path.endsWith(".js")
        ? "application/javascript"
        : path.endsWith(".wasm")
          ? "application/wasm"
          : "application/octet-stream",
    });
  });
  await page.goto("http://localhost/");
  const session = await page.context().newCDPSession(page);
  for (const rate of [1, 4]) {
    await session.send("Emulation.setCPUThrottlingRate", { rate });
    for (const [name, target] of Object.entries({
      "batch.jpeg": 130,
      "resume.pdf": 20,
      "mixed.pdf": 110,
      "slides.pptx": 180,
      "report.docx": 60,
      "5.jpeg": 350,
      "10.jpeg": 600,
      "alpha.png": 1900,
      "scan.pdf": 100,
    })) {
      if (process.argv[2] && !name.match(process.argv[2])) continue;
      const rows = await page.evaluate(
        async ({ name, target }) => {
          const kind = name.split(".")[1],
            image = ["jpeg", "png"].includes(kind);
          const bytes = await (await fetch("/" + name)).arrayBuffer();
          const results = [];
          let worker;
          const make = (type) =>
            new Worker("/" + type + ".js", { type: "module" });
          function job(message, transfer = []) {
            return new Promise((resolve, reject) => {
              worker.onerror = (e) => reject(Error(e.message));
              worker.onmessage = ({ data }) => {
                if (data.type === "progress") return;
                if (data.type === "error")
                  return reject(
                    Error(JSON.stringify(data.error ?? data.message)),
                  );
                resolve(data);
              };
              worker.postMessage(message, transfer);
            });
          }
          let last = performance.now(),
            gap = 0;
          const timer = setInterval(() => {
            const now = performance.now();
            gap = Math.max(gap, now - last);
            last = now;
          }, 16);
          try {
            let outputBytes;
            for (const warm of [false, true]) {
              gap = 0;
              const start = performance.now();
              if (!warm) worker = make(image ? "processing" : "doc");
              let calls = 0,
                decode = 0,
                encode = 0,
                work = 0,
                wasm = 0,
                output = 0,
                quality;
              for (let n = 0; n < (name === "batch.jpeg" ? 3 : 1); n++) {
                const copy = bytes.slice(0);
                const data = await job(
                  image
                    ? {
                        type: "run",
                        v: 1,
                        id: "bench",
                        job: {
                          operation: "compress-target",
                          input: { format: kind, bytes: copy, name },
                          params: { targetKB: target },
                        },
                      }
                    : {
                        id: 1,
                        type: "run",
                        op: kind + "-compress",
                        params: { preset: "custom", targetKB: target },
                        inputs: [{ kind, bytes: new Uint8Array(copy), name }],
                      },
                  [copy],
                );
                const m = data.metrics;
                calls += m.calls;
                decode += m.decode;
                encode += m.encode;
                work += m.work;
                wasm += m.wasm;
                const r = data.result;
                outputBytes = image ? r.bytes : r.outputs[0].bytes;
                output += outputBytes.byteLength;
                quality = r.stats?.quality ?? r.facts?.Quality;
              }
              const total = performance.now() - start;
              results.push({
                warm,
                input: bytes.byteLength * (name === "batch.jpeg" ? 3 : 1),
                output,
                quality,
                calls,
                total,
                decode,
                encode,
                wasm,
                overhead: total - work,
                gap,
              });
            }
            await fetch("/out/" + name, { method: "POST", body: outputBytes });
            if (name === "batch.jpeg") {
              worker.terminate();
              worker = make("estimate");
              await job(
                { type: "load", key: name, id: 1, format: kind, bytes },
                [bytes],
              );
              const settings = {
                output: "jpeg",
                quality: 65,
                background: "#ffffff",
                scale: 1,
                target: { bytes: target * 1024, minQuality: 30 },
              };
              for (const type of ["curve", "probe", "probe"]) {
                const { metrics } = await job({
                  type,
                  id: 2,
                  key: name,
                  settings,
                });
                results.push({ type, ms: metrics.work, calls: metrics.calls });
              }
            }
            return results;
          } finally {
            worker?.terminate();
            clearInterval(timer);
          }
        },
        { name, target },
      );
      console.log(
        JSON.stringify({ rate, name, target, rows }, (_, v) =>
          typeof v === "number" ? Math.round(v) : v,
        ),
      );
    }
  }
} finally {
  await browser.close();
}
