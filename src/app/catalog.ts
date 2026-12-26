import type { FileKind } from "@/core/contracts/file";
import type { OperationId } from "@/core/contracts/operation";
import { registry } from "@/core/registry/registry";
import { DOC_OPS } from "@/core/docs/ops";

/**
 * The tool catalog: what the homepage grid, mega menus, search and tool pages show.
 *
 * Available tools are generated from the two operation registries (image operations in
 * core/registry, document operations in core/docs/ops), one per registered operation, so the
 * catalog can never advertise an operation that does not exist. Planned tools are listed
 * separately, always rendered as "Coming soon", and are never clickable or processable.
 */

export const CATEGORIES = [
  { id: "pdf", label: "PDF" },
  { id: "images", label: "Images" },
  { id: "word", label: "Word" },
  { id: "powerpoint", label: "PowerPoint" },
  { id: "excel", label: "Excel" },
  { id: "video", label: "Video" },
  { id: "audio", label: "Audio" },
  { id: "archives", label: "Archives" },
  { id: "data", label: "Data" },
] as const;

export type FileCategory = (typeof CATEGORIES)[number]["id"];

/** What a tool does, used by the navigation shortcuts (Merge, Compress, Convert, Edit). */
export type Intent =
  | "convert"
  | "compress"
  | "resize"
  | "merge"
  | "split"
  | "edit"
  | "organize"
  | "archive"
  | "extract"
  | "inspect";

/** Glyph drawn on the tool's icon tile. `letters` overrides it with a short format label. */
export type Glyph =
  | "convert"
  | "compress"
  | "resize"
  | "merge"
  | "split"
  | "edit"
  | "organize"
  | "image"
  | "zip"
  | "unzip"
  | "video"
  | "audio"
  | "text"
  | "rotate"
  | "trash"
  | "extract"
  | "number"
  | "stamp"
  | "lock"
  | "unlock"
  | "scan"
  | "tag"
  | "erase"
  | "crop"
  | "cutout"
  | "replace"
  | "place"
  | "pictures"
  | "table";

interface ToolBase {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly category: FileCategory;
  readonly intent: Intent;
  readonly glyph: Glyph;
  readonly letters?: string;
  /** Input and output format names, searchable ("png", "pdf", "docx"…). */
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly keywords?: readonly string[];
}

interface AvailableBase extends ToolBase {
  readonly status: "available";
  /** Longer copy for the tool page. */
  readonly lead: string;
}

/** A pixel operation run by the image worker (src/worker/processing.worker.ts). */
export interface ImageTool extends AvailableBase {
  readonly engine: "image";
  readonly operation: OperationId;
}

/** A document operation run by the document worker or, for PDF.js rendering, the page. */
export interface DocTool extends AvailableBase {
  readonly engine: "doc";
  readonly operation: string;
  readonly minFiles: number;
  readonly maxFiles: number;
}

export type AvailableTool = ImageTool | DocTool;

export interface PlannedTool extends ToolBase {
  readonly status: "planned";
}

export type CatalogTool = AvailableTool | PlannedTool;

/** Presentation for each registered operation. Behaviour lives in the registry. */
const PRESENTATION: Record<
  OperationId,
  Omit<ImageTool, "status" | "engine" | "operation" | "category" | "inputs">
