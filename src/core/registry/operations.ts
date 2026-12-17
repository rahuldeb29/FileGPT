import { z } from "zod";
import { IMAGE_FORMATS, type ImageFormat } from "../contracts/file";
import type { FieldSpec, OperationDefinition } from "../contracts/operation";
import { LIMITS } from "../limits";

const ALL: readonly ImageFormat[] = IMAGE_FORMATS;

const quality = z.number().int().min(1).max(100);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a #rrggbb colour");
const dimension = z.number().int().min(1).max(LIMITS.maxDimension);
const outputChoice = z.enum(["same", "jpeg", "png", "webp"]);

const resolve = (
  choice: z.infer<typeof outputChoice>,
  input: ImageFormat,
): ImageFormat => (choice === "same" ? input : choice);

const qualityField = (showWhen?: FieldSpec["showWhen"]): FieldSpec => ({
  kind: "range",
  name: "quality",
  label: "Quality",
  min: 1,
  max: 100,
  help: "Higher keeps more detail; lower makes smaller files.",
  ...(showWhen ? { showWhen } : {}),
});

const backgroundField = (showWhen?: FieldSpec["showWhen"]): FieldSpec => ({
  kind: "color",
  name: "background",
  label: "Background for transparency",
  help: "JPEG has no transparency, so transparent pixels are filled with this colour.",
  ...(showWhen ? { showWhen } : {}),
});

// ---------------------------------------------------------------------------
// Convert
// ---------------------------------------------------------------------------

export const convertJpegParams = z.object({
  quality: quality.default(85),
  background: hexColor.default("#ffffff"),
});

export const convertJpeg: OperationDefinition<typeof convertJpegParams> = {
  id: "convert-jpeg",
  label: "Convert to JPEG",
  tagline: "Universal photos, small files",
  category: "convert",
  accepts: ALL,
  params: convertJpegParams,
  fields: [qualityField(), backgroundField()],
  outputFormat: () => "jpeg",
};

export const convertPngParams = z.object({
  optimise: z.boolean().default(true),
});

export const convertPng: OperationDefinition<typeof convertPngParams> = {
  id: "convert-png",
  label: "Convert to PNG",
  tagline: "Lossless, keeps transparency",
  category: "convert",
  accepts: ALL,
  params: convertPngParams,
  fields: [
    {
      kind: "toggle",
      name: "optimise",
      label: "Optimise file size (lossless)",
      help: "Runs OxiPNG. Slower, smaller, identical pixels.",
    },
  ],
  outputFormat: () => "png",
};

export const convertWebpParams = z.object({
  quality: quality.default(82),
  lossless: z.boolean().default(false),
});

export const convertWebp: OperationDefinition<typeof convertWebpParams> = {
  id: "convert-webp",
  label: "Convert to WebP",
  tagline: "Modern web format",
  category: "convert",
  accepts: ALL,
  params: convertWebpParams,
  fields: [
    {
      kind: "toggle",
      name: "lossless",
      label: "Lossless",
      help: "Exact pixels; larger files.",
    },
    qualityField({ field: "lossless", in: [false] }),
  ],
  outputFormat: () => "webp",
};

// ---------------------------------------------------------------------------
// Resize
// ---------------------------------------------------------------------------

export const resizeParams = z
  .object({
    mode: z.enum(["fit", "exact"]).default("fit"),
    width: dimension.optional(),
    height: dimension.optional(),
    format: outputChoice.default("same"),
    quality: quality.default(85),
    background: hexColor.default("#ffffff"),
  })
  .superRefine((p, ctx) => {
    if (
      p.mode === "exact" &&
      (p.width === undefined || p.height === undefined)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Exact size needs both width and height.",
        path: ["width"],
      });
    }
    if (p.mode === "fit" && p.width === undefined && p.height === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "Enter a width, a height, or both.",
        path: ["width"],
      });
    }
  });

