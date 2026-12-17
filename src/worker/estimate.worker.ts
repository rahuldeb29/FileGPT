/**
 * Compression estimates for images, by real trial encodes with the same codecs the
 * compressor uses (MozJPEG, libwebp, OxiPNG).
 *
 *  - Small outputs are encoded whole: the estimate is the exact size the compressor produces.
 *  - Large outputs are sampled: five full-resolution tiles (centre and quadrants) are encoded,
 *    and bytes per pixel × output pixels + measured container overhead gives the estimate.
 *
 * The decoded image is cached per `key`, so moving a slider never re-decodes the file. Jobs
 * run one at a time; a queued job that has been superseded by a newer one of the same kind
 * is skipped instead of encoded.
 */
import {
  extrapolateFromTiles,
  sampleTiles,
  type CurvePoint,
} from "@/core/compress/estimate";
import { searchTargetSize, searchBudget } from "@/core/compress/targetSize";
import type { ImageFormat } from "@/core/contracts/file";
import { FORMATS } from "@/core/detect/signatures";
import type {
  EstimateRequest,
  EstimateResponse,
  EncodeSettings,
} from "@/lib/estimateProtocol";
import { encode } from "./codecs";

interface Scope {
  postMessage(message: EstimateResponse, transfer?: Transferable[]): void;
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<EstimateRequest>) => void,
  ): void;
}
const scope = self as unknown as Scope;

/** Outputs up to this many pixels are encoded whole (exact sizes). */
const EXACT_PIXELS: Record<ImageFormat, number> = {
  jpeg: 1_000_000,
  webp: 600_000,
  png: 400_000,
};
/** Pixel budget for sampled tiles. */
const SAMPLE_PIXELS: Record<ImageFormat, number> = {
  jpeg: 500_000,
  webp: 400_000,
  png: 250_000,
};
const PREVIEW_SIDE = 480;

let image: { key: string; bmp: ImageBitmap; hasAlpha: boolean } | null = null;
const latest: Record<string, number> = {};
let queue: Promise<void> = Promise.resolve();

function ctx2d(c: OffscreenCanvas) {
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

type Rect = { x: number; y: number; w: number; h: number };

/** Pixels of output rectangle `r` of the image scaled by `scale`. */
function region(
  bmp: ImageBitmap,
  scale: number,
  r: Rect,
  background: string | undefined,
): ImageData {
  const c = new OffscreenCanvas(r.w, r.h);
  const ctx = ctx2d(c);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, r.w, r.h);
  }
  ctx.drawImage(
    bmp,
    r.x / scale,
    r.y / scale,
    r.w / scale,
    r.h / scale,
    0,
    0,
    r.w,
    r.h,
  );
  return ctx.getImageData(0, 0, r.w, r.h);
}

function outSize(bmp: ImageBitmap, scale: number) {
  return {
    width: Math.max(1, Math.round(bmp.width * scale)),
    height: Math.max(1, Math.round(bmp.height * scale)),
  };
}

const encodeSize = async (
  data: ImageData,
  s: EncodeSettings,
  quality: number,
) =>
  (await encode(data, s.output, { quality, optimise: true, effort: s.effort }))
    .byteLength;

/** Bytes for the whole output at one quality: exact when encoded whole, else extrapolated. */
async function measure(
  bmp: ImageBitmap,
  s: EncodeSettings,
  quality: number,
  tiles: Rect[],
  exact: boolean,
  overhead: number,
): Promise<number> {
  const { width, height } = outSize(bmp, s.scale);
  const bg = s.output === "jpeg" ? s.background : undefined;
  if (exact) return encodeSize(region(bmp, s.scale, tiles[0]!, bg), s, quality);
  let bytes = 0;
  let px = 0;
  for (const t of tiles) {
    bytes += await encodeSize(region(bmp, s.scale, t, bg), s, quality);
    px += t.w * t.h;
  }
  // Each tile carries its own header; count it once before scaling the payload up.
  return extrapolateFromTiles(
    bytes - overhead * (tiles.length - 1),
    px,
    width * height,
    overhead,
  );
}

const samples = new Map<string, number>();
async function sample(
  s: EncodeSettings,
  quality: number,
  compute: () => Promise<number>,
) {
  const key = [s.output, s.effort, s.background, s.scale, quality].join("|");
  const cached = samples.get(key);
  if (cached !== undefined) return cached;
  const bytes = await compute();
  if (samples.size >= 64) samples.delete(samples.keys().next().value!);
  samples.set(key, bytes);
  return bytes;
}

async function overheadFor(s: EncodeSettings, quality: number) {
  const tiny = new ImageData(8, 8);
  tiny.data.fill(128);
  return encodeSize(tiny, s, quality);
}

function plan(bmp: ImageBitmap, s: EncodeSettings) {
  const { width, height } = outSize(bmp, s.scale);
  const exact = width * height <= EXACT_PIXELS[s.output];
  const tiles = exact
    ? [{ x: 0, y: 0, w: width, h: height }]
    : sampleTiles(width, height, SAMPLE_PIXELS[s.output]);
  return { width, height, exact, tiles };
}

