// Compare at fixed settings, then measure distortion against the same decoded RGB crop.
import sharp from "sharp";
import { chromium } from "@playwright/test";
import { performance } from "node:perf_hooks";
const source = await sharp("tests/fixtures/docs/photo.jpg")
  .resize(768, 512)
  .removeAlpha()
  .raw()
  .toBuffer();
const raw = { width: 768, height: 512, channels: 3 };
function report(codec, ms, bytes, rgb) {
  let sum = 0;
  for (let i = 0; i < source.length; i++) sum += (source[i] - rgb[i]) ** 2;
  console.log(
    codec,
    Math.round(ms),
    bytes,
    sum
      ? (10 * Math.log10((255 ** 2 * source.length) / sum)).toFixed(2)
      : "lossless",
  );
}
for (const [codec, format, options] of [
  ["sharp JPEG", "jpeg", { quality: 80 }],
  ["MozJPEG", "jpeg", { quality: 80, mozjpeg: true }],
  ["libwebp", "webp", { quality: 80 }],
  ["AVIF / AOM", "avif", { quality: 80, effort: 3 }],
  ["libimagequant", "png", { palette: true, quality: 80 }],
  ["PNG", "png", { compressionLevel: 9 }],
]) {
  const image = sharp(source, { raw }).toFormat(format, options);
  const t = performance.now();
  const data = await image.toBuffer();
  const ms = performance.now() - t;
  report(
    codec,
    ms,
    data.length,
    await sharp(data).removeAlpha().raw().toBuffer(),
  );
}
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route("**/*", (route) =>
    route.fulfill(
      route.request().url().endsWith("rgb")
        ? { body: source }
        : { contentType: "text/html", body: "<title>codec</title>" },
    ),
  );
  await page.goto("http://localhost/");
  for (const format of ["jpeg", "webp", "png"]) {
    const result = await page.evaluate(async (format) => {
      const src = new Uint8Array(await (await fetch("/rgb")).arrayBuffer());
      const canvas = new OffscreenCanvas(768, 512),
        ctx = canvas.getContext("2d");
      const img = ctx.createImageData(768, 512);
      for (let i = 0; i < src.length; i += 3)
        img.data.set([src[i], src[i + 1], src[i + 2], 255], (i / 3) * 4);
      ctx.putImageData(img, 0, 0);
      const t = performance.now();
      const blob = await canvas.convertToBlob({
        type: "image/" + format,
        quality: 0.8,
      });
      const ms = performance.now() - t;
      const bmp = await createImageBitmap(blob);
      ctx.drawImage(bmp, 0, 0);
      bmp.close();
      const rgb = ctx.getImageData(0, 0, 768, 512).data;
      let sum = 0;
      for (let i = 0; i < src.length; i++)
        sum += (src[i] - rgb[i + Math.floor(i / 3)]) ** 2;
      return [
        Math.round(ms),
        blob.size,
        sum
          ? (10 * Math.log10((255 ** 2 * src.length) / sum)).toFixed(2)
          : "lossless",
      ];
    }, format);
    console.log("Chromium " + format, ...result);
  }
} finally {
  await browser.close();
}