export const resize: OperationDefinition<typeof resizeParams> = {
  id: "resize",
  label: "Resize",
  tagline: "Exact pixels, aspect locked",
  category: "resize",
  accepts: ALL,
  params: resizeParams,
  fields: [
    {
      kind: "select",
      name: "mode",
      label: "Mode",
      options: [
        { value: "fit", label: "Keep aspect ratio" },
        { value: "exact", label: "Exact size (may stretch)" },
      ],
    },
    {
      kind: "number",
      name: "width",
      label: "Width",
      min: 1,
      max: LIMITS.maxDimension,
      unit: "px",
      optional: true,
    },
    {
      kind: "number",
      name: "height",
      label: "Height",
      min: 1,
      max: LIMITS.maxDimension,
      unit: "px",
      optional: true,
    },
    {
      kind: "select",
      name: "format",
      label: "Save as",
      options: [
        { value: "same", label: "Same format" },
        { value: "jpeg", label: "JPEG" },
        { value: "png", label: "PNG" },
        { value: "webp", label: "WebP" },
      ],
    },
    qualityField(),
  ],
  outputFormat: (input, p) => resolve(p.format, input),
};

/**
 * Compute the output size for a resize request.
 * fit + one side  → the other side follows the aspect ratio.
 * fit + both      → the largest size that fits inside the box, aspect preserved.
 * exact           → exactly the requested size.
 */
export function computeResize(
  src: { width: number; height: number },
  p: {
    mode: "fit" | "exact";
    width?: number | undefined;
    height?: number | undefined;
  },
): { width: number; height: number } {
  const ratio = src.width / src.height;
  if (p.mode === "exact") {
    return { width: p.width ?? src.width, height: p.height ?? src.height };
  }
  if (p.width !== undefined && p.height !== undefined) {
    const scale = Math.min(p.width / src.width, p.height / src.height);
    return {
      width: Math.max(1, Math.min(p.width, Math.round(src.width * scale))),
      height: Math.max(1, Math.min(p.height, Math.round(src.height * scale))),
    };
  }
  if (p.width !== undefined)
    return { width: p.width, height: Math.max(1, Math.round(p.width / ratio)) };
  if (p.height !== undefined)
    return {
      width: Math.max(1, Math.round(p.height * ratio)),
      height: p.height,
    };
  return { width: src.width, height: src.height };
}

// ---------------------------------------------------------------------------
// Compress to a target size
// ---------------------------------------------------------------------------

export const compressTargetParams = z
  .object({
    /** "target": the highest quality under targetKB. "quality": encode at `quality`. */
    mode: z.enum(["target", "quality"]).default("target"),
    effort: z.enum(["fast", "balanced", "maximum"]).optional(),
    targetKB: z
      .number()
      .min(1)
      .max(LIMITS.maxInputBytes / 1024)
      .optional(),
    quality: quality.default(75),
    /** Output resolution as a percentage of the original (both modes). */
    scale: z.number().int().min(5).max(100).default(100),
    /** Target mode never encodes below this quality (lossy formats). */
    minQuality: z.number().int().min(1).max(95).default(30),
    format: z.enum(["same", "jpeg", "webp", "png"]).default("same"),
    allowResize: z.boolean().default(true),
    background: hexColor.default("#ffffff"),
  })
  .superRefine((p, ctx) => {
    if (p.mode === "target" && p.targetKB === undefined)
      ctx.addIssue({
        code: "custom",
        message: "Enter a target size.",
        path: ["targetKB"],
      });
  });

export const compressTarget: OperationDefinition<typeof compressTargetParams> =
  {
    id: "compress-target",
    label: "Compress to size",
    tagline: "Hit a file-size limit",
    category: "compress",
    accepts: ALL,
    params: compressTargetParams,
    fields: [
      {
        kind: "number",
        name: "targetKB",
        label: "Target size",
        min: 1,
        max: LIMITS.maxInputBytes / 1024,
        step: 1,
        unit: "KB",
        help: "The output will be at or under this size.",
      },
      {
        kind: "select",
        name: "format",
        label: "Save as",
        options: [
          { value: "same", label: "Same format" },
          { value: "jpeg", label: "JPEG" },
          { value: "webp", label: "WebP" },
          { value: "png", label: "PNG" },
        ],
        help: "JPEG and WebP reach small sizes best. PNG is lossless, so only resizing can shrink it further.",
      },
      {
        kind: "toggle",
        name: "allowResize",
        label: "Reduce dimensions if needed",
        help: "If the lowest acceptable quality is still too big, shrink the image.",
        showWhen: { field: "mode", in: ["target"] },
      },
    ],
    outputFormat: (input, p) => resolve(p.format, input),
  };

export const BUILT_IN_OPERATIONS = [
  convertJpeg,
  convertPng,
  convertWebp,
  resize,
  compressTarget,
] as const;
