/**
 * Processing adapters behind the shared DocumentOrganizer. The organizer only knows this
 * interface; PDF.js, pdf-lib, the slide preview worker and the OOXML merge engine stay behind it.
 *
 * - Sources are loaded once and kept (bytes + parsed metadata) until disposed; thumbnails reuse
 *   the loaded document and are cached, so reordering never re-parses anything.
 * - PDF thumbnails render lazily through a small queue (2 at a time) as cards scroll into view.
 * - Export goes through the normal document worker (`runDocJob`) with a plan built from the
 *   organizer sequence.
 */
import { JobFailure, jobError } from "@/core/contracts/job";
import { pdfPlan, pptxPlan } from "@/core/organizer/plan";
import type {
  BlankSpec,
  OrgItem,
  OrgKind,
  OrgState,
} from "@/core/organizer/types";
import type { UKind } from "@/core/docs/kinds";
import type { PptxPreview, SlidePreview } from "@/engines/pptxPreview";
import type { OpenPdf } from "@/lib/pdfRender";
import type {
  PptxPreviewRequest,
  PptxPreviewResponse,
} from "@/worker/pptxPreview.worker";

export interface LoadedSource {
  readonly count: number;
  /** Per item: width/height in the source's own units (points or EMU). */
  readonly dims: readonly { width: number; height: number }[];
  readonly meta: Readonly<Record<string, string>>;
}

export type Preview =
  | { readonly type: "image"; readonly url: string }
  | {
      readonly type: "slide";
      readonly slide: SlidePreview;
      readonly deck: SlideDeck;
    };

export interface SlideDeck {
  readonly width: number;
  readonly height: number;
  /** Object URLs for picture parts, by part path. */
  readonly media: Readonly<Record<string, string>>;
}

export interface OrganizerAdapter {
  readonly kind: OrgKind;
  readonly accepts: UKind;
  readonly noun: { one: string; many: string };
  /** Registry operation used for export. */
  readonly exportOp: "pdf-organize" | "pptx-merge";
  load(id: string, name: string, bytes: Uint8Array): Promise<LoadedSource>;
  /** A preview of item `index` of source `id`, about `width` CSS pixels wide. */
  preview(
    id: string,
    index: number,
    width: number,
    signal: AbortSignal,
  ): Promise<Preview>;
  /** Engine plan for the current sequence (optionally only some items). */
  plan(
    state: OrgState,
    only?: Iterable<string>,
  ): { sourceIds: readonly string[]; entries: readonly unknown[] };
  /** Size for a new blank item placed next to `neighbour`. */
  defaultBlank(state: OrgState, neighbour: OrgItem | null): BlankSpec;
  dispose(id: string): void;
  disposeAll(): void;
}

const abortError = () =>
  new JobFailure(jobError("CANCELLED", "Preview cancelled."));

/* ---------------------------------------------------------------- render queue */

/** Runs at most `concurrency` tasks at once; queued tasks whose signal aborts are dropped. */
export class RenderQueue {
  private running = 0;
  private readonly waiting: {
    run: () => Promise<void>;
    signal: AbortSignal;
  }[] = [];
  constructor(private readonly concurrency = 2) {}

  add<T>(task: () => Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.waiting.push({
        signal,
        run: () => task().then(resolve, reject),
      });
      signal.addEventListener("abort", () => reject(abortError()), {
        once: true,
      });
      this.pump();
    });
  }

  private pump(): void {
    while (this.running < this.concurrency && this.waiting.length) {
      const next = this.waiting.shift()!;
      if (next.signal.aborted) continue;
      this.running++;
      void next.run().finally(() => {
        this.running--;
        this.pump();
      });
    }
  }
}

/** Object-URL cache with least-recently-used eviction (URLs are revoked when evicted). */
class UrlCache {
  private readonly map = new Map<string, string>();
  constructor(private readonly limit: number) {}
  get(key: string): string | undefined {
    const v = this.map.get(key);
    if (v) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }
  set(key: string, url: string): void {
    this.map.set(key, url);
    while (this.map.size > this.limit) {
      const [k, v] = this.map.entries().next().value as [string, string];
      URL.revokeObjectURL(v);
      this.map.delete(k);
    }
  }
  dropPrefix(prefix: string): void {
    for (const [k, v] of [...this.map])
      if (k.startsWith(prefix)) {
        URL.revokeObjectURL(v);
        this.map.delete(k);
      }
  }
}

