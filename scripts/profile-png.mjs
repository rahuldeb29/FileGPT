// Local, lossless PNG comparison. All browser routes are fulfilled in memory.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { build } from "esbuild";
const root = "node_modules/@jsquash/oxipng/codec/pkg/squoosh_oxipng";
const source = await sharp("tests/fixtures/docs/photo.jpg")
  .resize(768, 512)
  .ensureAlpha()
  .raw()
  .toBuffer();
const wasm = readFileSync(root + "_bg.wasm");
const js = (
  await build({
    stdin: {
      contents: 'export {zlibSync} from "fflate"',
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: "esm",
  })
).outputFiles[0].contents;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const routes = {
    "/": ["text/html", "<title>PNG</title>"],
    "/rgba": ["application/octet-stream", source],
    "/js": ["text/javascript", Buffer.from(js)],
    "/oxi": ["text/javascript", readFileSync(root + ".js")],
    "/wasm": ["application/wasm", wasm],
  };
  await page.route("**/*", (route) => {
    const entry = routes[new URL(route.request().url()).pathname];
    return entry
      ? route.fulfill({ contentType: entry[0], body: entry[1] })
      : route.abort();
  });
  await page.goto("http://127.0.0.1/");
  console.log(browser.version(), { wasm: wasm.length, js: js.length });
  console.log(
    await page
      .evaluate(async () => {
        const w = 768,
          h = 512;
        const pixels = new Uint8ClampedArray(
          await (await fetch("/rgba")).arrayBuffer(),
        );
        const canvas = new OffscreenCanvas(w, h);
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        const rows = [];
        const copy = performance.now();
        const input = new ImageData(pixels, w, h);
        ctx.putImageData(input, 0, 0);
        const copyMs = performance.now() - copy;
        const data = new Uint8Array(pixels.buffer);
        for (const method of ["native", "js6", "js1", "rust"]) {
          let encode;
          const init = performance.now();
          if (method === "rust") {
            const oxi = await import("/oxi");
            await oxi.default("/wasm");
            encode = () => oxi.optimise_raw(pixels, w, h, 1, false, false);
          } else if (method === "native") {
            encode = async () =>
              new Uint8Array(
                await (
                  await canvas.convertToBlob({ type: "image/png" })
                ).arrayBuffer(),
              );
          } else {
            const lib = await import("/js");
            const table = Uint32Array.from({ length: 256 }, (_, c) => {
              for (let k = 0; k < 8; k++)
                c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
              return c;
            });
            encode = () => {
              const stride = w * 4;
              const rows = new Uint8Array((stride + 1) * h);
              for (let i = 0; i < h; i++)
                rows.set(
                  data.subarray(i * stride, (i + 1) * stride),
                  i * (stride + 1) + 1,
                );
              const compressed = lib.zlibSync(rows, {
                level: method === "js1" ? 1 : 6,
              });
              const result = new Uint8Array(57 + compressed.length);
              const view = new DataView(result.buffer);
              result.set([137, 80, 78, 71, 13, 10, 26, 10]);
              let at = 8;
              function chunk(name, payload) {
                view.setUint32(at, payload.length);
                result.set(new TextEncoder().encode(name), at + 4);
                result.set(payload, at + 8);
                let crc = -1;
                for (let i = at + 4; i < at + 8 + payload.length; i++)
                  crc = table[(crc ^ result[i]) & 255] ^ (crc >>> 8);
                view.setUint32(at + 8 + payload.length, ~crc);
                at += payload.length + 12;
              }
              chunk(
                "IHDR",
                Uint8Array.of(
                  0,
                  0,
                  w >> 8,
                  w & 255,
                  0,
                  0,
                  h >> 8,
                  h & 255,
                  8,
                  6,
                  0,
                  0,
                  0,
                ),
              );
              chunk("IDAT", compressed);
              chunk("IEND", new Uint8Array());
              return result;
            };
          }
          const initMs = performance.now() - init;
          const times = [];
          let bytes = 0;
          for (let i = 0; i < 3; i++) {
            const start = performance.now();
            const result = await encode();
            times.push(performance.now() - start);
            bytes = result.length;
            const bitmap = await createImageBitmap(
              new Blob([result], { type: "image/png" }),
            );
            if (bitmap.width !== w || bitmap.height !== h)
              throw Error("Dimensions changed");
            ctx.clearRect(0, 0, w, h);
            ctx.drawImage(bitmap, 0, 0);
            bitmap.close();
            if (
              !ctx
                .getImageData(0, 0, w, h)
                .data.every((v, i) => v === pixels[i])
            )
              throw Error("Pixels changed");
          }
          rows.push({ method, initMs, times, bytes });
        }
        return {
          copyMs,
          rows,
          isolated: crossOriginIsolated,
          gpu: !!(await navigator.gpu?.requestAdapter()),
          simd: WebAssembly.validate(
            new Uint8Array([
              0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0,
              10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
            ]),
          ),
        };
      })
      .then((result) => JSON.stringify(result)),
  );
} finally {
  await browser.close();
}
