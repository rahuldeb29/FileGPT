import { imageStep } from "../composition";
import { sheetPrint } from "./print";
/**
 * Registry of document operations (PDF, Office, archives, data, image utilities).
 * The single source for: tool cards, tool pages, drop-zone suggestions, search, workflow
 * chaining and the MCP manifest. Each entry is pure data plus a zod schema; handlers live in
 * src/engines and are dispatched by id (src/engines/run.ts).
 */
import { z } from "zod";
import { protect, unlock } from "./security";
import { videoSettings, audioSettings } from "./media";
import type { FieldSpec } from "../contracts/operation";
import type { UCategory, UKind } from "./kinds";

export type DocIntent =
  | "convert"
  | "compress"
  | "merge"
  | "split"
  | "edit"
  | "organize"
  | "archive"
  | "extract"
  | "inspect";
export type DocGlyph =
  | "video"
  | "audio"
  | "convert"
  | "compress"
  | "merge"
  | "split"
  | "edit"
  | "organize"
  | "image"
  | "zip"
  | "unzip"
  | "text";
/** MCP verbs from the integration plan; every operation maps to one. */
export type McpVerb =
  | "inspect"
  | "convert"
  | "compress"
  | "merge"
  | "split"
  | "extract"
  | "edit"
  | "organize";

export interface DocOp {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly lead: string;
  readonly category: UCategory;
  readonly intent: DocIntent;
  readonly glyph: DocGlyph;
  readonly letters?: string;
  /** Accepted kinds; empty means any recognised file. */
  readonly accepts: readonly UKind[];
  readonly minFiles: number;
  readonly maxFiles: number;
  readonly outputs: readonly string[];
  readonly params: z.ZodType;
  readonly fields: readonly FieldSpec[];
  /** "worker": runs in the document worker. "main": needs the DOM (PDF.js canvas rendering). */
  readonly runtime: "worker" | "main" | "media" | "segmentation";
  /** Input order matters; the UI offers reordering. */
  readonly ordered?: boolean;
  /** Specialised editor: the visual page/slide organizer replaces the file list and form. */
  readonly editor?: "organizer" | "text";
  readonly mcp: McpVerb;
  readonly keywords?: readonly string[];
}

const PDF: UKind[] = ["pdf"];
const IMAGES: UKind[] = ["jpeg", "png", "webp"];

const pagesField = (
  label = "Pages",
  help = "For example 1-3, 5, 8- (8 to the end). Leave empty for all pages.",
): FieldSpec => ({
  kind: "text",
  name: "pages",
  label,
  placeholder: "1-3, 5, 8-",
  help,
});
const sel = (
  name: string,
  label: string,
  options: [string, string][],
  extra: Partial<FieldSpec> = {},
): FieldSpec =>
  ({
    kind: "select",
    name,
    label,
    options: options.map(([value, l]) => ({ value, label: l })),
    ...extra,
  }) as FieldSpec;
const toggle = (name: string, label: string, help?: string): FieldSpec => ({
  kind: "toggle",
  name,
  label,
  ...(help ? { help } : {}),
});

const op = (
  o: Omit<DocOp, "runtime" | "minFiles" | "maxFiles"> &
    Partial<Pick<DocOp, "runtime" | "minFiles" | "maxFiles">>,
): DocOp => ({
  runtime: "worker",
  minFiles: 1,
  maxFiles: 1,
  ...o,
});

/**
 * Shared settings for document compression (PDF, PowerPoint, Word, Excel). Presets and the
 * custom quality act on embedded raster images only; "custom" is a maximum size, searched
 * from the gentlest setting up.
 */
export const COMPRESS_PRESETS = [
  "lossless",
  "high",
  "balanced",
  "max",
  "quality",
  "custom",
] as const;
export type CompressPreset = (typeof COMPRESS_PRESETS)[number];

const compressParams = (pdf = false) =>
  z
    .object({
      preset: z.enum(COMPRESS_PRESETS).default("balanced"),
      /** preset "quality": JPEG quality for embedded photos. */
      quality: z.coerce.number().int().min(1).max(100).default(70),
      /** preset "quality": longest side of embedded images in pixels; 0 keeps their size. */
      maxDim: z.coerce.number().int().min(0).max(20000).default(0),
      effort: z.enum(["fast", "balanced", "maximum"]).optional(),
      targetKB: pdf
        ? z.coerce.number().positive().optional()
        : z.coerce.number().min(1).max(512000).optional(),
      ...(pdf
        ? {
            rasterize: z.boolean().default(false),
            grayscale: z.boolean().default(false),
            downsample: z.boolean().default(true),
            dpi: z.coerce.number().int().min(60).max(200).default(144),
            preserveText: z.boolean().optional(),
            preserveVectors: z.boolean().optional(),
            preserveForms: z.boolean().optional(),
            preserveLinks: z.boolean().optional(),
          }
        : {}),
    })
    .refine((v) => v.preset !== "custom" || v.targetKB !== undefined, {
      message: "Enter a maximum size.",
      path: ["targetKB"],
    });

const compressFields = (what: string): FieldSpec[] => [
  sel("preset", "Compression", [
    ["lossless", "Lossless — structure only"],
    ["high", "High quality — light image re-encoding"],
    ["balanced", "Balanced — recommended"],
    ["max", "Maximum — smallest, softer images"],
    ["quality", "Custom image quality"],
    ["custom", "Custom maximum size"],
  ]),
  {
    kind: "range",
    name: "quality",
    label: "Image quality",
    min: 1,
    max: 100,
    help: `JPEG quality for photos inside the ${what}. Text and vectors are not affected.`,
    showWhen: { field: "preset", in: ["quality"] },
  },
  {
    kind: "number",
    name: "maxDim",
    label: "Largest image side",
    min: 0,
    max: 20000,
    unit: "px",
    help: "0 keeps image dimensions.",
    showWhen: { field: "preset", in: ["quality"] },
  },
  {
    kind: "number",
    name: "targetKB",
    label: "Maximum size",
    min: 1,
    max: 512000,
    unit: "KB",
    help: "FileGPT searches image quality and size for the best-looking result under this size.",
    showWhen: { field: "preset", in: ["custom"] },
  },
];

const officeCompress = (kind: "pptx" | "docx" | "xlsx"): DocOp => {
  const info = {
    pptx: {
      id: "pptx-compress",
      slug: "compress-powerpoint",
      name: "Compress PowerPoint",
      category: "powerpoint" as const,
      what: "presentation",
      keeps:
        "Slides stay fully editable: text, shapes, charts, layouts, masters, themes and speaker notes are never flattened into pictures.",
    },
    docx: {
      id: "docx-compress",
      slug: "compress-word",
      name: "Compress Word",
      category: "word" as const,
      what: "document",
      keeps: "Text, tables, styles and layout stay editable.",
    },
    xlsx: {
      id: "xlsx-compress",
      slug: "compress-excel",
      name: "Compress Excel",
      category: "excel" as const,
      what: "workbook",
      keeps:
        "Cell values, formulas, every sheet (hidden ones too) and formatting are kept.",
    },
  }[kind];
  return op({
    id: info.id,
    slug: info.slug,
    name: info.name,
    category: info.category,
    intent: "compress",
    glyph: "compress",
    mcp: "compress",
    description: `Shrink a ${kind.toUpperCase()} by optimising its images and package.`,
    lead: `Make a ${info.what} smaller by re-encoding embedded photos, optimising PNGs losslessly and storing duplicate images once. ${info.keeps}`,
    accepts: [kind],
    outputs: [kind],
    params: compressParams(),
    fields: compressFields(info.what),
    keywords: ["reduce", "smaller", "optimise", "kb", "mb", "images"],
  });
};

