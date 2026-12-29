/**
 * PDF.js on the page: rendering pages to images, extracting the text layer and drawing
 * thumbnails. PDF.js parses in its own worker; only canvas painting happens here.
 * Everything stays local: no fonts, CMaps or files are fetched from a remote host.
 */
import { JobFailure, jobError } from "@/core/contracts/job";
import { docOp } from "@/core/docs/ops";
import { parsePages } from "@/core/docs/pages";
import { validateOutputs, type RunInput } from "@/engines/run";
import { pdfSupport } from "./pdfSupport";
import {
  stem,
  type EngineOutput,
  type Progress,
  type ValidatedResult,
} from "@/engines/types";

type PdfJs = typeof import("pdfjs-dist");
type PdfDoc = Awaited<ReturnType<PdfJs["getDocument"]>["promise"]>;

let lib: Promise<PdfJs> | undefined;

function pdfjs(): Promise<PdfJs> {
  return (lib ??= import("pdfjs-dist"));
}

export interface OpenPdf {
  readonly doc: PdfDoc;
  /** Frees the document and terminates its PDF.js worker. */
  close(): void;
}

const startWorker = () =>
  new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), {
    type: "module",
  });
/** One worker that has already loaded PDF.js, for whichever document opens next. */
let spare: Worker | undefined;

/** Loads PDF.js before it is needed, so a page appears sooner once the file is read. */
export function warmPdf(): void {
  void pdfjs().catch(() => {});
  spare ??= startWorker();
}

const shared = new Map<
  Uint8Array,
  { pdf: Promise<OpenPdf>; users: number; timer?: number }
>();

/**
 * Opens a document once for everything that shows it, such as its thumbnail and its pages. It
 * closes shortly after the last of them lets go. The bytes must not change meanwhile.
 */
export async function sharePdf(bytes: Uint8Array): Promise<OpenPdf> {
  let entry = shared.get(bytes);
  if (!entry) {
    entry = { pdf: openPdf(bytes), users: 0 };
    shared.set(bytes, entry);
    entry.pdf.catch(() => shared.delete(bytes));
  }
  const held = entry;
  window.clearTimeout(held.timer);
  held.users++;
  const { doc } = await held.pdf;
  let open = true;
  return {
    doc,
    close() {
      if (!open) return;
      open = false;
      if (--held.users) return;
      held.timer = window.setTimeout(() => {
        shared.delete(bytes);
        void held.pdf.then((pdf) => pdf.close());
      }, 1500);
    },
  };
}

/**
 * Each document gets its own PDF.js worker. With one shared worker port, destroying any
 * document tears the port down and documents opened after it fail to load.
 */
export async function openPdf(
  bytes: Uint8Array,
  password?: string,
  /** Keeps each font's program readable, which Word conversion needs. */
  keepFonts = false,
): Promise<OpenPdf> {
  const m = await pdfjs();
  const port = spare ?? startWorker();
  spare = undefined;
  const worker = m.PDFWorker.create({ port });
  // A copy: PDF.js transfers the buffer to its worker, and the original must stay intact.
  const task = m.getDocument({
    data: bytes.slice(),
    worker,
    password,
    verbosity: 0,
    fontExtraProperties: keepFonts,
    ...pdfSupport(location.origin + "/pdf-core/"),
  });
  const close = () => {
    void task.destroy().finally(() => {
      worker.destroy();
      port.terminate();
    });
  };
  try {
    return { doc: await task.promise, close };
  } catch (err) {
    close();
    const name = (err as { name?: string }).name;
    if (name === "PasswordException")
      throw new JobFailure(
        jobError(
          "PASSWORD_PROTECTED",
          "This PDF is password-protected. Remove the password in the app that made it, then try again.",
        ),
      );
    throw new JobFailure(
      jobError("CORRUPT_FILE", "This PDF couldn't be read. It may be damaged."),
    );
  }
}

const incomplete = new WeakSet<HTMLCanvasElement>();
/**
 * True when PDF.js could not decode a picture and left it out. It draws the rest of the page
 * without an error, so whoever keeps the pixels has to ask.
 */
export const missesPicture = (canvas: HTMLCanvasElement) =>
  incomplete.has(canvas);

/** Largest canvas we paint, in pixels: browsers fail silently above roughly 16k × 16k or 268 MP. */
const MAX_PIXELS = 40_000_000;