> = {
  "convert-jpeg": {
    slug: "convert-to-jpg",
    name: "Convert to JPG",
    description:
      "Turn PNG or WebP images into JPG, the format every device opens.",
    lead: "Convert PNG and WebP images to JPG with adjustable quality. Transparent areas are filled with a colour you choose.",
    intent: "convert",
    glyph: "convert",
    letters: "JPG",
    outputs: ["jpg", "jpeg"],
    keywords: ["image converter", "photo"],
  },
  "convert-png": {
    slug: "convert-to-png",
    name: "Convert to PNG",
    description:
      "Pixel-exact PNG that keeps transparency, optimised losslessly.",
    lead: "Convert JPG and WebP images to PNG. Every pixel is kept and the file is optimised without losing quality.",
    intent: "convert",
    glyph: "convert",
    letters: "PNG",
    outputs: ["png"],
    keywords: ["image converter", "transparent", "lossless"],
  },
  "convert-webp": {
    slug: "convert-to-webp",
    name: "Convert to WebP",
    description: "Smaller images for the web, lossy or lossless.",
    lead: "Convert JPG and PNG images to WebP, usually the smallest file for websites. Choose lossy or lossless.",
    intent: "convert",
    glyph: "convert",
    letters: "WEBP",
    outputs: ["webp"],
    keywords: ["image converter", "web", "optimise"],
  },
  resize: {
    slug: "resize-image",
    name: "Resize Image",
    description:
      "Set exact pixel dimensions, keeping the aspect ratio if you like.",
    lead: "Resize JPG, PNG and WebP images by width, height or both. Multi-step resampling keeps edges clean.",
    intent: "resize",
    glyph: "resize",
    outputs: ["jpg", "png", "webp"],
    keywords: ["scale", "dimensions", "pixels", "shrink"],
  },
  "compress-target": {
    slug: "compress-image",
    name: "Compress Image",
    description: "Make images smaller, or hit an exact file-size limit.",
    lead: "Reduce the file size of JPG, PNG and WebP images. Choose a quality, or type the largest size you can accept in KB or MB, and see the estimated result before you compress.",
    intent: "compress",
    glyph: "compress",
    outputs: ["jpg", "png", "webp"],
    keywords: ["reduce", "smaller", "optimise", "kb", "mb", "size"],
  },
};

const FORMAT_NAMES: Record<string, string> = {
  jpeg: "jpg",
  png: "png",
  webp: "webp",
};

const IMAGE_TOOLS: readonly ImageTool[] = registry.list().map((op) => ({
  ...PRESENTATION[op.id],
  status: "available",
  engine: "image",
  operation: op.id,
  category: "images",
  inputs: op.accepts.map((f) => FORMAT_NAMES[f] ?? f),
}));

/** A more telling drawing than the operation's general one, so tools are easy to tell apart. */
const DRAWN: Readonly<
  Record<string, Partial<Pick<ToolBase, "glyph" | "letters">>>
> = {
  "insert-images-in-pdf": { glyph: "place" },
  "insert-image-powerpoint": { glyph: "place" },
  "delete-pdf-pages": { glyph: "trash" },
  "extract-pdf-pages": { glyph: "extract" },
  "rotate-pdf": { glyph: "rotate" },
  "rotate-image": { glyph: "rotate" },
  "ocr-pdf": { glyph: "scan" },
  "pdf-to-word": { letters: "DOC" },
  "add-page-numbers": { glyph: "number" },
  "watermark-pdf": { glyph: "stamp" },
  "pdf-metadata": { glyph: "tag" },
  "remove-metadata": { glyph: "tag" },
  "protect-pdf": { glyph: "lock" },
  "unlock-pdf": { glyph: "unlock" },
  "remove-background": { glyph: "cutout" },
  "crop-image": { glyph: "crop" },
  "word-extract-images": { glyph: "pictures" },
  "powerpoint-extract-images": { glyph: "pictures" },
  "word-remove-metadata": { glyph: "erase" },
  "powerpoint-remove-metadata": { glyph: "erase" },
  "excel-remove-metadata": { glyph: "erase" },
  "clean-csv": { glyph: "erase" },
  "word-find-replace": { glyph: "replace" },
  "consolidate-excel": { glyph: "table" },
  "compress-video": { glyph: "compress" },
  "merge-zip": { glyph: "merge" },
};