const pdfToImage = (fmt: "jpg" | "png" | "webp"): DocOp => {
  const label = fmt === "jpg" ? "JPG" : fmt === "png" ? "PNG" : "WebP";
  return op({
    id: `pdf-to-${fmt}`,
    slug: `pdf-to-${fmt}`,
    name: `PDF to ${label}`,
    category: "pdf",
    intent: "convert",
    glyph: "convert",
    letters: fmt.toUpperCase(),
    mcp: "convert",
    description: `Save each PDF page as a ${label} image.`,
    lead: `Render PDF pages to ${label} images at the resolution you choose. Rendering uses PDF.js, in your browser.`,
    accepts: PDF,
    outputs: [fmt],
    runtime: "main",
    params: z.object({
      dpi: z.enum(["72", "150", "300"]).default("150"),
      quality: z.coerce.number().int().min(40).max(100).default(85),
      pages: z.string().max(500).default(""),
    }),
    fields: [
      sel("dpi", "Resolution", [
        ["72", "72 DPI — screen"],
        ["150", "150 DPI — recommended"],
        ["300", "300 DPI — print"],
      ]),
      ...(fmt === "png"
        ? []
        : [
            {
              kind: "range",
              name: "quality",
              label: "Quality",
              min: 40,
              max: 100,
            } as FieldSpec,
          ]),
      pagesField("Pages to convert"),
    ],
  });
};

