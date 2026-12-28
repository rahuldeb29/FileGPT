import { chromium } from "playwright";
import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import { readFileSync, existsSync } from "node:fs";

const csv = Buffer.from(
  Array.from(
    { length: 120000 },
    (_, i) => i + ",item " + (i % 127) + "," + ((i * 33) % 607) + "\n",
  ).join(""),
);
const gz = gzipSync(csv);
const manifest = "src/worker/rust-compression.json";
const wasm = existsSync(manifest)
  ? readFileSync(
      "public/rust/compression-" +
        JSON.parse(readFileSync(manifest)).hash +
        ".wasm",
    )
  : null;
const jsBundle = (
  await build({
    stdin: {
      contents: 'export {gunzipSync} from "fflate"',
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "esm",
    write: false,
  })
).outputFiles[0].contents;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const routes = {
    "/": ["text/html", "<title>Archive</title>"],
    "/input": ["application/gzip", gz],
    "/raw": ["text/csv", csv],
    "/js": ["text/javascript", Buffer.from(jsBundle)],
    "/rust": ["application/wasm", wasm],
  };
  await page.route("**/*", (route) => {
    const entry = routes[new URL(route.request().url()).pathname];
    return entry
      ? route.fulfill({ contentType: entry[0], body: entry[1] })
      : route.abort();
  });
  await page.goto("http://127.0.0.1/");
  console.log(browser.version(), gz.length, csv.length);
  console.log(
    await page.evaluate(async (withRust) => {
      const get = async (path) =>
        new Uint8Array(await (await fetch(path)).arrayBuffer());
      const input = await get("/input"),
        raw = await get("/raw");
      const results = [];
      for (const name of withRust
        ? ["fflate", "native", "rust"]
        : ["fflate", "native"]) {
        const start = performance.now();
        const api =
          name === "rust"
            ? (await WebAssembly.instantiateStreaming(fetch("/rust"))).instance
                .exports
            : undefined;
        const js = name === "fflate" ? await import("/js") : undefined;
        const init = performance.now() - start;
        const times = [];
        for (let i = 0; i < 6; i++) {
          const t = performance.now();
          let bytes;
          if (js) bytes = js.gunzipSync(input);
          else if (api) {
            if (api.prepare(input.length)) throw Error("prepare");
            new Uint8Array(
              api.memory.buffer,
              api.input_ptr(),
              input.length,
            ).set(input);
            if (api.execute(2, 0, 6)) throw Error("inflate");
            bytes = new Uint8Array(
              api.memory.buffer,
              api.output_ptr(),
              api.output_len(),
            ).slice();
          } else {
            const stream = new Blob([input])
              .stream()
              .pipeThrough(new DecompressionStream("gzip"));
            bytes = new Uint8Array(await new Response(stream).arrayBuffer());
          }
          times.push(performance.now() - t);
          if (
            bytes.length !== raw.length ||
            !bytes.every((b, j) => raw[j] === b)
          )
            throw Error(name);
        }
        results.push({
          name,
          init,
          times,
          linear: api?.memory.buffer.byteLength,
        });
      }
      return JSON.stringify(results);
    }, !!wasm),
  );
} finally {
  await browser.close();
}
