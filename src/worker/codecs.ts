/**
 * Pixel I/O for the processing worker.
 *   decode  — createImageBitmap (browser-native, honours EXIF orientation)
 *   render  — OffscreenCanvas resample with stepwise halving for large downscales
 *   encode  — jSquash WASM codecs (MozJPEG, libwebp, OxiPNG / squoosh PNG), lazy-loaded
 */
import type { ImageFormat } from "@/core/contracts/file";
import { JobFailure, jobError } from "@/core/contracts/job";
import { FORMATS } from "@/core/detect/signatures";

export async function decode(
  bytes: ArrayBuffer,
  format: ImageFormat,
): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(
      new Blob([bytes], { type: FORMATS[format].mime }),
    );
  } catch {
    throw new JobFailure(
      jobError(
        "DECODE_FAILED",
        `This ${FORMATS[format].label} couldn't be decoded. The file may be damaged.`,
      ),
    );
  }
}

function context2d(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx)
    throw new JobFailure(
      jobError("INTERNAL", "2D canvas is not available in this browser."),
    );
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

let scratch: OffscreenCanvas | undefined;

/**
 * Resample `source` to exactly width×height and return RGBA pixels.
 * When `background` is given the result is fully opaque (used for JPEG output).
 */
export function render(
  source: ImageBitmap,
  width: number,
  height: number,
  background?: string,
  reuse = false,
): ImageData {
  let current: ImageBitmap | OffscreenCanvas = source;
  let cw = source.width;
  let ch = source.height;

  // Halve repeatedly while still ≥ 2× the target: avoids aliasing from single-pass bilinear.
  while (cw >= width * 2 && ch >= height * 2) {
    const nw = Math.max(width, Math.floor(cw / 2));
    const nh = Math.max(height, Math.floor(ch / 2));
    const step: OffscreenCanvas = new OffscreenCanvas(nw, nh);
    context2d(step).drawImage(current, 0, 0, nw, nh);
    if (current instanceof OffscreenCanvas) current.width = 0;
    current = step;
    cw = nw;
    ch = nh;
  }

  // One bounded worker-local surface. getImageData returns independent bytes.
  const keep = reuse && width * height <= 1_000_000;
  const canvas =
    keep && scratch?.width === width && scratch.height === height
      ? scratch
      : new OffscreenCanvas(width, height);
  const ctx = context2d(canvas);
  if (keep) {
    scratch = canvas;
    ctx.clearRect(0, 0, width, height);
  }
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(current, 0, 0, width, height);
  if (current instanceof OffscreenCanvas) current.width = 0;
  try {
    return ctx.getImageData(0, 0, width, height);
  } finally {
    if (!keep) canvas.width = 0;
  }
}

let oxipngReady: Promise<unknown> | undefined;

export interface EncodeOptions {
  readonly effort?: import("@/core/compress/targetSize").Effort;
  /** 1..100, lossy formats only. */
  readonly quality?: number;
  /** JPEG only: about twice as fast, for a slightly larger file. */
  readonly sequential?: boolean;
  /** WebP only. */
  readonly lossless?: boolean;
  /** PNG only: run OxiPNG. */
  readonly optimise?: boolean;
}

export async function encode(
  image: ImageData,
  format: ImageFormat,
  opts: EncodeOptions = {},
): Promise<ArrayBuffer> {
  try {
    switch (format) {
      case "jpeg": {
        if (opts.effort === "fast") {
          const canvas = new OffscreenCanvas(image.width, image.height);
          context2d(canvas).putImageData(image, 0, 0);
          const blob = await canvas.convertToBlob({
            type: "image/jpeg",
            quality: (opts.quality ?? 85) / 100,
          });
          if (blob.type === "image/jpeg") return blob.arrayBuffer();
        }
        const { default: encodeJpeg } = await import("@jsquash/jpeg/encode");
        return await encodeJpeg(image, {
          quality: opts.quality ?? 85,
          // Searching for the best progressive scans doubles the time for files 0 to 4% smaller.
          ...(opts.sequential ? { progressive: false, baseline: true } : {}),
          ...(opts.effort === "maximum"
            ? { trellis_multipass: true, trellis_loops: 2 }
            : {}),
        });
      }
      case "webp": {
        const { default: encodeWebp } = await import("@jsquash/webp/encode");
        return await encodeWebp(image, {
          quality: opts.quality ?? 82,
          ...(opts.effort === "fast"
            ? { method: 2 }
            : opts.effort === "maximum"
              ? { method: 6 }
              : {}),
          lossless: opts.lossless ? 1 : 0,
        });
      }
      case "png": {
        if (opts.optimise ?? true) {
          // Single-threaded build on purpose: the multi-threaded one (wasm-bindgen-rayon) needs
          // cross-origin isolation and its recursive worker helpers stall the bundler.
          const oxipng =
            await import("@jsquash/oxipng/codec/pkg/squoosh_oxipng.js");
          await (oxipngReady ??= oxipng.default());
          return oxipng
            .optimise_raw(
              image.data,
              image.width,
              image.height,
              opts.effort === "fast" ? 1 : opts.effort === "maximum" ? 3 : 2,
              false,
              false, // Keep RGB under transparent pixels in the supplied RGBA frame.
            )
            .slice().buffer;
        }
        const { default: encodePng } = await import("@jsquash/png/encode");
        return await encodePng(image);
      }
    }
  } catch (err) {
    if (err instanceof JobFailure) throw err;
    const reason = err instanceof Error ? err.message : String(err);
    throw new JobFailure(
      jobError(
        "ENCODE_FAILED",
        `Encoding to ${FORMATS[format].label} failed: ${reason}`,
      ),
    );
  }
}
