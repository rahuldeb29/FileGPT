/**
 * One runner per operation id. Runners receive parsed params (already validated by the
 * registry's zod schema) and a decoded bitmap, and return encoded bytes.
 */
import type { z } from "zod";
import { mosaic } from "@/core/compress/estimate";
import { searchTargetSize, searchBudget } from "@/core/compress/targetSize";
import type { ImageFormat } from "@/core/contracts/file";
import { JobFailure, jobError, type JobStage } from "@/core/contracts/job";
import type { OperationId } from "@/core/contracts/operation";
import { LIMITS, formatBytes } from "@/core/limits";
import {
  computeResize,
  type compressTargetParams,
  type convertJpegParams,
  type convertPngParams,
  type convertWebpParams,
  type resizeParams,
} from "@/core/registry/operations";
import { encode, render, type EncodeOptions } from "./codecs";

export interface RunContext {
  trial?: import("@/core/contracts/job").JobRequest["trial"];
  sequentialJpeg?: boolean;
  profile?: Record<string, number | boolean | string>;
  progress(stage: JobStage, fraction: number, message?: string): void;
}

export interface RunOutput {
  readonly bytes: ArrayBuffer;
  readonly width: number;
  readonly height: number;
  readonly quality?: number;
  readonly attempts?: number;
  readonly downscaled?: boolean;
  /** Set when the output must not exceed a byte budget (validated afterwards). */
  readonly maxBytes?: number;
}

type Runner<P> = (
  bitmap: ImageBitmap,
  params: P,
  output: ImageFormat,
  ctx: RunContext,
) => Promise<RunOutput>;

/** Compare only candidates for the requested format, before target-size
 * selection. A failed trial must never discard a successful standard encode. */
async function encodeCandidate(
  image: ImageData,
  output: ImageFormat,
  options: EncodeOptions,
  ctx: RunContext,
) {
  const standard = await encode(image, output, options);
  if (
    output !== "png" ||
    !options.optimise ||
    ctx.trial !== "rust" ||
    options.effort === "fast"
  )
    return standard;
  try {
    const { comparePng } = await import("./rustStructure");
    return await comparePng(image, standard, ctx.profile);
  } catch {
    if (ctx.profile) ctx.profile.structure = "unavailable";
    return standard;
  }
}

const convertJpeg: Runner<z.output<typeof convertJpegParams>> = async (
  bmp,
  p,
  _o,
  ctx,
) => {
  ctx.progress("resizing", 0.2);
  const img = render(bmp, bmp.width, bmp.height, p.background);
  ctx.progress("encoding", 0.4);
  const bytes = await encode(img, "jpeg", { quality: p.quality });
  return { bytes, width: img.width, height: img.height, quality: p.quality };
};

const convertPng: Runner<z.output<typeof convertPngParams>> = async (
  bmp,
  p,
  _o,
  ctx,
) => {
  ctx.progress("resizing", 0.2);
  const img = render(bmp, bmp.width, bmp.height);
  ctx.progress(p.optimise ? "optimising" : "encoding", 0.4);
  const bytes = await encodeCandidate(
    img,
    "png",
    { optimise: p.optimise },
    ctx,
  );
  return { bytes, width: img.width, height: img.height };
};

const convertWebp: Runner<z.output<typeof convertWebpParams>> = async (
  bmp,
  p,
  _o,
  ctx,
) => {
  ctx.progress("resizing", 0.2);
  const img = render(bmp, bmp.width, bmp.height);
  ctx.progress("encoding", 0.4);
  const bytes = await encode(img, "webp", {
    quality: p.quality,
    lossless: p.lossless,
  });
  return {
    bytes,
    width: img.width,
    height: img.height,
    ...(p.lossless ? {} : { quality: p.quality }),
  };
};

const resize: Runner<z.output<typeof resizeParams>> = async (
  bmp,
  p,
  output,
  ctx,
) => {
  const size = computeResize({ width: bmp.width, height: bmp.height }, p);
  if (size.width * size.height > LIMITS.maxPixels) {
    throw new JobFailure(
      jobError(
        "IMAGE_TOO_LARGE",
        `${size.width}×${size.height} is larger than the ${LIMITS.maxPixels / 1e6} MP limit.`,
      ),
    );
  }
  ctx.progress("resizing", 0.2);
  const background = output === "jpeg" ? p.background : undefined;
  const started = performance.now();
  const rust =
    ctx.trial === "rust"
      ? await import("./rustImage")
          .then((m) => m.resizeRust(bmp, size.width, size.height, background))
          .catch(() => undefined)
      : undefined;
  const img =
    rust?.image ??
    render(bmp, size.width, size.height, background, ctx.trial === "reuse");
  const encoding = performance.now();
  const sequential = output === "jpeg" && ctx.sequentialJpeg === true;
  let bytes: ArrayBuffer;
  try {
    ctx.progress("encoding", 0.5);
    bytes = await encodeCandidate(
      img,
      output,
      {
        quality: p.quality,
        sequential,
        optimise: true,
      },
      ctx,
    );
  } finally {
    rust?.release();
  }
  if (ctx.profile)
    Object.assign(ctx.profile, {
      engine: rust ? "rust" : ctx.trial === "reuse" ? "reuse" : "canvas",
      sequential,
      renderMs: encoding - started,
      encodeMs: performance.now() - encoding,
      ...rust?.metrics,
    });
  return {
    bytes,
    width: size.width,
    height: size.height,
    ...(output === "png" ? {} : { quality: p.quality }),
  };
};