export const DOC_OPS: readonly DocOp[] = [
  op({
    id: "pdf-compose",
    slug: "insert-images-in-pdf",
    name: "Insert images into PDF",
    category: "pdf",
    intent: "edit",
    glyph: "image",
    mcp: "edit",
    description: "Place photos on existing pages or insert new pages.",
    lead: "Choose a PDF and images, then describe where to place them.",
    accepts: [...PDF, ...IMAGES],
    minFiles: 2,
    maxFiles: 50,
    outputs: ["pdf"],
    runtime: "main",
    params: z.strictObject({
      plan: z
        .array(
          z.union([
            imageStep,
            z.strictObject({
              op: z.literal("compress"),
              targetKB: z.number().positive().max(512000),
            }),
          ]),
        )
        .min(1)
        .max(64),
    }),
    fields: [],
    ordered: true,
  }),
  ...(
    [
      ["docx", "word", "Word"],
      ["pptx", "powerpoint", "PowerPoint"],
      ["xlsx", "excel", "Excel"],
    ] as const
  ).map(([kind, category, name]) =>
    op({
      id: kind + "-to-pdf",
      slug: category + "-to-pdf",
      name: name + " to PDF",
      category,
      intent: "convert",
      glyph: "convert",
      letters: "PDF",
      mcp: "convert",
      description:
        "Create a searchable PDF with simplified " + name + " layout.",
      lead:
        "Limited fidelity · " +
        (kind === "pptx"
          ? "Includes hidden slides. Charts, SmartArt, effects and complex geometry may be omitted."
          : kind === "docx"
            ? "Basic paragraphs, tables and inline images. Sections, fonts, lists and pagination may differ."
            : "Prints visible sheets by default. Hidden rows and columns are included. Uses saved formula results. Check page breaks and charts.") +
        " Review the generated pages before downloading.",
      accepts: [kind],
      outputs: ["pdf"],
      params: kind === "xlsx" ? sheetPrint : z.object({}),
      fields:
        kind !== "xlsx"
          ? []
          : [
              {
                kind: "text",
                name: "sheet",
                label: "Worksheet name",
                placeholder: "All visible sheets",
                optional: true,
              },
              {
                kind: "text",
                name: "range",
                label: "Print area",
                placeholder: "A1:G30",
                optional: true,
              },
              sel("orientation", "Orientation", [
                ["portrait", "Portrait"],
                ["landscape", "Landscape"],
              ]),
              sel("paper", "Paper", [
                ["A4", "A4"],
                ["Letter", "Letter"],
              ]),
              sel("fit", "Scaling", [
                ["width", "Fit to width"],
                ["page", "Fit to page"],
              ]),
              {
                kind: "number",
                name: "margin",
                label: "Margins",
                unit: "pt",
                min: 10,
                max: 100,
              },
              toggle("repeat", "Repeat first row on each page"),
            ],
    }),
  ),
  /* ---------------- PDF */
  op({
    id: "pdf-merge",
    slug: "merge-pdf",
    name: "Merge PDF",
    category: "pdf",
    intent: "merge",
    glyph: "merge",
    mcp: "merge",
    description: "Combine PDFs into one file, in the order you want.",
    lead: "Put several PDFs together in the order you choose. Pages are copied as they are, without re-rendering.",
    accepts: PDF,
    minFiles: 2,
    maxFiles: 50,
    ordered: true,
    editor: "organizer",
    outputs: ["pdf"],
    params: z.object({}),
    fields: [],
    keywords: ["combine", "join"],
  }),
  op({
    id: "pdf-split",
    slug: "split-pdf",
    name: "Split PDF",
    category: "pdf",
    intent: "split",
    glyph: "split",
    mcp: "split",
    description:
      "Split a PDF by page ranges, every N pages, or into single pages.",
    lead: "Split one PDF into several: by your own page ranges, into fixed-size chunks, or one file per page.",
    accepts: PDF,
    outputs: ["pdf"],
    params: z.object({
      mode: z.enum(["ranges", "every", "each"]).default("ranges"),
      pages: z.string().max(500).default(""),
      every: z.coerce.number().int().min(1).max(1000).default(1),
    }),
    fields: [
      sel("mode", "Split", [
        ["ranges", "By page ranges — one file per range"],
        ["every", "Every N pages"],
        ["each", "Every page into its own file"],
      ]),
      {
        ...pagesField(
          "Ranges",
          "Each comma-separated range becomes one PDF, e.g. 1-3, 4-6, 7-.",
        ),
        showWhen: { field: "mode", in: ["ranges"] },
      } as FieldSpec,
      {
        kind: "number",
        name: "every",
        label: "Pages per file",
        min: 1,
        max: 1000,
        showWhen: { field: "mode", in: ["every"] },
      },
    ],
  }),
  op({
    id: "pdf-organize",
    slug: "organize-pdf",
    name: "Organize PDF",
    category: "pdf",
    intent: "organize",
    glyph: "organize",
    mcp: "organize",
    description:
      "Reorder, rotate, duplicate and delete pages, across one or more PDFs.",
    lead: "See every page as a thumbnail. Drag to reorder; rotate, duplicate or delete pages; combine pages from several PDFs into one.",
    accepts: PDF,
    maxFiles: 50,
    ordered: true,
    editor: "organizer",
    outputs: ["pdf"],
    params: z.object({
      plan: z
        .array(
          z.object({
            file: z.number().int().min(0),
            page: z.number().int().min(0),
            rotate: z.number().int(),
            blank: z
              .object({
                width: z.number().min(36).max(14400),
                height: z.number().min(36).max(14400),
              })
              .optional(),
          }),
        )
        .min(1)
        .max(5000)
        .optional(),
      name: z.string().max(120).optional(),
    }),
    fields: [],
    keywords: [
      "reorder",
      "rotate",
      "delete pages",
      "duplicate",
      "rearrange",
      "combine pages",
      "thumbnails",
    ],
  }),
  op({
    id: "pdf-extract-pages",
    slug: "extract-pdf-pages",
    name: "Extract Pages",
    category: "pdf",
    intent: "extract",
    glyph: "split",
    mcp: "extract",
    description: "Save selected pages as a new PDF.",
    lead: "Pick the pages you want and save them as a new PDF, in the order you list them.",
    accepts: PDF,
    outputs: ["pdf"],
    params: z.object({
      pages: z.string().trim().min(1, "Enter the pages to keep.").max(500),
    }),
    fields: [pagesField("Pages to keep", "For example 1-3, 5, 8-.")],
  }),
  op({
    id: "pdf-delete-pages",
    slug: "delete-pdf-pages",
    name: "Delete Pages",
    category: "pdf",
    intent: "edit",
    glyph: "edit",
    mcp: "edit",
    description: "Remove pages from a PDF.",
    lead: "Remove the pages you don't need. Everything else is kept exactly as it was.",
    accepts: PDF,
    outputs: ["pdf"],
    params: z.object({
      pages: z.string().trim().min(1, "Enter the pages to delete.").max(500),
    }),
    fields: [pagesField("Pages to delete", "For example 2, 5-7.")],
  }),
  op({
    id: "pdf-rotate",
    slug: "rotate-pdf",
    name: "Rotate PDF",
    category: "pdf",
    intent: "edit",
    glyph: "organize",
    mcp: "edit",
    description: "Rotate all or some pages, losslessly.",
    lead: "Turn pages the right way up. Rotation is stored in the page, so nothing is re-rendered.",
    accepts: PDF,
    outputs: ["pdf"],
    params: z.object({
      angle: z.enum(["90", "180", "270"]).default("90"),
      pages: z.string().max(500).default(""),
    }),
    fields: [
      sel("angle", "Rotate", [
        ["90", "90° clockwise"],
        ["180", "180°"],
        ["270", "90° anticlockwise"],
      ]),
      pagesField(),
    ],
  }),
  op({
    id: "pdf-compress",
    slug: "compress-pdf",
    name: "Compress PDF",
    category: "pdf",
    intent: "compress",
    glyph: "compress",
    mcp: "compress",
    description: "Shrink PDFs while keeping text selectable.",
    lead: "Optimize streams and embedded images. Text and vectors stay intact unless you explicitly allow page rasterization.",
    accepts: PDF,
    outputs: ["pdf"],
    params: compressParams(true),
    fields: compressFields("PDF"),
    keywords: ["reduce", "smaller", "optimise", "kb", "mb"],
  }),
  pdfToImage("jpg"),
  pdfToImage("png"),
  pdfToImage("webp"),
  op({
    id: "audio-convert",
    slug: "audio-converter",
    name: "Audio Converter",
    category: "audio",
    intent: "convert",
    glyph: "audio",
    mcp: "convert",
    description: "Convert audio locally with FFmpeg.",
    lead: "Set a bitrate or a maximum size for lossy output. WAV and FLAC use lossless encoding without a size target. Up to 100 MiB or one hour.",
    accepts: ["mp3", "wav", "flac", "m4a", "ogg", "aac"],
    outputs: ["mp3", "wav", "flac", "m4a", "ogg", "aac"],
    runtime: "media",
    params: audioSettings,
    fields: [
      sel(
        "format",
        "Output format",
        ["mp3", "wav", "flac", "m4a", "ogg", "aac"].map((k) => [
          k,
          k.toUpperCase(),
        ]),
      ),
      {
        kind: "number",
        name: "targetKB",
        label: "Maximum size",
        unit: "KB",
        optional: true,
        min: 10,
        max: 100000,
        showWhen: { field: "format", in: ["mp3", "aac", "ogg", "m4a"] },
      },
      sel("channels", "Channels", [
        ["1", "Mono"],
        ["2", "Stereo"],
      ]),
      sel(
        "sampleRate",
        "Sample rate",
        ["22050", "44100", "48000"].map((v) => [v, v + " Hz"]),
      ),
      sel(
        "bitrate",
        "Audio bitrate",
        ["64", "96", "128", "192", "256"].map((v) => [v, v + " kbps"]),
      ),
    ],
  }),
  ...[true, false].map((compress) =>
    op({
      id: compress ? "video-compress" : "video-convert",
      slug: compress ? "compress-video" : "video-converter",
      name: compress ? "Compress Video" : "Video Converter",
      category: "video",
      intent: compress ? "compress" : "convert",
      glyph: "video",
      mcp: compress ? "compress" : "convert",
      description: compress
        ? "Reduce video size or set a byte limit."
        : "Convert between MP4, WebM and MOV.",
      lead: "Local FFmpeg processing up to 100 MiB, one hour and 9 MP per frame. A maximum size overrides bitrate and quality. Bitrate overrides quality.",
      accepts: ["mp4", "mov", "webm", "mkv", "avi"],
      outputs: ["mp4", "mov", "webm"],
      runtime: "media",
      params: videoSettings,
      fields: [
        sel("format", "Output format", [
          ["mp4", "MP4 · H.264"],
          ["mov", "MOV · H.264"],
          ["webm", "WebM · VP8"],
        ]),
        sel("resolution", "Maximum height", [
          ["source", "Original"],
          ["1080", "1080p"],
          ["720", "720p"],
          ["480", "480p"],
          ["360", "360p"],
        ]),
        sel("quality", "Quality", [
          ["high", "High"],
          ["balanced", "Balanced"],
          ["small", "Smaller file"],
        ]),
        {
          kind: "number",
          name: "bitrate",
          label: "Video bitrate",
          unit: "kbps",
          optional: true,
          min: 64,
          max: 20000,
        },
        {
          kind: "number",
          name: "targetKB",
          label: "Maximum size",
          unit: "KB",
          optional: true,
          min: 10,
          max: 100000,
        },
      ],
    }),
  ),
  op({
    id: "pdf-ocr",
    slug: "ocr-pdf",
    name: "OCR PDF",
    category: "pdf",
    intent: "extract",
    glyph: "text",
    mcp: "extract",
    description: "Make scanned pages searchable and extract text.",
    lead: "Recognize upright scans locally. Select up to 40 pages. Existing text layers are skipped. Review the extracted text for errors.",
    accepts: PDF,
    outputs: ["pdf", "txt"],
    runtime: "main",
    params: z.object({
      pages: z.string().max(500).default(""),
      language: z.enum(["eng", "spa"]).default("eng"),
    }),
    fields: [
      sel("language", "Language", [
        ["eng", "English"],
        ["spa", "Spanish"],
      ]),
      pagesField(),
    ],
  }),
  op({
    id: "pdf-to-word",
    slug: "pdf-to-word",
    name: "PDF to Word",
    category: "pdf",
    intent: "convert",
    glyph: "convert",
    mcp: "convert",
    description:
      "Convert native and scanned PDFs into editable Word documents.",
    lead: "Text stays editable. Scanned pages are read on this device, which loads about 7 MB the first time. Check fonts and tables in Word afterwards.",
    accepts: PDF,
    outputs: ["docx"],
    runtime: "main",
    params: z.object({
      pages: z.string().max(500).default(""),
      mode: z.enum(["layout", "flow", "ocr", "visual"]).default("layout"),
      language: z.enum(["eng", "spa"]).default("eng"),
    }),
    fields: [
      sel("mode", "Conversion mode", [
        ["layout", "Preserve layout (recommended)"],
        ["flow", "Maximum editability"],
        ["ocr", "OCR conversion"],
        ["visual", "Visual copy (page images, no editable text)"],
      ]),
      sel("language", "OCR language", [
        ["eng", "English"],
        ["spa", "Spanish"],
      ]),
      pagesField(),
    ],
  }),
  op({
    id: "pdf-to-excel",
    slug: "pdf-to-excel",
    name: "PDF to Excel",
    category: "pdf",
    intent: "convert",
    glyph: "convert",
    letters: "XLS",
    mcp: "convert",
    description: "Copy the tables of a PDF into an Excel workbook.",
    lead: "Finds the tables in a PDF and puts each one on its own sheet. Text outside tables stays behind. For scanned pages, use OCR PDF first.",
    accepts: PDF,
    outputs: ["xlsx"],
    runtime: "main",
    params: z.object({ pages: z.string().max(500).default("") }),
    fields: [pagesField()],
    keywords: ["tables", "xlsx", "spreadsheet", "extract"],
  }),
  op({
    id: "pdf-to-text",
    slug: "pdf-to-text",
    name: "PDF to Text",
    category: "pdf",
    intent: "extract",
    glyph: "text",
    letters: "TXT",
    mcp: "extract",
    description: "Extract the selectable text from a PDF.",
    lead: "Pull out the text layer of a PDF as plain text, page by page. For scanned pages, use OCR PDF first.",
    accepts: PDF,
    outputs: ["txt"],
    runtime: "main",
    params: z.object({ pages: z.string().max(500).default("") }),
    fields: [pagesField()],
  }),
  op({
    id: "pdf-page-numbers",
    slug: "add-page-numbers",
    name: "Add Page Numbers",
    category: "pdf",
    intent: "edit",
    glyph: "edit",
    mcp: "edit",
    description: "Stamp page numbers onto a PDF.",
    lead: "Add page numbers in the position and format you choose. Numbers are added as new text; existing content is untouched.",
    accepts: PDF,
    outputs: ["pdf"],
    params: z.object({
      position: z
        .enum([
          "bottom-center",
          "bottom-right",
          "bottom-left",
          "top-center",
          "top-right",
          "top-left",
        ])
        .default("bottom-center"),
      format: z.string().min(1).max(60).default("{n}"),
      start: z.coerce.number().int().min(0).max(100000).default(1),
      fontSize: z.coerce.number().min(6).max(48).default(11),
      skipFirst: z.boolean().default(false),
    }),
    fields: [
      sel("position", "Position", [
        ["bottom-center", "Bottom centre"],
        ["bottom-right", "Bottom right"],
        ["bottom-left", "Bottom left"],
        ["top-center", "Top centre"],
        ["top-right", "Top right"],
        ["top-left", "Top left"],
      ]),
      sel("format", "Format", [
        ["{n}", "1"],
        ["{n} / {total}", "1 / 10"],
        ["Page {n} of {total}", "Page 1 of 10"],
        ["- {n} -", "- 1 -"],
      ]),
      {
        kind: "number",
        name: "start",
        label: "First number",
        min: 0,
        max: 100000,
      },
      {
        kind: "number",
        name: "fontSize",
        label: "Text size",
        min: 6,
        max: 48,
        unit: "pt",
      },
      toggle("skipFirst", "Skip the first page", "Useful for cover pages."),
    ],
  }),
  op({
    id: "pdf-watermark",
    slug: "watermark-pdf",
    name: "Watermark PDF",
    category: "pdf",
    intent: "edit",
    glyph: "edit",
    mcp: "edit",
    description: "Stamp text across every page.",
    lead: "Add a visible text watermark to every page. A watermark is not a security measure: editing tools can remove it.",
    accepts: PDF,
    outputs: ["pdf"],
    params: z.object({
      text: z.string().trim().min(1, "Enter the watermark text.").max(80),
      opacity: z.coerce.number().min(5).max(100).default(25),
      fontSize: z.coerce.number().min(8).max(200).default(60),
      diagonal: z.boolean().default(true),
    }),
    fields: [
      {
        kind: "text",
        name: "text",
        label: "Watermark text",
        placeholder: "CONFIDENTIAL",
      },
      { kind: "range", name: "opacity", label: "Opacity", min: 5, max: 100 },
      {
        kind: "number",
        name: "fontSize",
        label: "Text size",
        min: 8,
        max: 200,
        unit: "pt",
      },
      toggle("diagonal", "Diagonal"),
    ],
  }),
  op({
    id: "pdf-remove-metadata",
    slug: "pdf-metadata",
    name: "PDF Metadata Remover",
    category: "pdf",
    intent: "inspect",
    glyph: "text",
    mcp: "inspect",
    description: "See and remove author, title, dates and XMP data.",
    lead: "FileGPT lists the document properties it finds and removes them: title, author, creator, producer, dates and the XMP metadata stream.",
    accepts: PDF,
    outputs: ["pdf"],
    params: z.object({}),
    fields: [],
    keywords: ["privacy", "author", "properties"],
  }),
  /* ---------------- Images */
  op({
    id: "images-to-pdf",
    slug: "jpg-to-pdf",
    name: "Images to PDF",
    category: "images",
    intent: "convert",
    glyph: "convert",
    letters: "PDF",
    mcp: "convert",
    description: "Put JPG, PNG or WebP images into one PDF.",
    lead: "Turn one or many images into a PDF, one image per page, in the order you choose. JPG and PNG are embedded without re-encoding.",
    accepts: [...IMAGES, "gif", "bmp"],
    maxFiles: 200,
    ordered: true,
    outputs: ["pdf"],
    params: z.object({
      paper: z.enum(["fit", "a4", "letter"]).default("a4"),
      orientation: z.enum(["auto", "portrait", "landscape"]).default("auto"),
      marginMm: z.coerce.number().min(0).max(50).default(10),
    }),
    fields: [
      sel("paper", "Page size", [
        ["a4", "A4"],
        ["letter", "US Letter"],
        ["fit", "Same as image"],
      ]),
      sel(
        "orientation",
        "Orientation",
        [
          ["auto", "Automatic"],
          ["portrait", "Portrait"],
          ["landscape", "Landscape"],
        ],
        { showWhen: { field: "paper", in: ["a4", "letter"] } },
      ),
      {
        kind: "number",
        name: "marginMm",
        label: "Margin",
        min: 0,
        max: 50,
        unit: "mm",
      },
    ],
    keywords: ["png to pdf", "webp to pdf", "photos to pdf"],
  }),
  op({
    id: "image-remove-metadata",
    slug: "remove-metadata",
    name: "Remove Metadata",
    category: "images",
    intent: "edit",
    glyph: "text",
    mcp: "edit",
    description: "Strip EXIF, GPS and XMP data without re-encoding.",
    lead: "Remove camera details, GPS location, XMP and text metadata from JPG, PNG and WebP. Pixels are untouched: nothing is re-encoded.",
    accepts: IMAGES,
    maxFiles: 200,
    outputs: ["jpg", "png", "webp"],
    params: z.object({}),
    fields: [],
    keywords: ["exif", "gps", "location", "privacy"],
  }),
  op({
    id: "image-rotate",
    slug: "rotate-image",
    name: "Rotate & Flip Image",
    category: "images",
    intent: "edit",
    glyph: "organize",
    mcp: "edit",
    description: "Rotate by 90° steps or mirror images.",
    lead: "Rotate images by 90°, 180° or 270°, or flip them horizontally or vertically. PNG stays lossless; JPG and WebP are re-encoded at high quality.",
    accepts: IMAGES,
    maxFiles: 200,
    outputs: ["jpg", "png", "webp"],
    params: z.object({
      rotate: z.enum(["0", "90", "180", "270"]).default("90"),
      flip: z.enum(["none", "horizontal", "vertical"]).default("none"),
    }),
    fields: [
      sel("rotate", "Rotate", [
        ["0", "Don't rotate"],
        ["90", "90° clockwise"],
        ["180", "180°"],
        ["270", "90° anticlockwise"],
      ]),
      sel("flip", "Flip", [
        ["none", "Don't flip"],
        ["horizontal", "Horizontally (mirror)"],
        ["vertical", "Vertically"],
      ]),
    ],
  }),
  /* ---------------- Word */
  op({
    id: "docx-merge",
    slug: "merge-word",
    name: "Merge Word",
    category: "word",
    intent: "merge",
    glyph: "merge",
    mcp: "merge",
    description: "Join DOCX files into one editable document.",
    lead: "Combine Word documents into one editable DOCX, in the order you choose. Text, tables, images, lists and styles stay editable.",
    accepts: ["docx"],
    minFiles: 2,
    maxFiles: 30,
    ordered: true,
    outputs: ["docx"],
    params: z.object({
      formatting: z.enum(["original", "first"]).default("original"),
      pageBreak: z.boolean().default(true),
    }),
    fields: [
      sel(
        "formatting",
        "Formatting",
        [
          ["original", "Keep each document's formatting"],
          ["first", "Match the first document"],
        ],
        {
          help: "Keeping formatting joins documents with section breaks, so each keeps its own page setup, headers and footers.",
        },
      ),
      {
        ...toggle("pageBreak", "Start each document on a new page"),
        showWhen: { field: "formatting", in: ["first"] },
      } as FieldSpec,
    ],
    keywords: ["combine", "docx", "join"],
  }),
  op({
    id: "docx-to-text",
    slug: "word-to-text",
    name: "Word to Text",
    category: "word",
    intent: "extract",
    glyph: "text",
    letters: "TXT",
    mcp: "extract",
    description: "Extract the text of a DOCX document.",
    lead: "Get the body text of a Word document as plain text.",
    accepts: ["docx"],
    outputs: ["txt"],
    params: z.object({}),
    fields: [],
  }),
  op({
    id: "txt-to-docx",
    slug: "text-to-word",
    name: "Text to Word",
    category: "word",
    intent: "convert",
    glyph: "convert",
    letters: "DOC",
    mcp: "convert",
    description: "Turn a plain-text file into a DOCX.",
    lead: "Create an editable Word document from a plain-text file, one paragraph per line.",
    accepts: ["txt", "md"],
    outputs: ["docx"],
    params: z.object({}),
    fields: [],
  }),
  op({
    id: "docx-extract-images",
    slug: "word-extract-images",
    name: "Extract Images from Word",
    category: "word",
    intent: "extract",
    glyph: "image",
    mcp: "extract",
    description: "Save every picture inside a DOCX.",
    lead: "Save the images embedded in a Word document, exactly as stored.",
    accepts: ["docx"],
    outputs: ["png", "jpg"],
    params: z.object({}),
    fields: [],
  }),
  op({
    id: "docx-clean",
    slug: "word-remove-metadata",
    name: "Clean Word Document",
    category: "word",
    intent: "edit",
    glyph: "text",
    mcp: "edit",
    description: "Remove author, company and comments from a DOCX.",
    lead: "Remove document properties (author, last modified by, company, dates) and, optionally, every comment.",
    accepts: ["docx"],
    outputs: ["docx"],
    params: z.object({ comments: z.boolean().default(true) }),
    fields: [toggle("comments", "Also remove comments")],
    keywords: ["metadata", "privacy", "comments"],
  }),
  op({
    id: "docx-find-replace",
    slug: "word-find-replace",
    name: "Find & Replace in Word",
    category: "word",
    intent: "edit",
    glyph: "edit",
    mcp: "edit",
    description: "Replace text throughout a DOCX, keeping formatting.",
    lead: "Find and replace text in the body, headers and footers of a Word document.",
    accepts: ["docx"],
    outputs: ["docx"],
    params: z.object({
      find: z.string().min(1, "Enter the text to find.").max(200),
      replace: z.string().max(500).default(""),
      matchCase: z.boolean().default(false),
    }),
    fields: [
      { kind: "text", name: "find", label: "Find" },
      { kind: "text", name: "replace", label: "Replace with", optional: true },
      toggle("matchCase", "Match case"),
    ],
  }),
  /* ---------------- PowerPoint */
  op({
    id: "pptx-image",
    slug: "insert-image-powerpoint",
    name: "Insert image into slide",
    category: "powerpoint",
    intent: "edit",
    glyph: "image",
    mcp: "edit",
    description:
      "Place one editable JPEG or PNG in the lower right of a slide.",
    lead: "Choose presentations in order and one photo or logo. Multiple decks will be merged first. Check the lower right for overlap.",
    accepts: ["pptx", "jpeg", "png"],
    outputs: ["pptx"],
    ordered: true,
    minFiles: 2,
    maxFiles: 31,
    params: z.strictObject({
      slide: z.coerce.number().int().min(1).max(5000).default(1),
    }),
    fields: [
      {
        kind: "number",
        name: "slide",
        label: "Destination slide",
        min: 1,
        max: 5000,
      },
    ],
  }),
  op({
    id: "pptx-merge",
    slug: "merge-powerpoint",
    name: "Merge PowerPoint",
    category: "powerpoint",
    intent: "merge",
    glyph: "merge",
    mcp: "merge",
    description: "Combine presentations into one editable PPTX.",
    lead: "Merge PowerPoint presentations into one editable PPTX. Every slide keeps its own design: layouts, masters, themes, media, charts and speaker notes come along.",
    accepts: ["pptx"],
    maxFiles: 30,
    ordered: true,
    outputs: ["pptx"],
    editor: "organizer",
    params: z.object({
      slides: z.string().max(2000).default(""),
      plan: z
        .array(
          z.object({
            file: z.number().int().min(0),
            slide: z.number().int().min(0),
            blank: z.boolean().optional(),
          }),
        )
        .min(1)
        .max(5000)
        .optional(),
      name: z.string().max(120).optional(),
    }),
    fields: [
      {
        kind: "text",
        name: "slides",
        label: "Slides to include",
        optional: true,
        placeholder: "1:1-3, 2:all",
        help: "Leave empty for every slide. Or list file:slides, e.g. 1:1-3, 2:all, 1:5. The order you write is the order of the result, and a slide can appear twice.",
      },
    ],
    keywords: [
      "combine",
      "pptx",
      "slides",
      "deck",
      "join",
      "extract slides",
      "split presentation",
    ],
  }),
  op({
    id: "pptx-to-text",
    slug: "powerpoint-to-text",
    name: "PowerPoint to Text",
    category: "powerpoint",
    intent: "extract",
    glyph: "text",
    letters: "TXT",
    mcp: "extract",
    description: "Extract slide text and speaker notes.",
    lead: "Get the text of every slide, and the speaker notes, as plain text.",
    accepts: ["pptx"],
    outputs: ["txt"],
    params: z.object({ notes: z.boolean().default(true) }),
    fields: [toggle("notes", "Include speaker notes")],
  }),
  op({
    id: "pptx-extract-images",
    slug: "powerpoint-extract-images",
    name: "Extract Media from PowerPoint",
    category: "powerpoint",
    intent: "extract",
    glyph: "image",
    mcp: "extract",
    description: "Save the images and media in a PPTX.",
    lead: "Save every image, video and audio file embedded in a presentation, exactly as stored.",
    accepts: ["pptx"],
    outputs: ["png", "jpg"],
    params: z.object({}),
    fields: [],
  }),
  op({
    id: "pptx-clean",
    slug: "powerpoint-remove-metadata",
    name: "Clean PowerPoint",
    category: "powerpoint",
    intent: "edit",
    glyph: "text",
    mcp: "edit",
    description: "Remove author and company properties from a PPTX.",
    lead: "Remove document properties such as author, last modified by, company and dates.",
    accepts: ["pptx"],
    outputs: ["pptx"],
    params: z.object({}),
    fields: [],
    keywords: ["metadata", "privacy"],
  }),
  officeCompress("pptx"),
  officeCompress("docx"),
  officeCompress("xlsx"),
  /* ---------------- Excel */
  op({
    id: "xlsx-merge",
    slug: "merge-excel",
    name: "Merge Excel",
    category: "excel",
    intent: "merge",
    glyph: "merge",
    mcp: "merge",
    description: "Combine workbooks into one XLSX, keeping every sheet.",
    lead: "Merge Excel workbooks into one, keeping every worksheet with its formulas, formatting and merged cells. Duplicate sheet names are renamed.",
    accepts: ["xlsx"],
    minFiles: 2,
    maxFiles: 30,
    ordered: true,
    outputs: ["xlsx"],
    params: z.object({}),
    fields: [],
    keywords: ["combine", "workbooks", "sheets"],
  }),
  op({
    id: "xlsx-consolidate",
    slug: "consolidate-excel",
    name: "Consolidate Sheets",
    category: "excel",
    intent: "merge",
    glyph: "merge",
    mcp: "merge",
    description: "Append rows from many sheets into one table.",
    lead: "Stack the rows of every worksheet, from one or more workbooks, into a single sheet, matching columns by header.",
    accepts: ["xlsx"],
    maxFiles: 30,
    ordered: true,
    outputs: ["xlsx"],
    params: z.object({
      sourceColumn: z.boolean().default(true),
      dedupe: z.boolean().default(false),
    }),
    fields: [
      toggle("sourceColumn", "Add a Source column"),
      toggle("dedupe", "Remove duplicate rows"),
    ],
    keywords: ["append", "stack", "duplicates"],
  }),
  op({
    id: "xlsx-to-csv",
    slug: "excel-to-csv",
    name: "Excel to CSV",
    category: "excel",
    intent: "convert",
    glyph: "convert",
    letters: "CSV",
    mcp: "convert",
    description: "Export worksheets to CSV.",
    lead: "Export one or every worksheet to CSV. Formulas are exported as their calculated values.",
    accepts: ["xlsx"],
    outputs: ["csv"],
    params: z.object({ sheet: z.string().max(100).default("") }),
    fields: [
      {
        kind: "text",
        name: "sheet",
        label: "Sheet",
        optional: true,
        placeholder: "All sheets",
        help: "Leave empty to export every sheet as its own CSV.",
      },
    ],
  }),
  op({
    id: "xlsx-to-json",
    slug: "excel-to-json",
    name: "Excel to JSON",
    category: "excel",
    intent: "convert",
    glyph: "convert",
    letters: "JSON",
    mcp: "convert",
    description: "Turn worksheets into JSON rows.",
    lead: "Convert worksheets into JSON: one object per row, keyed by the header row.",
    accepts: ["xlsx"],
    outputs: ["json"],
    params: z.object({ sheet: z.string().max(100).default("") }),
    fields: [
      {
        kind: "text",
        name: "sheet",
        label: "Sheet",
        optional: true,
        placeholder: "All sheets",
      },
    ],
  }),
  op({
    id: "csv-to-xlsx",
    slug: "csv-to-excel",
    name: "CSV to Excel",
    category: "excel",
    intent: "convert",
    glyph: "convert",
    letters: "XLS",
    mcp: "convert",
    description: "Turn CSV or TSV into an XLSX workbook.",
    lead: "Create an Excel workbook from CSV or TSV, with numbers stored as numbers and a frozen header row.",
    accepts: ["csv", "tsv"],
    outputs: ["xlsx"],
    params: z.object({}),
    fields: [],
  }),
  op({
    id: "json-to-xlsx",
    slug: "json-to-excel",
    name: "JSON to Excel",
    category: "excel",
    intent: "convert",
    glyph: "convert",
    letters: "XLS",
    mcp: "convert",
    description: "Turn a JSON array into a spreadsheet.",
    lead: "Create an Excel sheet from a JSON array of objects. Nested fields become dotted column names.",
    accepts: ["json"],
    outputs: ["xlsx"],
    params: z.object({}),
    fields: [],
  }),
  op({
    id: "xlsx-organize",
    slug: "organize-excel-sheets",
    name: "Organize Sheets",
    category: "excel",
    intent: "organize",
    glyph: "organize",
    mcp: "organize",
    description: "Pick, reorder and rename worksheets.",
    lead: "Extract worksheets into a new workbook, in the order you list them, optionally renaming them.",
    accepts: ["xlsx"],
    outputs: ["xlsx"],
    params: z.object({
      order: z.string().max(2000).default(""),
      rename: z.string().max(4000).default(""),
    }),
    fields: [
      {
        kind: "text",
        name: "order",
        label: "Sheets, in order",
        optional: true,
        placeholder: "Summary, Data",
        help: "Comma-separated sheet names. Leave empty to keep all.",
      },
      {
        kind: "text",
        name: "rename",
        label: "Rename",
        optional: true,
        multiline: true,
        placeholder: "Sheet1=Summary",
        help: "One Old=New per line.",
      },
    ],
  }),
  op({
    id: "xlsx-clean",
    slug: "excel-remove-metadata",
    name: "Clean Excel Workbook",
    category: "excel",
    intent: "edit",
    glyph: "text",
    mcp: "edit",
    description: "Remove author and company properties from an XLSX.",
    lead: "Remove document properties such as author, last modified by, company and dates.",
    accepts: ["xlsx"],
    outputs: ["xlsx"],
    params: z.object({}),
    fields: [],
    keywords: ["metadata", "privacy"],
  }),
  op({
    id: "xlsx-remove-rows",
    slug: "excel-remove-rows",
    name: "Remove Excel Rows",
    category: "excel",
    intent: "edit",
    glyph: "edit",
    mcp: "edit",
    description: "Remove empty or repeated rows from every sheet.",
    lead: "Removes empty or repeated rows. Formulas, merged cells, filters and charts follow the rows they belong to.",
    accepts: ["xlsx"],
    outputs: ["xlsx"],
    params: z
      .object({
        empty: z.boolean().default(true),
        duplicates: z.boolean().default(false),
      })
      .refine((p) => p.empty || p.duplicates, "Choose which rows to remove."),
    fields: [
      toggle("empty", "Remove empty rows"),
      toggle("duplicates", "Remove repeated rows", "Keeps the first of each."),
    ],
    keywords: ["dedupe", "duplicates", "blank rows", "clean"],
  }),
  /* ---------------- Archives */
  op({
    id: "zip-create",
    slug: "create-zip",
    name: "Create ZIP",
    category: "archives",
    intent: "archive",
    glyph: "zip",
    mcp: "convert",
    description: "Bundle any files into one ZIP archive.",
    lead: "Pack any files into a ZIP archive with the compression level you choose.",
    accepts: [],
    maxFiles: 1000,
    outputs: ["zip"],
    params: z.object({
      level: z.coerce.number().int().min(0).max(9).default(6),
    }),
    fields: [
      {
        kind: "range",
        name: "level",
        label: "Compression level",
        min: 0,
        max: 9,
        help: "0 stores without compressing; 9 is smallest and slowest.",
      },
    ],
  }),
  op({
    id: "archive-extract",
    slug: "extract-zip",
    name: "Extract Archive",
    category: "archives",
    intent: "archive",
    glyph: "unzip",
    mcp: "extract",
    description: "Open ZIP, TAR or GZIP files and save what's inside.",
    lead: "Extract the files inside ZIP, TAR, TAR.GZ and GZ archives. Unsafe paths are skipped and decompression bombs refused.",
    accepts: ["zip", "tar", "gz"],
    outputs: ["any"],
    params: z.object({}),
    fields: [],
    keywords: ["unzip", "tar", "gz", "open"],
  }),
  op({
    id: "zip-merge",
    slug: "merge-zip",
    name: "Merge ZIP Files",
    category: "archives",
    intent: "merge",
    glyph: "zip",
    mcp: "merge",
    description: "Combine several ZIPs into one.",
    lead: "Combine the contents of several ZIP archives into one. Clashing names get a numbered suffix.",
    accepts: ["zip"],
    minFiles: 2,
    maxFiles: 50,
    outputs: ["zip"],
    params: z.object({}),
    fields: [],
  }),
  /* ---------------- Data */
  op({
    id: "csv-to-json",
    slug: "csv-to-json",
    name: "CSV to JSON",
    category: "data",
    intent: "convert",
    glyph: "convert",
    letters: "JSON",
    mcp: "convert",
    description: "Convert CSV or TSV rows to JSON.",
    lead: "Turn CSV or TSV into JSON: an array of objects keyed by the header row, with numbers and booleans typed.",
    accepts: ["csv", "tsv"],
    outputs: ["json"],
    params: z.object({
      header: z.boolean().default(true),
      types: z.boolean().default(true),
      delimiter: z.enum(["", ",", "\t", ";"]).default(""),
    }),
    fields: [
      toggle("header", "First row is a header"),
      toggle("types", "Detect numbers and true/false"),
      sel("delimiter", "Delimiter", [
        ["", "Detect automatically"],
        [",", "Comma"],
        ["\t", "Tab"],
        [";", "Semicolon"],
      ]),
    ],
  }),
  op({
    id: "json-to-csv",
    slug: "json-to-csv",
    name: "JSON to CSV",
    category: "data",
    intent: "convert",
    glyph: "convert",
    letters: "CSV",
    mcp: "convert",
    description: "Flatten a JSON array into CSV.",
    lead: "Convert a JSON array of objects into CSV. Nested fields become dotted column names.",
    accepts: ["json"],
    outputs: ["csv"],
    params: z.object({ delimiter: z.enum([",", "\t"]).default(",") }),
    fields: [
      sel("delimiter", "Output", [
        [",", "CSV (comma)"],
        ["\t", "TSV (tab)"],
      ]),
    ],
  }),
  op({
    id: "tsv-to-csv",
    slug: "tsv-to-csv",
    name: "TSV to CSV",
    category: "data",
    intent: "convert",
    glyph: "convert",
    letters: "CSV",
    mcp: "convert",
    description: "Convert tab-separated data to CSV.",
    lead: "Convert TSV to CSV with correct quoting.",
    accepts: ["tsv"],
    outputs: ["csv"],
    params: z.object({}),
    fields: [],
  }),
  op({
    id: "csv-to-tsv",
    slug: "csv-to-tsv",
    name: "CSV to TSV",
    category: "data",
    intent: "convert",
    glyph: "convert",
    letters: "TSV",
    mcp: "convert",
    description: "Convert CSV to tab-separated values.",
    lead: "Convert CSV to TSV.",
    accepts: ["csv"],
    outputs: ["tsv"],
    params: z.object({}),
    fields: [],
  }),
  op({
    id: "json-to-xml",
    slug: "json-to-xml",
    name: "JSON to XML",
    category: "data",
    intent: "convert",
    glyph: "convert",
    letters: "XML",
    mcp: "convert",
    description: "Convert JSON into XML elements.",
    lead: "Convert JSON to XML. Keys become elements; keys starting with @_ become attributes.",
    accepts: ["json"],
    outputs: ["xml"],
    params: z.object({ root: z.string().max(60).default("root") }),
    fields: [{ kind: "text", name: "root", label: "Root element" }],
  }),
  op({
    id: "xml-to-json",
    slug: "xml-to-json",
    name: "XML to JSON",
    category: "data",
    intent: "convert",
    glyph: "convert",
    letters: "JSON",
    mcp: "convert",
    description: "Convert XML into JSON.",
    lead: "Convert XML to JSON. Documents that declare entities are refused for safety.",
    accepts: ["xml"],
    outputs: ["json"],
    params: z.object({}),
    fields: [],
  }),
  op({
    id: "yaml-to-json",
    slug: "yaml-to-json",
    name: "YAML to JSON",
    category: "data",
    intent: "convert",
    glyph: "convert",
    letters: "JSON",
    mcp: "convert",
    description: "Convert YAML into JSON.",
    lead: "Convert YAML to JSON. Aliases are expanded, with a safety cap; comments are dropped.",
    accepts: ["yaml"],
    outputs: ["json"],
    params: z.object({}),
    fields: [],
  }),
  op({
    id: "json-to-yaml",
    slug: "json-to-yaml",
    name: "JSON to YAML",
    category: "data",
    intent: "convert",
    glyph: "convert",
    letters: "YAML",
    mcp: "convert",
    description: "Convert JSON into YAML.",
    lead: "Convert JSON to readable YAML.",
    accepts: ["json"],
    outputs: ["yaml"],
    params: z.object({}),
    fields: [],
  }),
  op({
    id: "json-format",
    slug: "json-formatter",
    name: "JSON Formatter & Validator",
    category: "data",
    intent: "edit",
    glyph: "text",
    letters: "{ }",
    mcp: "inspect",
    description: "Validate, pretty-print or minify JSON.",
    lead: "Check that JSON is valid, with the line and column of any error, then pretty-print or minify it.",
    accepts: ["json", "txt"],
    outputs: ["json"],
    params: z.object({
      indent: z.enum(["2", "4", "tab", "minify"]).default("2"),
      sortKeys: z.boolean().default(false),
    }),
    fields: [
      sel("indent", "Output", [
        ["2", "Pretty, 2 spaces"],
        ["4", "Pretty, 4 spaces"],
        ["tab", "Pretty, tabs"],
        ["minify", "Minified"],
      ]),
      toggle("sortKeys", "Sort keys"),
    ],
    keywords: ["validate", "lint", "pretty", "minify", "beautify"],
  }),
  op({
    id: "csv-clean",
    slug: "clean-csv",
    name: "Clean CSV",
    category: "data",
    intent: "edit",
    glyph: "edit",
    mcp: "edit",
    description: "Trim, de-duplicate and pick columns.",
    lead: "Tidy a CSV: trim spaces, drop empty rows, remove duplicate rows and keep only the columns you need.",
    accepts: ["csv"],
    outputs: ["csv"],
    params: z.object({
      trim: z.boolean().default(true),
      dropEmpty: z.boolean().default(true),
      dedupe: z.boolean().default(true),
      columns: z.string().max(2000).default(""),
    }),
    fields: [
      toggle("trim", "Trim spaces"),
      toggle("dropEmpty", "Remove empty rows"),
      toggle("dedupe", "Remove duplicate rows"),
      {
        kind: "text",
        name: "columns",
        label: "Keep columns",
        optional: true,
        placeholder: "name, email",
        help: "Comma-separated header names, in the order you want. Leave empty to keep all.",
      },
    ],
    keywords: ["dedupe", "duplicates", "columns", "tidy"],
  }),
  op({
    id: "pdf-edit",
    slug: "edit-pdf",
    name: "Edit PDF",
    category: "pdf",
    intent: "edit",
    glyph: "edit",
    mcp: "edit",
    runtime: "main",
    editor: "text",
    description: "Edit supported text lines or add new text.",
    lead: "Click a supported standard-font line to change its text, position or appearance. Scans, rotated text and embedded fonts have limited support.",
    accepts: PDF,
    outputs: ["pdf"],
    fields: [],
    params: z.object({}),
  }),
  op({
    id: "image-background",
    slug: "remove-background",
    name: "Remove Background",
    category: "images",
    intent: "edit",
    glyph: "image",
    mcp: "edit",
    description: "Separate the subject and save a transparent PNG.",
    lead: "Process up to four photos on this device. The first run loads ONNX Runtime and a 4.6 MB U²-Net model. Fine hair and complex scenes can need cleanup.",
    accepts: IMAGES,
    maxFiles: 4,
    outputs: ["png"],
    runtime: "segmentation",
    params: z.strictObject({
      resolution: z.enum(["0", "2048", "1024", "512"]).default("0"),
      edge: z.enum(["1", "1.5", "2"]).default("1"),
      backdrop: z
        .custom<File>(
          (v) =>
            typeof File !== "undefined" &&
            v instanceof File &&
            v.size <= 20000000,
          "Choose a background under 20 MB.",
        )
        .optional(),
      background: z
        .enum(["transparent", "white", "black"])
        .default("transparent"),
    }),
    fields: [
      sel("resolution", "Longest edge", [
        ["0", "Original"],
        ["2048", "2048 px"],
        ["1024", "1024 px"],
        ["512", "512 px"],
      ]),
      sel("edge", "Edge softness", [
        ["1", "Natural"],
        ["1.5", "Defined"],
        ["2", "Sharp"],
      ]),
      sel("background", "Background", [
        ["transparent", "Transparent"],
        ["white", "White"],
        ["black", "Black"],
      ]),
    ],
    keywords: ["cutout", "isolate", "transparent"],
  }),
  op({
    id: "image-crop",
    slug: "crop-image",
    name: "Crop Image",
    category: "images",
    intent: "edit",
    glyph: "image",
    mcp: "edit",
    description: "Crop and rotate an image to precise dimensions.",
    lead: "Drag the selection or its orange corner, choose an aspect ratio or enter exact pixel dimensions.",
    accepts: IMAGES,
    outputs: ["jpg", "png", "webp"],
    fields: [],
    params: z.object({
      left: z.number().int().nonnegative(),
      top: z.number().int().nonnegative(),
      width: z.number().int().positive().max(16384),
      height: z.number().int().positive().max(16384),
      rotate: z
        .union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])
        .default(0),
    }),
  }),
  ...[true, false].map((encrypt) =>
    op({
      id: encrypt ? "pdf-protect" : "pdf-unlock",
      slug: encrypt ? "protect-pdf" : "unlock-pdf",
      name: encrypt ? "Protect PDF" : "Unlock PDF",
      category: "pdf",
      intent: "edit",
      glyph: "edit",
      mcp: "edit",
      runtime: "main",
      accepts: PDF,
      outputs: ["pdf"],
      fields: [],
      params: encrypt ? protect : unlock,
      description: encrypt
        ? "Encrypt a PDF with AES-256."
        : "Remove encryption with your password.",
      lead: encrypt
        ? "Choose a password and optional reader permissions. Encryption runs on your device."
        : "Enter the password for a PDF you are authorized to unlock. Save an unencrypted copy locally.",
      keywords: ["password", "security", "encryption"],
    }),
  ),
];