function detectAlpha(bmp: ImageBitmap): boolean {
  const w = Math.min(bmp.width, 256);
  const h = Math.min(bmp.height, 256);
  const ctx = ctx2d(new OffscreenCanvas(w, h));
  ctx.drawImage(bmp, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4) if (d[i]! < 255) return true;
  return false;
}

async function handle(msg: EstimateRequest): Promise<void> {
  const { id } = msg;
  if (msg.type === "load") {
    samples.clear();
    image?.bmp.close();
    image = null;
    const bmp = await createImageBitmap(
      new Blob([msg.bytes], { type: FORMATS[msg.format].mime }),
    );
    image = { key: msg.key, bmp, hasAlpha: detectAlpha(bmp) };
    scope.postMessage({
      type: "loaded",
      id,
      width: bmp.width,
      height: bmp.height,
      hasAlpha: image.hasAlpha,
    });
    return;
  }
  if (latest[msg.type] !== id) {
    scope.postMessage({ type: "skipped", id });
    return;
  }
  if (!image || image.key !== msg.key) throw new Error("Image not loaded.");
  const { bmp } = image;
  const s = msg.settings;
  const p = plan(bmp, s);
  const size = (q: number) =>
    sample(s, q, async () =>
      measure(
        bmp,
        s,
        q,
        p.tiles,
        p.exact,
        p.exact ? 0 : await overheadFor(s, q),
      ),
    );

  if (msg.type === "curve") {
    const qualities = s.output === "png" ? [100] : [10, 30, 55, 75, 95];
    const points: CurvePoint[] = [];
    for (const q of qualities) {
      if (latest.curve !== id) {
        scope.postMessage({ type: "skipped", id });
        return;
      }
      points.push({ q, bytes: await size(q) });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    scope.postMessage({
      type: "curve",
      id,
      points,
      exact: p.exact,
      width: p.width,
      height: p.height,
    });
    return;
  }

  // probe: one quality, plus a 1:1 crop preview from the centre of the output.
  let quality = s.quality;
  let bytes: number;
  if (s.target && s.output !== "png" && p.exact) {
    // Small enough to run the compressor's own search: the answer is what Compress produces.
    const whole = region(
      bmp,
      s.scale,
      p.tiles[0]!,
      s.output === "jpeg" ? s.background : undefined,
    );
    const r = await searchTargetSize(
      async (q) => {
        const length = await sample(s, q, () => encodeSize(whole, s, q));
        return { bytes: new ArrayBuffer(0), size: length };
      },
      {
        targetBytes: s.target.bytes,
        ...searchBudget(
          s.target.bytes,
          bmp.width * bmp.height * s.scale * s.scale,
          s.target.minQuality,
          s.effort,
        ),
        lossy: true,
        allowResize: false,
        minQuality: s.target.minQuality,
        maxQuality: Math.max(s.target.minQuality, 95),
      },
    );
    quality = r.ok ? r.quality : s.target.minQuality;
    bytes = r.ok ? r.size : r.closest.size;
  } else {
    bytes = await size(quality);
    // Sampled target estimate: the curve is interpolated, so verify and step down if needed.
    for (
      let i = 0;
      s.target && s.output !== "png" && bytes > s.target.bytes && i < 2;
      i++
    ) {
      if (quality <= s.target.minQuality) break;
      quality = Math.max(
        s.target.minQuality,
        quality - Math.ceil(30 * Math.log(bytes / s.target.bytes)),
      );
      bytes = await size(quality);
    }
  }
  const cw = Math.min(PREVIEW_SIDE, p.width);
  const ch = Math.min(PREVIEW_SIDE, p.height);
  const crop = {
    x: Math.round((p.width - cw) / 2),
    y: Math.round((p.height - ch) / 2),
    w: cw,
    h: ch,
  };
  const bg = s.output === "jpeg" ? s.background : undefined;
  const after = await encode(region(bmp, s.scale, crop, bg), s.output, {
    quality,
    effort: s.effort,
    optimise: false,
  });
  // The "before" crop is the same area of the original, at the original resolution.
  const before = await encode(
    region(
      bmp,
      1,
      {
        x: Math.round(crop.x / s.scale),
        y: Math.round(crop.y / s.scale),
        w: Math.max(1, Math.min(bmp.width, Math.round(crop.w / s.scale))),
        h: Math.max(1, Math.min(bmp.height, Math.round(crop.h / s.scale))),
      },
      undefined,
    ),
    "png",
    { optimise: false },
  );
  scope.postMessage(
    {
      type: "probe",
      id,
      bytes,
      exact: p.exact,
      width: p.width,
      height: p.height,
      quality,
      preview: { before, after, mime: FORMATS[s.output].mime },
    },
    [before, after],
  );
}

scope.addEventListener("message", (event) => {
  const msg = event.data;
  if (msg.type !== "load") latest[msg.type] = msg.id;
  queue = queue.then(() =>
    handle(msg).catch((err: unknown) =>
      scope.postMessage({
        type: "error",
        id: msg.id,
        message: err instanceof Error ? err.message : String(err),
      }),
    ),
  );
});
