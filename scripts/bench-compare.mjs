// Compares two versions of the compression workers in Chromium on the same files.
//   node scripts/bench-compare.mjs <folder with the earlier src> [name filter] [rounds]
// Both versions take turns, so other work on the computer slows them equally. Requests are
// answered from memory. Results are written to .model-cache/bench-compare.json.
// Cases that start with "doc-" need the files made by scripts/pdf-bench-fixtures.py.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const [before, filter, rounds = "2"] = process.argv.slice(2);
if (!before) throw Error("Name the folder with the earlier version.");
const versions = { before, after: "." };
const doc = (name) => readFileSync("tests/fixtures/docs/" + name);
const photo = doc("photo.jpg");
const files = new Map();

/** Different pictures with real photo detail: crops of one photo, some mirrored or recoloured. */
async function pictures(count, width, quality) {
  const { width: w, height: h } = await sharp(photo).metadata();
  return Promise.all(
    Array.from({ length: count }, (_, i) =>
      sharp(photo)
        .extract({
          left: Math.floor((w / 5) * ((i * 3) % 5) * 0.4),
          top: Math.floor((h / 5) * ((i * 2) % 5) * 0.4),
          width: Math.floor(w * 0.6),
          height: Math.floor(h * 0.6),
        })
        .flop(i % 2 === 1)
        .modulate({ hue: i * 25 })
        .resize(width)
        .jpeg({ quality })
        .toBuffer(),
    ),
  );
}
async function sized(mb) {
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
async function album(count) {
  const pdf = await PDFDocument.create();
  for (const [i, bytes] of (await pictures(count, 1800, 93)).entries()) {
    const page = pdf.addPage([595, 842]);
    page.drawText("Site visit, photo " + (i + 1), { x: 40, y: 780 });
    const image = await pdf.embedJpg(bytes);
    page.drawImage(image, {
      x: 40,
      y: 300,
      width: 515,
      height: (515 * image.height) / image.width,
    });
  }
  return Buffer.from(await pdf.save());
}
const cases = {
  "10mb.jpeg": { target: 600, make: () => sized(10) },
  "5mb.jpeg": { target: 350, make: () => sized(5) },
  "tight.jpeg": { target: 120, make: () => sized(5) },
  "large.webp": {
    target: 400,
    make: async () =>
      sharp(await sized(5))
        .webp({ quality: 96 })
        .toBuffer(),
  },
  "alpha.png": {
    target: 1200,
    make: () =>
      sharp(photo).resize(1500, 1000).ensureAlpha(0.55).png().toBuffer(),
  },
  "small.jpeg": { target: 60, make: async () => photo },
  "album.pdf": { target: 1500, make: () => album(12) },
  "resume.pdf": {
    target: 20,
    make: async () => readFileSync("tests/fixtures-resume.pdf"),
  },
};
/** Documents as real programs write them: the presets, and a size that takes some work to reach. */
for (const [name, target] of Object.entries({
  "scan-colour": 700,
  "scan-1bit": 120,
  certificate: 500,
  "photo-report": 1500,
  newsletter: 600,
  screens: 250,
  "large-plan": 700,
}))
  for (const preset of ["lossless", "high", "balanced", "max", "custom"])
    cases[`doc-${name}-${preset}.pdf`] = {
      target,
      params: { preset, ...(preset === "custom" ? { targetKB: target } : {}) },
      make: async () => readFileSync(`.model-cache/pdf-bench/${name}.pdf`),
    };
const chosen = Object.entries(cases).filter(([name]) =>
  filter ? name.match(filter) : !name.startsWith("doc-"),
);
for (const [name, c] of chosen) files.set(name, await c.make());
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
for (const [version, root] of Object.entries(versions))
  for (const kind of ["processing", "doc", "encode"]) {
    const entry = join(root, "src/worker", kind + ".worker.ts");
    if (!existsSync(entry)) continue;
    const { outputFiles } = await build({
      entryPoints: [entry],
      bundle: true,
      format: "esm",
      platform: "browser",
      write: false,
      // The site's bundler rewrites these addresses. Here every version has its own.

      define: { "import.meta.url": "self.location.href" },
      logOverride: { "empty-import-meta": "silent" },
    });
    files.set(
      version + "/" + kind + (kind === "encode" ? ".worker.ts" : ".js"),
      Buffer.from(outputFiles[0].contents),
    );
  }

/** Mean structural similarity of the brightness, in 8 pixel windows at the original size. */
async function ssim(a, b) {
  const { width, height } = await sharp(a).metadata();
  const w = Math.min(width, 1600);
  const h = Math.round((height * w) / width);
  const read = (x) =>
    sharp(x).flatten({ background: "#fff" }).resize(w, h).grayscale().raw();
  const [p, q] = [await read(a).toBuffer(), await read(b).toBuffer()];
  let sum = 0,
    n = 0;
  for (let y = 0; y + 8 <= h; y += 8)
    for (let x = 0; x + 8 <= w; x += 8) {
      let sp = 0,
        sq = 0,
        pp = 0,
        qq = 0,
        pq = 0;
      for (let j = 0; j < 8; j++)
        for (let i = 0; i < 8; i++) {
          const u = p[(y + j) * w + x + i],
            v = q[(y + j) * w + x + i];
          sp += u;
          sq += v;
          pp += u * u;
          qq += v * v;
          pq += u * v;
        }
      const mp = sp / 64,
        mq = sq / 64;
      sum +=
        ((2 * mp * mq + 6.5) * (2 * (pq / 64 - mp * mq) + 58.5)) /
        ((mp * mp + mq * mq + 6.5) *
          (pp / 64 - mp * mp + (qq / 64 - mq * mq) + 58.5));
      n++;
    }
  return sum / n;
}

const outputs = new Map();
const browser = await chromium.launch();
const table = [];
// Seconds of processor time say more than the clock when the computer is busy with other work.
const system = await browser.newBrowserCDPSession();
const used = async () =>
  (await system.send("SystemInfo.getProcessInfo")).processInfo
    .filter((p) => p.type === "renderer")
    .reduce((n, p) => n + p.cpuTime, 0);
try {
  const page = await browser.newPage();
  await page.route("**/*", (route) => {
    const path = decodeURIComponent(
      new URL(route.request().url()).pathname.slice(1),
    );
    if (!path)
      return route.fulfill({
        contentType: "text/html",
        body: "<title>Local benchmark</title>",
      });
    if (path.startsWith("out/")) {
      outputs.set(path.slice(4), route.request().postDataBuffer());
      return route.fulfill({ body: "ok" });
    }
    const body = files.get(path) ?? files.get(basename(path));
    if (!body) return route.abort();
    return route.fulfill({
      body,
      contentType: /\.(js|ts)$/.test(path)
        ? "application/javascript"
        : path.endsWith(".wasm")
          ? "application/wasm"
          : "application/octet-stream",
    });
  });
  await page.goto("http://localhost/");
  for (const [name, { target, params }] of chosen) {
    const runs = { before: [], after: [] };
    for (let round = 0; round < Number(rounds); round++)
      for (const version of round % 2
        ? ["after", "before"]
        : ["before", "after"]) {
        const from = await used();
        const run = await page.evaluate(
          async ({ name, target, params, version }) => {
            const kind = name.split(".")[1];
            const image = kind !== "pdf";
            const bytes = await (await fetch("/" + name)).arrayBuffer();
            const start = performance.now();
            const worker = new Worker(
              `/${version}/${image ? "processing" : "doc"}.js`,
              { type: "module" },
            );
            const message = image
              ? {
                  type: "run",
                  v: 1,
                  id: "bench",
                  job: {
                    operation: "compress-target",
                    input: { format: kind, bytes, name },
                    params: { targetKB: target },
                  },
                }
              : {
                  id: 1,
                  type: "run",
                  op: "pdf-compress",
                  params: params ?? { preset: "custom", targetKB: target },
                  inputs: [{ kind, bytes: new Uint8Array(bytes), name }],
                };
            try {
              const result = await new Promise((resolve, reject) => {
                worker.onerror = (e) => reject(Error(e.message));
                worker.onmessage = ({ data }) => {
                  if (data.type === "progress") return;
                  if (data.type === "error")
                    reject(Error(JSON.stringify(data.error)));
                  else resolve(data.result);
                };
                worker.postMessage(message, [bytes]);
              });
              const ms = performance.now() - start;
              const out = image ? result.bytes : result.outputs[0].bytes;
              await fetch(`/out/${version}/${name}`, {
                method: "POST",
                body: out,
              });
              return {
                ms,
                size: out.byteLength,
                quality: result.stats?.quality ?? result.facts?.Quality,
                encodes: result.stats?.attempts ?? result.facts?.Attempts,
                width: result.width,
              };
            } finally {
              worker.terminate();
            }
          },
          { name, target, params, version },
        );
        runs[version].push({ ...run, cpu: (await used()) - from });
      }
    const row = { name, target: target * 1024, input: files.get(name).length };
    for (const version of ["before", "after"]) {
      const times = runs[version].map((r) => r.ms).sort((a, b) => a - b);
      const last = runs[version].at(-1);
      row[version] = {
        ...last,
        ms: Math.round(times[Math.floor((times.length - 1) / 2)]),
        cpu: Math.round(1000 * Math.min(...runs[version].map((r) => r.cpu))),
        ssim: name.endsWith(".pdf")
          ? undefined
          : Number(
              (
                await ssim(files.get(name), outputs.get(version + "/" + name))
              ).toFixed(4),
            ),
      };
    }
    if (name.endsWith(".pdf")) {
      const saved = (folder, bytes) => {
        const path = join(".model-cache/bench-compare", folder, name);
        mkdirSync(join(path, ".."), { recursive: true });
        writeFileSync(path, bytes);
        return path;
      };
      const scores = execFileSync("python", [
        "scripts/pdf-quality.py",
        saved("original", files.get(name)),
        ...["before", "after"].map((v) =>
          saved(v, outputs.get(v + "/" + name)),
        ),
      ])
        .toString()
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      for (const { from, ...score } of scores) row[from].looks = score;
    }
    table.push(row);
    console.log(JSON.stringify(row));
  }
} finally {
  await browser.close();
}
writeFileSync(
  ".model-cache/bench-compare.json",
  JSON.stringify(table, null, 1),
);