const DOC_TOOLS: readonly DocTool[] = DOC_OPS.map((o) => ({
  status: "available",
  engine: "doc",
  operation: o.id,
  slug: o.slug,
  name: o.name,
  description: o.description,
  lead: o.lead,
  category: o.category,
  intent: o.intent,
  glyph: o.glyph,
  ...(o.letters ? { letters: o.letters } : {}),
  ...DRAWN[o.slug],
  inputs: o.accepts.length
    ? o.accepts.map((k) => FORMAT_NAMES[k] ?? k)
    : ["any"],
  outputs: o.outputs,
  ...(o.keywords ? { keywords: o.keywords } : {}),
  minFiles: o.minFiles,
  maxFiles: o.maxFiles,
}));

export const AVAILABLE_TOOLS: readonly AvailableTool[] = [
  ...IMAGE_TOOLS,
  ...DOC_TOOLS,
];

const planned = (t: Omit<PlannedTool, "status">): PlannedTool => ({
  ...t,
  status: "planned",
});

const PLANNED: readonly PlannedTool[] = [
  planned({
    slug: "pdf-to-word",
    name: "PDF to Word",
    description: "Turn PDFs into editable DOCX documents.",
    category: "pdf",
    intent: "convert",
    glyph: "convert",
    letters: "DOC",
    inputs: ["pdf"],
    outputs: ["docx"],
  }),
  planned({
    slug: "edit-pdf",
    name: "Edit PDF",
    description: "Add text, images, shapes and signatures to a PDF.",
    category: "pdf",
    intent: "edit",
    glyph: "edit",
    inputs: ["pdf"],
    outputs: ["pdf"],
  }),
  planned({
    slug: "protect-pdf",
    name: "Protect PDF",
    description: "Add a password to a PDF.",
    category: "pdf",
    intent: "edit",
    glyph: "edit",
    inputs: ["pdf"],
    outputs: ["pdf"],
    keywords: ["password", "encrypt"],
  }),
  planned({
    slug: "unlock-pdf",
    name: "Unlock PDF",
    description: "Remove a PDF password you know.",
    category: "pdf",
    intent: "edit",
    glyph: "edit",
    inputs: ["pdf"],
    outputs: ["pdf"],
    keywords: ["password", "decrypt"],
  }),
  planned({
    slug: "ocr-pdf",
    name: "OCR PDF",
    description: "Make scanned PDFs searchable.",
    category: "pdf",
    intent: "convert",
    glyph: "text",
    inputs: ["pdf"],
    outputs: ["pdf", "txt"],
    keywords: ["scan", "recognise"],
  }),
  planned({
    slug: "crop-image",
    name: "Crop Image",
    description: "Cut images to any size or aspect ratio.",
    category: "images",
    intent: "edit",
    glyph: "image",
    inputs: ["jpg", "png", "webp"],
    outputs: ["jpg", "png", "webp"],
  }),
  planned({
    slug: "word-to-pdf",
    name: "Word to PDF",
    description: "Convert DOCX documents to PDF.",
    category: "word",
    intent: "convert",
    glyph: "convert",
    letters: "PDF",
    inputs: ["docx", "doc"],
    outputs: ["pdf"],
  }),
  planned({
    slug: "powerpoint-to-pdf",
    name: "PowerPoint to PDF",
    description: "Turn PPTX slides into a PDF.",
    category: "powerpoint",
    intent: "convert",
    glyph: "convert",
    letters: "PDF",
    inputs: ["pptx", "ppt"],
    outputs: ["pdf"],
  }),
  planned({
    slug: "excel-to-pdf",
    name: "Excel to PDF",
    description: "Convert spreadsheets to PDF.",
    category: "excel",
    intent: "convert",
    glyph: "convert",
    letters: "PDF",
    inputs: ["xlsx", "xls"],
    outputs: ["pdf"],
  }),
  planned({
    slug: "compress-video",
    name: "Compress Video",
    description: "Make video files smaller to share.",
    category: "video",
    intent: "compress",
    glyph: "compress",
    inputs: ["mp4", "mov", "webm"],
    outputs: ["mp4"],
  }),
  planned({
    slug: "video-converter",
    name: "Video Converter",
    description: "Convert between MP4, WebM and MOV.",
    category: "video",
    intent: "convert",
    glyph: "video",
    inputs: ["mp4", "mov", "webm"],
    outputs: ["mp4", "webm"],
  }),
  planned({
    slug: "audio-converter",
    name: "Audio Converter",
    description: "Convert between MP3, WAV and more.",
    category: "audio",
    intent: "convert",
    glyph: "audio",
    inputs: ["mp3", "wav", "m4a", "ogg"],
    outputs: ["mp3", "wav"],
  }),
];