/* ---------------------------------------------------------------- PDF */

export function createPdfAdapter(): OrganizerAdapter {
  const bytesById = new Map<string, Uint8Array>();
  const open = new Map<string, Promise<OpenPdf>>(); // at most 3 open documents
  const cache = new UrlCache(800);
  const queue = new RenderQueue(2);
  const render = () => import("@/lib/pdfRender");

  const docFor = (id: string): Promise<OpenPdf> => {
    let p = open.get(id);
    if (p) {
      open.delete(id);
      open.set(id, p);
      return p;
    }
    const bytes = bytesById.get(id);
    if (!bytes)
      return Promise.reject(
        new JobFailure(jobError("INTERNAL", "Source not loaded.")),
      );
    p = render().then((m) => m.openPdf(bytes));
    open.set(id, p);
    while (open.size > 3) {
      const [k, old] = open.entries().next().value as [
        string,
        Promise<OpenPdf>,
      ];
      open.delete(k);
      void old.then(
        (o) => o.close(),
        () => {},
      );
    }
    return p;
  };

  return {
    kind: "pdf",
    accepts: "pdf",
    noun: { one: "page", many: "pages" },
    exportOp: "pdf-organize",
    async load(id, _name, bytes) {
      bytesById.set(id, bytes);
      const { doc } = await docFor(id);
      const dims: { width: number; height: number }[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const vp = page.getViewport({ scale: 1 });
        dims.push({ width: vp.width, height: vp.height });
        page.cleanup();
      }
      const meta: Record<string, string> = {
        Pages: String(doc.numPages),
      };
      const first = dims[0];
      if (first)
        meta["First page"] =
          `${Math.round((first.width / 72) * 25.4)} × ${Math.round((first.height / 72) * 25.4)} mm`;
      try {
        const info = (await doc.getMetadata()).info as Record<string, unknown>;
        if (typeof info.Title === "string" && info.Title)
          meta.Title = info.Title;
        if (typeof info.Author === "string" && info.Author)
          meta.Author = info.Author;
        if (info.IsAcroFormPresent) meta.Form = "Has form fields";
      } catch {
        /* metadata is optional */
      }
      return { count: doc.numPages, dims, meta };
    },
    async preview(id, index, width, signal) {
      const w = Math.min(1600, Math.round(width));
      const key = `${id}:${index}:${w}`;
      const hit = cache.get(key);
      if (hit) return { type: "image", url: hit };
      const url = await queue.add(async () => {
        if (signal.aborted) throw abortError();
        const { doc } = await docFor(id);
        const page = await doc.getPage(index + 1);
        const scale = w / page.getViewport({ scale: 1 }).width;
        page.cleanup();
        const canvas = await (
          await render()
        ).renderPage(doc, index, scale, undefined, signal);
        const blob = await new Promise<Blob | null>((r) =>
          canvas.toBlob(r, "image/jpeg", 0.82),
        );
        canvas.width = canvas.height = 0;
        if (signal.aborted) throw abortError();
        if (!blob)
          throw new JobFailure(
            jobError("ENCODE_FAILED", "This page couldn't be previewed."),
          );
        return URL.createObjectURL(blob);
      }, signal);
      cache.set(key, url);
      return { type: "image", url };
    },
    plan: (state, only) => pdfPlan(state, only),
    defaultBlank: (_state, neighbour) =>
      neighbour
        ? neighbour.blank
          ? neighbour.blank
          : neighbour.rotation % 180
            ? { width: neighbour.height, height: neighbour.width }
            : { width: neighbour.width, height: neighbour.height }
        : { width: 595.28, height: 841.89 },
    dispose(id) {
      bytesById.delete(id);
      cache.dropPrefix(`${id}:`);
      const p = open.get(id);
      open.delete(id);
      void p?.then(
        (o) => o.close(),
        () => {},
      );
    },
    disposeAll() {
      for (const id of [...bytesById.keys()]) this.dispose(id);
    },
  };
}

/* ---------------------------------------------------------------- PowerPoint */