export function docOp(id: string): DocOp | undefined {
  return DOC_OPS.find((o) => o.id === id);
}

/** Does this operation accept these files (kinds and count)? */
export function opAcceptsFiles(o: DocOp, kinds: readonly UKind[]): boolean {
  if (kinds.length < o.minFiles || kinds.length > o.maxFiles) return false;
  if (o.id === "pptx-image" && kinds.filter((k) => k !== "pptx").length !== 1)
    return false;
  if (o.id === "pdf-compose" && kinds.filter((k) => k === "pdf").length !== 1)
    return false;
  if (o.accepts.length === 0)
    return kinds.every((k) => k !== "unknown") || o.id === "zip-create";
  return kinds.every((k) => o.accepts.includes(k));
}

/** Operations offered for a selection of files, most specific first. */
export function opsForFiles(kinds: readonly UKind[]): DocOp[] {
  return DOC_OPS.filter((o) => opAcceptsFiles(o, kinds)).sort(
    (a, b) => Number(a.accepts.length === 0) - Number(b.accepts.length === 0),
  );
}

/** Default form values from the schema. */
export function docDefaults(o: DocOp): Record<string, unknown> {
  const parsed = o.params.safeParse({});
  if (parsed.success) return { ...(parsed.data as Record<string, unknown>) };
  // Schemas with required fields: fill what has defaults by parsing an object of the known defaults.
  const out: Record<string, unknown> = {};
  for (const f of o.fields) if (f.kind === "toggle") out[f.name] = false;
  return out;
}

/**
 * Where an operation can run outside this website (for the MCP server):
 *  - "portable": pure TypeScript engine, no DOM; runs in Node as is.
 *  - "image-adapter": portable, but needs the Platform image functions (sharp in Node).
 *  - "browser": needs DOM canvas rendering (PDF.js); not exposed natively until an adapter exists.
 */
export type McpAdapter = "portable" | "image-adapter" | "browser";

const NEEDS_IMAGE_PLATFORM = new Set([
  "pdf-compress",
  "pptx-compress",
  "docx-compress",
  "xlsx-compress",
  "images-to-pdf",
  "image-rotate",
]);

export function adapterFor(o: DocOp): McpAdapter {
  if (o.runtime === "main") return "browser";
  return NEEDS_IMAGE_PLATFORM.has(o.id) ? "image-adapter" : "portable";
}