export async function renderPage(
  doc: PdfDoc,
  index: number,
  scale: number,
  background = "#ffffff",
  signal?: AbortSignal,
): Promise<HTMLCanvasElement> {
  signal?.throwIfAborted();
  const page = await doc.getPage(index + 1);
  signal?.throwIfAborted();
  let viewport = page.getViewport({ scale });
  const px = viewport.width * viewport.height;
  if (px > MAX_PIXELS)
    viewport = page.getViewport({ scale: scale * Math.sqrt(MAX_PIXELS / px) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const task = page.render({ canvas, canvasContext: ctx, viewport });
  const cancel = () => task.cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    await task.promise;
    signal?.throwIfAborted();
    for (const objects of [page.objs, page.commonObjs])
      for (const [, value] of objects)
        if (value === null) incomplete.add(canvas);
    return canvas;
  } catch (error) {
    canvas.width = canvas.height = 0;
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
    page.cleanup();
  }
}

function toBytes(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject)
          : reject(
              new JobFailure(
                jobError(
                  "ENCODE_FAILED",
                  "The browser couldn't encode this page.",
                ),
              ),
            ),
      mime,
      quality,
    ),
  );
}

const IMAGE_FORMATS = {
  "pdf-to-jpg": { ext: "jpg", mime: "image/jpeg" },
  "pdf-to-png": { ext: "png", mime: "image/png" },
  "pdf-to-webp": { ext: "webp", mime: "image/webp" },
} as const;