function buildPreviewInWorker(
  bytes: Uint8Array,
  name: string,
): Promise<PptxPreview> {
  const worker = new Worker(
    new URL("../../worker/pptxPreview.worker.ts", import.meta.url),
    { type: "module" },
  );
  return new Promise<PptxPreview>((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.terminate();
      reject(
        new JobFailure(jobError("TIMEOUT", `"${name}" took too long to read.`)),
      );
    }, 120_000);
    worker.onmessage = (e: MessageEvent<PptxPreviewResponse>) => {
      clearTimeout(timer);
      worker.terminate();
      if (e.data.ok) resolve(e.data.preview);
      else reject(new JobFailure(e.data.error));
    };
    worker.onerror = () => {
      clearTimeout(timer);
      worker.terminate();
      reject(
        new JobFailure(
          jobError("WORKER_CRASHED", `"${name}" couldn't be read.`),
        ),
      );
    };
    // A copy: the original bytes stay with the organizer for export.
    const msg: PptxPreviewRequest = { bytes: bytes.slice(), name };
    worker.postMessage(msg, [msg.bytes.buffer as ArrayBuffer]);
  });
}

const emuToCm = (v: number) => (v / 360000).toFixed(1);

export function createPptxAdapter(): OrganizerAdapter {
  const decks = new Map<
    string,
    { preview: PptxPreview; deck: SlideDeck; urls: string[] }
  >();
  return {
    kind: "pptx",
    accepts: "pptx",
    noun: { one: "slide", many: "slides" },
    exportOp: "pptx-merge",
    async load(id, name, bytes) {
      const preview = await buildPreviewInWorker(bytes, name);
      if (preview.slides.length === 0)
        throw new JobFailure(
          jobError("UNSUPPORTED_FORMAT", `"${name}" has no slides.`),
        );
      const urls: string[] = [];
      const media: Record<string, string> = {};
      for (const [k, m] of Object.entries(preview.media)) {
        const url = URL.createObjectURL(
          new Blob([m.bytes as BlobPart], { type: m.mime }),
        );
        urls.push(url);
        media[k] = url;
      }
      decks.set(id, {
        preview,
        urls,
        deck: { width: preview.width, height: preview.height, media },
      });
      const ratio = preview.width / preview.height;
      return {
        count: preview.slides.length,
        dims: preview.slides.map(() => ({
          width: preview.width,
          height: preview.height,
        })),
        meta: {
          Slides: String(preview.slides.length),
          "Slide size": `${emuToCm(preview.width)} × ${emuToCm(preview.height)} cm (${Math.abs(ratio - 16 / 9) < 0.02 ? "16:9" : Math.abs(ratio - 4 / 3) < 0.02 ? "4:3" : ratio.toFixed(2) + ":1"})`,
          ...(preview.title ? { Title: preview.title } : {}),
          "Slide masters": String(preview.masters),
          "Slides with notes": String(
            preview.slides.filter((s) => s.hasNotes).length,
          ),
          ...(preview.slides.some((s) => s.hidden)
            ? {
                "Hidden slides": String(
                  preview.slides.filter((s) => s.hidden).length,
                ),
              }
            : {}),
        },
      };
    },
    async preview(id, index) {
      const d = decks.get(id);
      const slide = d?.preview.slides[index];
      if (!d || !slide)
        throw new JobFailure(jobError("INTERNAL", "Slide not loaded."));
      return { type: "slide", slide, deck: d.deck };
    },
    plan: (state, only) => pptxPlan(state, only),
    // Blank slides use the destination (first) presentation's slide size and blank layout.
    defaultBlank: (state) => {
      const first = state.sources[0];
      const d = first ? decks.get(first.id) : undefined;
      return d
        ? { width: d.preview.width, height: d.preview.height }
        : { width: 12192000, height: 6858000 };
    },
    dispose(id) {
      decks.get(id)?.urls.forEach((u) => URL.revokeObjectURL(u));
      decks.delete(id);
    },
    disposeAll() {
      for (const id of [...decks.keys()]) this.dispose(id);
    },
  };
}

export const adapterFor = (kind: OrgKind): OrganizerAdapter =>
  kind === "pdf" ? createPdfAdapter() : createPptxAdapter();