/** Above this size, encoding samples first saves more time than it costs. */
const SAMPLED_PIXELS = 1_500_000;

const compressTarget: Runner<z.output<typeof compressTargetParams>> = async (
  bmp,
  p,
  output,
  ctx,
) => {
  const lossy = output !== "png";
  const background = output === "jpeg" ? p.background : undefined;
  // `scale` is the resolution the user chose; target mode may shrink further from there.
  const base = p.scale / 100;
  const sizeAt = (scale: number) => ({
    width: Math.max(1, Math.round(bmp.width * scale)),
    height: Math.max(1, Math.round(bmp.height * scale)),
  });

  // Re-render pixels only when the scale changes; quality probes reuse them.
  let cached: { scale: number; img: ImageData; release?: () => void } | null =
    null;
  const discard = () => {
    cached?.release?.();
    cached = null;
  };
  const pixelsAt = async (scale: number) => {
    if (cached?.scale !== scale) {
      discard();
      const s = sizeAt(scale);
      // The first, full-resolution pass needs no filter. When a lower
      // resolution is necessary, always sample from the original bitmap.
      const rust =
        ctx.trial === "rust" && scale < 1
          ? await import("./rustImage")
              .then((m) => m.resizeRust(bmp, s.width, s.height, background))
              .catch(() => undefined)
          : undefined;
      cached = {
        scale,
        img: rust?.image ?? render(bmp, s.width, s.height, background),
        release: rust?.release,
      };
      if (ctx.profile) {
        ctx.profile.engine = rust ? "rust" : "canvas";
        ctx.profile.renders = Number(ctx.profile.renders ?? 0) + 1;
        if (rust) {
          ctx.profile.linear = Math.max(
            Number(ctx.profile.linear ?? 0),
            rust.metrics.linear,
          );
          ctx.profile.copiedIn =
            Number(ctx.profile.copiedIn ?? 0) + rust.metrics.copiedIn;
          ctx.profile.copiedOut = 0;
        }
      }
    }
    return cached.img;
  };

  try {
    if (p.mode === "quality") {
      ctx.progress("resizing", 0.2);
      const img = await pixelsAt(base);
      ctx.progress(lossy ? "encoding" : "optimising", 0.4);
      const bytes = await encodeCandidate(
        img,
        output,
        {
          quality: p.quality,
          optimise: true,
          effort: p.effort,
        },
        ctx,
      );
      return {
        bytes,
        width: img.width,
        height: img.height,
        downscaled: base < 1,
        ...(lossy ? { quality: p.quality } : {}),
      };
    }

    const targetBytes = Math.floor((p.targetKB ?? 0) * 1024);
    ctx.progress("encoding", 0.1, "Finding the best quality…");
    const result = await searchTargetSize(
      async (quality, scale) => {
        const bytes = await encodeCandidate(
          await pixelsAt(base * scale),
          output,
          {
            quality,
            optimise: true,
            effort: p.effort,
          },
          ctx,
        );
        return { bytes, size: bytes.byteLength };
      },
      {
        targetBytes,
        ...searchBudget(
          targetBytes,
          bmp.width * bmp.height * base * base,
          p.minQuality,
          p.effort,
        ),
        lossy,
        sampler: async (scale) => {
          const { width, height } = sizeAt(base * scale);
          if (width * height < SAMPLED_PIXELS) return;
          const part = mosaic(await pixelsAt(base * scale), 450_000);
          if (!part) return;
          const image = new ImageData(part.data, part.width, part.height);
          const share = (width * height) / (part.width * part.height);
          return async (quality) =>
            (await encode(image, output, { quality, effort: p.effort }))
              .byteLength * share;
        },
        allowResize: p.allowResize,
        minQuality: p.minQuality,
        maxQuality: Math.max(p.minQuality, 95),
        minScale: Math.min(1, 16 / (base * Math.min(bmp.width, bmp.height))),
        onAttempt: (n, total) =>
          ctx.progress(
            "encoding",
            0.1 + 0.8 * Math.min(1, n / total),
            `Attempt ${n}`,
          ),
      },
    );

    if (!result.ok) {
      const hint = !p.allowResize
        ? "Try a larger target, allow lower quality, or allow FileGPT to reduce the dimensions."
        : lossy
          ? "Try a larger target or allow a lower minimum quality."
          : "PNG is lossless: try JPEG or WebP, or a larger target.";
      throw new JobFailure(
        jobError(
          "TARGET_UNREACHABLE",
          `Couldn't get under ${formatBytes(targetBytes)}. The smallest result was ${formatBytes(result.closest.size)}. ${hint}`,
          {
            closestBytes: result.closest.size,
            targetBytes,
            attempts: result.attempts,
          },
        ),
      );
    }

    const size = sizeAt(base * result.scale);
    return {
      bytes: result.bytes,
      width: size.width,
      height: size.height,
      attempts: result.attempts,
      downscaled: base * result.scale < 1,
      maxBytes: targetBytes,
      ...(lossy ? { quality: result.quality } : {}),
    };
  } finally {
    discard();
  }
};

// Params arrive already parsed by the matching zod schema, so the casts below are sound.
export const RUNNERS: Readonly<Record<OperationId, Runner<never>>> = {
  "convert-jpeg": convertJpeg as Runner<never>,
  "convert-png": convertPng as Runner<never>,
  "convert-webp": convertWebp as Runner<never>,
  resize: resize as Runner<never>,
  "compress-target": compressTarget as Runner<never>,
};