/** Run a "main" runtime operation, then validate its outputs like every other operation. */
export async function runMainOp(
  id: string,
  inputs: readonly RunInput[],
  rawParams: unknown,
  progress: Progress,
  signal: AbortSignal,
): Promise<ValidatedResult> {
  const op = docOp(id);
  if (!op || op.runtime !== "main")
    throw new JobFailure(
      jobError("UNKNOWN_OPERATION", `Unknown operation "${id}".`),
    );
  const input =
    id === "pdf-compose" ? inputs.find((i) => i.kind === "pdf") : inputs[0];
  if (!input || input.kind !== "pdf")
    throw new JobFailure(
      jobError("OPERATION_NOT_APPLICABLE", `${op.name} needs a PDF.`),
    );
  const parsed = op.params.safeParse(rawParams ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new JobFailure(
      jobError("INVALID_PARAMS", issue?.message ?? "Invalid settings.", {
        field: issue?.path.join(".") || "params",
      }),
    );
  }
  if (id === "pdf-compose") {
    const { composeFiles } = await import("./compose");
    return composeFiles(inputs, parsed.data, signal, progress);
  }
  if (id === "pdf-protect" || id === "pdf-unlock") {
    const { securePdf } = await import("@/engines/security");
    const { browserQpdf } = await import("./browserSecurity");
    const result = await securePdf(id, input, parsed.data, browserQpdf(signal));
    signal.throwIfAborted();
    const reader = await openPdf(
      result.outputs[0].bytes,
      id === "pdf-protect"
        ? (parsed.data as { password: string }).password
        : undefined,
    );
    try {
      await reader.doc.getPage(1);
    } finally {
      reader.close();
    }
    return result;
  }
  const p = parsed.data as { pages: string; dpi?: string; quality?: number };
  const checkCancel = () => {
    if (signal.aborted)
      throw new JobFailure(jobError("CANCELLED", "Cancelled."));
  };
  const started = Date.now();
  progress(0.02, "Opening the PDF");
  const { doc, close } = await openPdf(
    input.bytes,
    undefined,
    id === "pdf-to-word",
  );
  try {
    const pages = parsePages(p.pages, doc.numPages);
    const base = stem(input.name);
    const outputs: EngineOutput[] = [];
    const notes: string[] = [];
    let facts: Record<string, string | number>;

    if (id === "pdf-ocr") {
      const { recognize } = await import("./ocr");
      outputs.push(
        ...(await recognize(
          input,
          doc,
          pages,
          (parsed.data as { language: string }).language,
          progress,
          signal,
        )),
      );
      notes.push(
        "The original page images remain visible. Recognized words are searchable and can contain errors. Pages with native text were skipped.",
      );
      facts = { Pages: pages.length };
    } else if (id === "pdf-to-word") {
      const { pdfWord } = await import("@/engines/pdfWord");
      const { localFont } = await import("@/engines/pdfFaces");
      const { wordRecognition } = await import("./wordRecognition");
      const settings = parsed.data as { mode: string; language: string };
      const session = wordRecognition(
        input.bytes,
        doc,
        pages,
        settings.language,
        signal,
        progress,
      );
      try {
        outputs.push(
          await pdfWord(input, doc, pages, progress, signal, {
            ...settings,
            scan: session.scan,
            decodeImage: session.decodeImage,
            visual: session.visual,
            notes,
            loadAsset: (path) => localFont("/" + path),
          }),
        );
      } finally {
        session.close();
      }
      if (settings.mode !== "visual")
        notes.push(
          "Check tables, fonts and page breaks in Word." +
            (notes.some((n) => n.includes("read from a scan"))
              ? " Text read from a scan can contain mistakes."
              : ""),
        );
      facts = {
        "Source pages": pages.length,
        Conversion:
          settings.mode === "visual"
            ? "Visual copy (images)"
            : settings.mode === "flow"
              ? "Maximum editability"
              : settings.mode === "ocr"
                ? "OCR conversion"
                : "Preserve layout",
      };
    } else if (id === "pdf-to-excel") {
      const { pdfTables } = await import("@/engines/pdfTables");
      const { file, tables } = await pdfTables(
        input,
        doc,
        pages,
        progress,
        signal,
        notes,
      );
      outputs.push(file);
      facts = { Pages: pages.length, Tables: tables.length };
    } else if (id === "pdf-to-text") {
      const parts: string[] = [];
      let empty = 0;
      for (const [n, i] of pages.entries()) {
        checkCancel();
        progress(
          0.05 + (0.9 * n) / pages.length,
          `Reading page ${i + 1} of ${doc.numPages}`,
        );
        const page = await doc.getPage(i + 1);
        const content = await page.getTextContent();
        let text = "";
        for (const item of content.items) {
          if (!("str" in item)) continue;
          text += item.str + (item.hasEOL ? "\n" : "");
        }
        text = text.replace(/[ \t]+\n/g, "\n").trim();
        if (!text) empty++;
        parts.push(`--- Page ${i + 1} ---\n${text}`);
        page.cleanup();
      }
      const text = parts.join("\n\n") + "\n";
      outputs.push({
        name: `${base}.txt`,
        mime: "text/plain",
        bytes: new TextEncoder().encode(text),
      });
      notes.push(
        "The PDF's text layer, page by page. Reading order follows the PDF and may differ from the visual layout in multi-column pages.",
      );
      if (empty)
        notes.push(
          `${empty} page${empty === 1 ? " has" : "s have"} no text layer. Use OCR PDF to recognize scanned text.`,
        );
      facts = { Pages: pages.length, Characters: text.length };
    } else {
      const fmt = IMAGE_FORMATS[id as keyof typeof IMAGE_FORMATS];
      const dpi = Number(p.dpi ?? 150);
      const quality =
        fmt.mime === "image/png" ? undefined : (p.quality ?? 85) / 100;
      let w = 0;
      let h = 0;
      let missing = false;
      for (const [n, i] of pages.entries()) {
        checkCancel();
        progress(
          0.05 + (0.9 * n) / pages.length,
          `Rendering page ${i + 1} of ${doc.numPages}`,
        );
        const canvas = await renderPage(doc, i, dpi / 72);
        missing ||= missesPicture(canvas);
        w = canvas.width;
        h = canvas.height;
        const bytes = await toBytes(canvas, fmt.mime, quality);
        canvas.width = canvas.height = 0; // release the bitmap now, not at GC
        outputs.push({
          name:
            pages.length === 1 && doc.numPages === 1
              ? `${base}.${fmt.ext}`
              : `${base}-page-${String(i + 1).padStart(String(doc.numPages).length, "0")}.${fmt.ext}`,
          mime: fmt.mime,
          bytes,
        });
      }
      notes.push(
        `Rendered with PDF.js at ${dpi} DPI${quality ? `, quality ${Math.round(quality * 100)}` : ""}. Transparent areas are white.`,
      );
      if (missing)
        notes.push(
          "A picture in this PDF couldn't be decoded, so it is missing from the exported pages.",
        );
      facts = { Pages: pages.length, "Last page size": `${w} × ${h} px` };
    }
    checkCancel();
    progress(1, "Checking the result");
    const result = { outputs, notes, facts };
    const validation = await validateOutputs(id, result);
    return {
      ...result,
      validation,
      durationMs: Date.now() - started,
      inputBytes: input.bytes.length,
      outputBytes: outputs.reduce((s, o) => s + o.bytes.length, 0),
    };
  } finally {
    close();
  }
}

/** Page thumbnails for the page organiser, as object URLs (caller revokes them). */
export async function renderThumbnails(
  bytes: Uint8Array,
  width: number,
  onPage: (index: number, url: string, total: number) => void,
  signal: AbortSignal,
): Promise<number> {
  const { doc, close } = await openPdf(bytes);
  try {
    for (let i = 0; i < doc.numPages && !signal.aborted; i++) {
      const page = await doc.getPage(i + 1);
      const scale = width / page.getViewport({ scale: 1 }).width;
      page.cleanup();
      const canvas = await renderPage(doc, i, scale, undefined, signal);
      const blob = await new Promise<Blob | null>((r) =>
        canvas.toBlob(r, "image/jpeg", 0.8),
      );
      canvas.width = canvas.height = 0;
      if (blob && !signal.aborted)
        onPage(i, URL.createObjectURL(blob), doc.numPages);
    }
    return doc.numPages;
  } finally {
    close();
  }
}