/** Planned tools, minus anything that has since been implemented: never both at once. */
export const PLANNED_TOOLS: readonly PlannedTool[] = PLANNED.filter(
  (p) => !AVAILABLE_TOOLS.some((t) => t.slug === p.slug),
);

export const ALL_TOOLS: readonly CatalogTool[] = [
  ...AVAILABLE_TOOLS,
  ...PLANNED_TOOLS,
];

/** Short list for the menu and search. The first nine open the directory on the home page. */
export const POPULAR_TOOLS: readonly AvailableTool[] = [
  "compress-pdf",
  "merge-pdf",
  "pdf-to-word",
  "edit-pdf",
  "organize-pdf",
  "word-to-pdf",
  "compress-image",
  "jpg-to-pdf",
  "remove-background",
  "split-pdf",
  "pdf-to-jpg",
  "resize-image",
  "convert-to-webp",
  "merge-word",
  "merge-powerpoint",
  "merge-excel",
  "create-zip",
  "extract-zip",
  "csv-to-json",
].map((slug) => AVAILABLE_TOOLS.find((t) => t.slug === slug)!);

export function toolBySlug(slug: string): CatalogTool | undefined {
  return ALL_TOOLS.find((t) => t.slug === slug);
}

export function toolForOperation(id: OperationId): ImageTool {
  return IMAGE_TOOLS.find((t) => t.operation === id)!;
}

export function toolForDocOp(id: string): DocTool {
  return DOC_TOOLS.find((t) => t.operation === id)!;
}

export function categoryLabel(id: FileCategory): string {
  return CATEGORIES.find((c) => c.id === id)!.label;
}

/** Search by name, description, category, input or output format and intent. */
export function searchTools(
  query: string,
  tools: readonly CatalogTool[] = ALL_TOOLS,
): CatalogTool[] {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...tools];
  const phrase = terms.join(" ");
  /** A tool called what was typed comes before one that only mentions it. */
  const place = (t: CatalogTool) => {
    const name = t.name.toLowerCase();
    if (name === phrase) return 0;
    if (name.startsWith(phrase)) return 1;
    return terms.every((term) => name.includes(term)) ? 2 : 3;
  };
  const found = tools.filter((t) => {
    const hay = [
      t.name,
      t.description,
      categoryLabel(t.category),
      t.intent,
      ...t.inputs,
      ...t.outputs,
      ...(t.keywords ?? []),
    ]
      .join(" ")
      .toLowerCase();
    return terms.every((term) => hay.includes(term));
  });
  return found.sort((a, b) => place(a) - place(b));
}

/** Which category a rejected file belongs to, from its sniffed kind or, failing that, its extension. */
export function categoryForFile(
  kind: FileKind | undefined,
  name: string,
): FileCategory | null {
  if (kind === "pdf") return "pdf";
  if (kind && ["gif", "bmp", "avif", "heic", "tiff", "svg"].includes(kind))
    return "images";
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const byExt: Record<string, FileCategory> = {
    pdf: "pdf",
    doc: "word",
    docx: "word",
    odt: "word",
    ppt: "powerpoint",
    pptx: "powerpoint",
    xls: "excel",
    xlsx: "excel",
    mp4: "video",
    mov: "video",
    webm: "video",
    mkv: "video",
    mp3: "audio",
    wav: "audio",
    m4a: "audio",
    ogg: "audio",
    zip: "archives",
    rar: "archives",
    "7z": "archives",
    csv: "data",
    json: "data",
    xml: "data",
  };
  return byExt[ext] ?? null;
}
