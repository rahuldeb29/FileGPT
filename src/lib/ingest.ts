/**
 * One way in for files. Every import path (page-wide drop, the drop zone, the file picker,
 * "Add files" and clipboard paste) ends in `ingestFiles`, which hands the files to the one
 * workspace that registered itself. With no workspace on the page (e.g. /mcp), the files are
 * held until one registers, so the global drop can navigate home and open them there.
 *
 * DOM-free apart from the `Event`/`DataTransfer` shapes, so it is unit-tested in Node.
 */

export type IngestSource = "drop" | "picker" | "add" | "paste";
export type IngestHandler = (files: File[], source: IngestSource) => void;

let handler: IngestHandler | null = null;
let held: { files: File[]; source: IngestSource } | null = null;
/** Events already turned into an import: one drop never imports twice. */
const seen = new WeakSet<object>();

/** Registers the active workspace. Returns an unregister function (for effect cleanup). */
export function setIngestHandler(fn: IngestHandler): () => void {
  handler = fn;
  if (held) {
    const h = held;
    held = null;
    fn(h.files, h.source);
  }
  return () => {
    if (handler === fn) handler = null;
  };
}

export function hasIngestHandler(): boolean {
  return handler !== null;
}

/**
 * Sends files to the workspace. `origin` is the DOM event they came from; a second call with
 * the same event is ignored. Returns false when nothing was imported.
 */
export function ingestFiles(
  files: readonly File[],
  source: IngestSource,
  origin?: object,
): boolean {
  if (files.length === 0) return false;
  if (origin) {
    if (seen.has(origin)) return false;
    seen.add(origin);
  }
  const list = [...files];
  if (handler) handler(list, source);
  else held = { files: [...(held?.files ?? []), ...list], source };
  return true;
}

/** Test hook. */
export function resetIngest(): void {
  handler = null;
  held = null;
}

/**
 * Distinguishes files dragged in from the operating system from drags that started on this
 * page. A drag that starts inside the document fires `dragstart` here first (a slide, a page,
 * a file row, or an <img>, which Chromium also reports as "Files"); an OS drag never does.
 */
export class DragTracker {
  private internal = false;

  /** `dragstart` anywhere in the document. */
  start(): void {
    this.internal = true;
  }

  /** `dragend` anywhere in the document. */
  end(): void {
    this.internal = false;
  }

  isExternalFileDrag(types: ArrayLike<string> | null | undefined): boolean {
    if (this.internal || !types) return false;
    return Array.from(types).includes("Files");
  }
}

/** Extracts dropped files. Directories and non-file items are skipped. */
export function filesFromTransfer(dt: DataTransfer | null | undefined): File[] {
  if (!dt) return [];
  if (dt.items && dt.items.length) {
    const out: File[] = [];
    for (const item of Array.from(dt.items)) {
      if (item.kind !== "file") continue;
      const entry = (
        item as DataTransferItem & {
          webkitGetAsEntry?: () => { isDirectory: boolean } | null;
        }
      ).webkitGetAsEntry?.();
      if (entry?.isDirectory) continue;
      const f = item.getAsFile();
      if (f) out.push(f);
    }
    return out;
  }
  return Array.from(dt.files ?? []);
}
