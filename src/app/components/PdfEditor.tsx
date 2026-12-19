"use client";
import { PdfPair } from "./PdfPair";
import { useEffect, useRef, useState } from "react";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { frame, PdfInline } from "./PdfInline";
import { regions } from "@/lib/pdfRegions";
import { editPdf, type Edit } from "@/engines/pdfEdit";
import { openPdf, type OpenPdf } from "@/lib/pdfRender";
import { DownloadIcon, FileIcon } from "./icons";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  LayersIcon,
  RedoIcon,
  UndoIcon,
} from "./organizer/icons";
import styles from "./organizer/Editor.module.css";

type View = {
  reader: OpenPdf;
  original: PDFDocument;
  bytes: Uint8Array;
  changes: Edit[];
};
function Thumbnail({
  reader,
  page,
  selected,
  disabled,
  onClick,
}: {
  reader: OpenPdf;
  page: number;
  selected: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const preview = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const target = preview.current!;
    const rail = button.current?.parentElement;
    let live = true;
    let cancel: (() => void) | undefined;
    target.replaceChildren();
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        void reader.doc
          .getPage(page + 1)
          .then(async (p) => {
            if (!live) return;
            // Keep very tall and landscape pages inside the thumbnail bounds.
            const v = p.getViewport({ scale: 1 });
            const viewport = p.getViewport({
              scale: Math.min(188 / v.width, 260 / v.height),
            });
            const canvas = document.createElement("canvas");
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            const task = p.render({ canvas, viewport });
            cancel = () => task.cancel();
            await task.promise;
            if (live) target.replaceChildren(canvas);
          })
          .catch(() => {
            if (live) target.textContent = "Preview unavailable";
          });
      },
      { root: rail, rootMargin: "200px" },
    );
    observer.observe(target);
    return () => {
      live = false;
      cancel?.();
      observer.disconnect();
    };
  }, [reader, page]);
  useEffect(() => {
    const el = button.current,
      rail = el?.parentElement;
    if (!selected || !el || !rail) return;
    const top = el.offsetTop;
    if (
      top < rail.scrollTop ||
      top + el.clientHeight > rail.scrollTop + rail.clientHeight
    ) {
      rail.scrollTo({ top: top - (rail.clientHeight - el.clientHeight) / 2 });
    }
  }, [selected]);
  return (
    <button
      ref={button}
      onClick={onClick}
      aria-label={"Page " + (page + 1)}
      disabled={disabled}
      aria-current={selected ? "page" : undefined}
    >
      <span ref={preview} />
      {page + 1}
    </button>
  );
}

const modes = {
  Text: "M4 8V5h16v3M12 5v14M9 19h6",
  "Add text": "M3 8V5h13v3M9.5 5v14M6.5 19h6M15 14h7M18.5 10.5v7",
  "Form field": "M3 6h18v12H3zM7 9v6M10 12h7",
  Rectangle: "M3 5h18v14H3z",
  Highlight: "M4 18l4-4 2 2-4 4H4zM6 12 16 2l6 6-10 10zM3 21h14",
  Image:
    "M3 4h18v16H3zM3 17l5-6 5 5 3-3 5 5M15 8a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0",
  Signature: "M2 16C8 12 14 4 9 4 5 4 2 23 11 13q4-5 2 2 3-4 4 0l5-3M3 20h18",
} as const;

export default function PdfEditor({
  bytes,
  name,
  leave,
  ocr,
  onContinue,
}: {
  bytes: Uint8Array;
  name: string;
  leave: () => void;
  ocr: () => void;
  onContinue?: ((files: File[]) => void) | undefined;
}) {
  const [comparing, compare] = useState(false);
  const [recognition, status] = useState("");
  const [page, setPage] = useState(0);
  const [railOpen, showRail] = useState(
    () =>
      typeof window !== "undefined" && matchMedia("(min-width: 768px)").matches,
  );
  const [inspectorOpen, showInspector] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [fitting, setFitting] = useState<"auto" | "width" | "page" | "manual">(
    "auto",
  );
  const [history, setHistory] = useState<Edit[][]>([[]]);
  const [at, setAt] = useState(0);
  const [draft, setDraft] = useState<Edit | null>(null);
  const [view, setView] = useState<View>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [mode, choose] = useState<
    NonNullable<Edit["graphic"]> | "Text" | "Add text" | "Form field"
  >("Text");
  const [image, picture] = useState<{
    bytes: Uint8Array<ArrayBuffer>;
    ratio: number;
  }>();
  const [layout, setLayout] = useState<{
    width: number;
    height: number;
    items: Edit[];
    barriers: { x: number; top: number; bottom: number }[];
    scan: boolean;
    page: number;
    zoom: number;
    changes: Edit[];
    canAdd: boolean;
    transform: number[];
  }>();
  const host = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [faceLabel, report] = useState("");
  const [warning, warn] = useState("");
  const [click, setClick] = useState(0);
  const applying = useRef(false);
  const [source, attach] = useState<View>();
  const preview = useRef<{ changes: Edit[]; bytes: Uint8Array } | undefined>(
    undefined,
  );
  const scans = useRef(new Map<number, Edit[]>());
  const layers = useRef(
    new Map<number, Promise<Awaited<ReturnType<typeof regions>>>>(),
  );
  useEffect(() => {
    let live = true;
    let opened: OpenPdf | undefined;
    layers.current.clear();
    scans.current.clear();
    void (async () => {
      const original = await PDFDocument.load(bytes, { updateMetadata: false });
      const reader = await openPdf(bytes);
      if (!live) return reader.close();
      opened = reader;
      const first = await reader.doc.getPage(1);
      if (!live) return;
      const width = host.current?.clientWidth;
      if (width)
        setZoom(
          Math.min(
            1,
            Math.max(0.1, (width - 32) / first.getViewport({ scale: 1 }).width),
          ),
        );
      attach({ reader, original, bytes, changes: [] });
    })().catch(() => {
      if (live)
        setError("Unable to open this PDF. Check its encryption and format.");
    });
    return () => {
      live = false;
      opened?.close();
    };
  }, [bytes]);
  const changes = history[at];
  useEffect(() => {
    let live = true;
    if (!source || source.bytes !== bytes) return;
    let current: OpenPdf | undefined;
    void (async () => {
      if (!changes.length) {
        if (live) setView({ ...source, changes });
        return;
      }
      const output =
        preview.current?.changes === changes
          ? preview.current.bytes
          : await editPdf(bytes, changes);
      const original = source.original;
      const reader = await openPdf(output);
      if (!live) return reader.close();
      current = reader;
      setView({ reader, original, bytes: output, changes });
    })().catch(() => {
      if (live)
        setError("Unable to open this PDF. Check its encryption and format.");
    });
    return () => {
      live = false;
      current?.close();
    };
  }, [bytes, changes, source]);
  useEffect(() => {
    if (!source || !view || view.changes !== changes) return;
    let live = true;
    const controller = new AbortController();
    let stopRender: (() => void) | undefined;
    void (async () => {
      const p = await view.reader.doc.getPage(page + 1);
      const viewport = p.getViewport({ scale: zoom });
      if (viewport.width * viewport.height > 20000000) throw Error();
      const canvas = document.createElement("canvas");
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        Math.sqrt(20000000 / (viewport.width * viewport.height)),
      );
      canvas.width = Math.ceil(viewport.width * ratio);
      canvas.height = Math.ceil(viewport.height * ratio);
      canvas.style.width = viewport.width + "px";
      canvas.style.height = viewport.height + "px";
      if (!live) return;
      const rendering = p.render({
        canvas,
        viewport,
        transform: [
          canvas.width / viewport.width,
          0,
          0,
          canvas.height / viewport.height,
          0,
          0,
        ],
      });
      stopRender = () => rendering.cancel();
      await rendering.promise;
      if (!live || !sheet.current) return;
      sheet.current.replaceChildren(canvas);
      if (!layers.current.has(page))
        layers.current.set(
          page,
          source.reader.doc
            .getPage(page + 1)
            .then((original) => regions(source.original, page, original)),
        );
      const {
        items: all,
        barriers,
        hasNative,
        image,
      } = await layers.current.get(page)!;
      if (!live) return;
      const onPage = changes.filter((c) => c.page === page);
      const items = all.filter((c) => !onPage.some((e) => e.key === c.key));
      status("");
      setLayout({
        page,
        zoom,
        changes,
        transform: viewport.transform,
        canAdd: !p.rotate && p.view[0] === 0 && p.view[1] === 0,
        width: viewport.width,
        height: viewport.height,
        items: [
          ...items,
          ...onPage.filter((c) => c.text || c.graphic || c.field),
        ],
        barriers,
        scan: !hasNative,
      });
      if (
        p.rotate ||
        p.view[0] ||
        p.view[1] ||
        (!image && (hasNative || all.some((i) => i.existingField)))
      )
        return;
      status("Recognizing text locally…");
      try {
        const { scanPage } = await import("@/lib/editOcr");
        const words =
          scans.current.get(page) ??
          (await scanPage(bytes, page, controller.signal));
        if (!live) return;
        scans.current.set(page, words);
        const found = words.filter(
          (w) =>
            !onPage.some((e) => e.key === w.key) &&
            ![...items, ...onPage].some(
              (e) =>
                w.x + w.width / 2 >= e.x - 2 &&
                w.x + w.width / 2 <= e.x + e.width + 2 &&
                Math.abs(w.y - e.y) < Math.max(w.size, e.size) * 0.65,
            ),
        );
        setLayout((old) =>
          old && old.page === page
            ? { ...old, items: [...old.items, ...found] }
            : old,
        );
        status(
          (hasNative ? "Mixed page" : "Scan") +
            " · " +
            found.length +
            " OCR words · estimated fonts and backgrounds",
        );
      } catch {
        if (live)
          status("Recognition unavailable. Try local OCR or use Add text.");
      }
    })().catch(() => {
      if (live)
        setError("This page could not be rendered. Try a smaller zoom.");
    });
    return () => {
      live = false;
      stopRender?.();
      controller.abort();
    };
  }, [view, page, zoom, changes, bytes, source]);
  function update(patch: Partial<Edit>) {
    setDraft((d) => (d ? { ...d, ...patch } : null));
  }
  function room(d: Edit) {
    if (!layout || d.typography?.rotation || d.align === "center")
      return d.width;
    const rect = view?.original.getPage(page).getCropBox();
    const peers = layout.items.filter(
      (c) =>
        c.key !== d.key &&
        Math.abs(c.y - d.y) < Math.max(c.size, d.size) * 0.82,
    );
    const lines = layout.barriers.filter(
      (l) => l.bottom < d.y + d.size * 0.65 && l.top > d.y,
    );
    const left = Math.max(
      ...lines.filter((l) => l.x <= d.x).map((l) => l.x + 1),
      rect?.x ?? 0,
      ...peers.filter((c) => c.x < d.x).map((c) => c.x + c.width + 1),
    );
    const right = Math.min(
      ...lines.filter((l) => l.x >= d.x + d.width - 0.5).map((l) => l.x - 1),
      (rect?.x ?? 0) + (rect?.width ?? layout.width / zoom),
      ...peers.filter((c) => c.x > d.x).map((c) => c.x - 1),
    );
    const reverse = d.align === "right";
    const span = reverse ? d.x + d.width - left : right - d.x;
    if (d.typography?.link)
      return Math.max(d.width, Math.min(span, d.typography.link[2] - d.x));
    return Math.max(0, span);
  }
  async function apply() {
    if (!draft || busy || applying.current) return;
    const current = layout?.items.find((e) => e.key === draft.key);
    if (draft === current) {
      setDraft(null);
      return;
    }
    const next = [
      ...changes.filter((c) => c.page !== page || c.key !== draft.key),
      draft.graphic ? draft : { ...draft, room: room(draft) },
    ];
    await commit(next);
  }
  async function commit(next: Edit[]) {
    if (applying.current) return;
    applying.current = true;
    setBusy(true);
    try {
      const metrics = new Map<
        string,
        { width: number; approx: boolean; label?: string }
      >();
      const output = await editPdf(bytes, next, metrics);
      next = next.map((c) => ({
        ...c,
        width: metrics.get(c.page + ":" + c.key)?.width ?? c.width,
      }));
      const approximation = [...metrics.values()].find((m) => m.approx);
      warn(approximation ? "Approximate font · " + approximation.label : "");
      const checked = await PDFDocument.load(output, { updateMetadata: false });
      if (checked.getPageCount() !== source?.original.getPageCount())
        throw Error("Page count changed. The edit was not applied.");
      preview.current = { changes: next, bytes: output };
      setHistory([...history.slice(0, at + 1), next]);
      setAt(at + 1);
      setDraft(null);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cannot apply this edit.");
    } finally {
      applying.current = false;
      setBusy(false);
    }
  }
  const pages = view?.reader.doc.numPages ?? 0;
  const ready =
    layout?.page === page && layout.zoom === zoom && layout.changes === changes;
  const matches =
    ready && query
      ? layout.items.filter(
          (c) => !c.cover && !c.field && c.text.includes(query),
        )
      : [];
  function replace() {
    const updates = matches.map((c) => ({
      ...c,
      room: room(c),
      text: c.text.split(query).join(replacement),
    }));
    void commit([
      ...changes.filter(
        (c) => !updates.some((u) => u.key === c.key && u.page === c.page),
      ),
      ...updates,
    ]);
  }
  function jump(index: number) {
    if (draft || busy || index < 0 || index >= pages) return;
    setError("");
    setPage(index);
    host.current?.scrollTo(0, 0);
    if (!matchMedia("(min-width: 768px)").matches) showRail(false);
  }
  // Keep fitted pages in view across panel changes, rotation and mixed page sizes.
  useEffect(() => {
    const frame = host.current;
    if (!frame || !layout || fitting === "manual" || layout.page !== page)
      return;
    const observer = new ResizeObserver(() => {
      if (!frame.clientWidth || !frame.clientHeight) return;
      const next = Math.max(
        0.1,
        Math.min(
          fitting === "auto" ? 1 : 3,
          ((frame.clientWidth - 32) * layout.zoom) / layout.width,
          fitting === "page"
            ? ((frame.clientHeight - 32) * layout.zoom) / layout.height
            : 3,
        ),
      );
      setZoom((previous) =>
        Math.abs(previous - next) < 0.0001 ? previous : next,
      );
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [fitting, layout, page]);
  function download() {
    if (!view) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([view.bytes as BlobPart], { type: "application/pdf" }),
    );
    link.download = name.replace(/\.pdf$/i, "") + "-edited.pdf";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  const btn = styles.control;
  const showTools = inspectorOpen || !!draft;
  const comparison = comparing && at > 0;
  return (
    <section
      className={styles.editor}
      data-testid="pdf-editor"
      spellCheck={false}
      aria-label="PDF editor"
    >
      <div className={styles.header}>
        <button
          className={btn}
          onClick={leave}
          aria-label="Close"
          title="Close editor"
          disabled={busy}
        >
          <CloseIcon />
        </button>
        <FileIcon size={18} className="hidden shrink-0 text-cat-pdf sm:block" />
        <strong
          className="mr-auto min-w-0 truncate text-sm font-semibold"
          title={name}
        >
          {name}
        </strong>
        <button
          className={btn}
          disabled={!at || !!draft || busy}
          onClick={() => setAt(at - 1)}
          title="Undo"
        >
          <UndoIcon />
          <span className="max-md:sr-only">Undo</span>
        </button>
        <button
          className={btn}
          disabled={at === history.length - 1 || !!draft || busy}
          onClick={() => setAt(at + 1)}
          title="Redo"
        >
          <RedoIcon />
          <span className="max-md:sr-only">Redo</span>
        </button>
        {onContinue && view && at > 0 && !draft && (
          <button
            className={btn}
            disabled={busy || view.changes !== changes}
            onClick={() =>
              onContinue([
                new File(
                  [view.bytes as BlobPart],
                  name.replace(/\.pdf$/i, "") + "-edited.pdf",
                  { type: "application/pdf" },
                ),
              ])
            }
          >
            Use edited PDF
          </button>
        )}
        {at > 0 && !draft && (
          <button className={btn} onClick={() => compare(!comparing)}>
            {comparing ? "Return to editing" : "Compare edits"}
          </button>
        )}

        <button
          className={styles.primary}
          disabled={view?.changes !== changes || !!draft || busy}
          onClick={download}
        >
          <DownloadIcon size={16} />
          Save PDF
        </button>
      </div>
      {error && (
        <p role="alert" className="bg-bad-soft px-4 py-2 text-sm text-bad">
          {error}
        </p>
      )}
      <p className="empty:hidden border-b border-line px-4 py-2 text-sm text-muted">
        {recognition && (
          <span className="font-medium" role="status">
            {recognition} ·{" "}
          </span>
        )}
        {recognition.startsWith("Recognition unavailable") && (
          <button className={btn} onClick={ocr}>
            Run local OCR
          </button>
        )}
        {warning}
        {changes.some((c) => c.cover) &&
          "Visual replacements keep recoverable original content. This is not secure redaction."}
      </p>

      {comparison && view && (
        <PdfPair before={bytes} after={view.bytes} initial={page} />
      )}
      <div hidden={comparison}>
        <div className={styles.navigation} data-pdf-controls>
          <button
            className={btn}
            aria-expanded={railOpen}
            aria-label="Pages"
            title="Show or hide pages"
            onClick={() => showRail(!railOpen)}
          >
            <LayersIcon />
            <span className="hidden md:inline">Pages</span>
          </button>
          <div role="group" aria-label="Page navigation">
            <button
              className={btn}
              disabled={!page || !!draft || busy}
              onClick={() => jump(page - 1)}
              aria-label="Previous"
              title="Previous page"
            >
              <ChevronLeftIcon />
            </button>
            <input
              type="number"
              aria-label="Go to page"
              key={page}
              min={1}
              max={pages}
              defaultValue={page + 1}
              disabled={!!draft || busy || !pages}
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") {
                  event.currentTarget.value = String(page + 1);
                  event.currentTarget.blur();
                }
              }}
              onBlur={(event) => {
                const target = event.currentTarget;
                if (target.value && target.validity.valid)
                  jump(target.valueAsNumber - 1);
                else target.value = String(page + 1);
              }}
            />{" "}
            / {pages || "…"}
            <button
              className={btn}
              disabled={page + 1 >= pages || !!draft || busy}
              onClick={() => jump(page + 1)}
              aria-label="Next"
              title="Next page"
            >
              <ChevronRightIcon />
            </button>
          </div>
          <div role="group" aria-label="Zoom controls">
            <button
              className={btn}
              disabled={zoom <= 0.1}
              onClick={() => {
                setFitting("manual");
                setZoom(Math.max(0.1, zoom - 0.25));
              }}
              aria-label="Zoom out"
              title="Zoom out"
            >
              −
            </button>
            <span>{Math.round(zoom * 100)}%</span>
            <button
              className={btn}
              disabled={zoom >= 3}
              onClick={() => {
                setFitting("manual");
                setZoom(Math.min(3, zoom + 0.25));
              }}
              aria-label="Zoom in"
              title="Zoom in"
            >
              +
            </button>
          </div>
          <div role="group" aria-label="Page fitting">
            <button
              className={btn}
              disabled={!ready}
              aria-pressed={fitting === "width"}
              onClick={() => setFitting("width")}
            >
              Fit width
            </button>
            <button
              className={btn}
              disabled={!ready}
              aria-pressed={fitting === "page"}
              onClick={() => setFitting("page")}
            >
              Fit page
            </button>
          </div>
          <button
            className={btn}
            disabled={!!draft}
            aria-expanded={showTools}
            onClick={() => showInspector(!showTools)}
            title="Show or hide editing tools"
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              aria-hidden
            >
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <path d="M15 4v16" />
            </svg>
            Tools
          </button>
        </div>
        <div className={styles.stage}>
          {railOpen && (
            <aside className={styles.rail} aria-label="Pages">
              {view &&
                Array.from({ length: pages }, (_, i) => (
                  <Thumbnail
                    key={i}
                    reader={view.reader}
                    page={i}
                    selected={page === i}
                    disabled={!!draft || busy}
                    onClick={() => jump(i)}
                  />
                ))}
            </aside>
          )}
          {showTools && (
            <aside
              className={styles.inspector}
              aria-label="Editing tools"
              data-pdf-controls
            >
              <h3>
                {draft
                  ? (draft.graphic ??
                    (draft.field ? "Form field" : "Text settings"))
                  : "Edit PDF"}
              </h3>
              {!draft && (
                <div className={styles.modes}>
                  {Object.entries(modes).map(([m, path]) => (
                    <button
                      key={m}
                      className={btn}
                      aria-pressed={mode === m}
                      onClick={() => choose(m as keyof typeof modes)}
                    >
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        fill="none"
                        aria-hidden
                      >
                        <path d={path} />
                      </svg>
                      {m}
                    </button>
                  ))}
                  {(mode === "Image" || mode === "Signature") && (
                    <label className="mt-2 block w-full text-sm">
                      Choose a{" "}
                      {mode === "Signature" ? "signature image" : "picture"},
                      then click the page{" "}
                      <input
                        type="file"
                        accept="image/jpeg,image/png"
                        className="mt-2 w-full text-xs file:mr-2 file:rounded-lg file:bg-paper-deep file:p-2"
                        onChange={async (e) => {
                          picture(undefined);
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            if (file.size > 10000000) throw Error();
                            const bitmap = await createImageBitmap(file);
                            const ratio = bitmap.height / bitmap.width;
                            bitmap.close();
                            picture({
                              bytes: new Uint8Array(await file.arrayBuffer()),
                              ratio,
                            });
                            setError("");
                          } catch {
                            setError("Choose a valid PNG or JPEG under 10 MB.");
                          }
                        }}
                      />
                    </label>
                  )}
                </div>
              )}
              {!draft && (
                <details className="mt-3 border-t border-line pt-3 text-[13px]">
                  <summary className="cursor-pointer">
                    Find and replace on this page
                  </summary>
                  <div className="mt-3 flex flex-col gap-2">
                    <input
                      aria-label="Find"
                      placeholder="Find"
                      className="min-w-0 rounded-lg border border-line-strong px-2 py-2"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    <input
                      aria-label="Replace with"
                      placeholder="Replace with"
                      className="min-w-0 rounded-lg border border-line-strong px-2 py-2"
                      value={replacement}
                      onChange={(e) => setReplacement(e.target.value)}
                    />
                    <button
                      className={btn}
                      disabled={busy || !matches.length}
                      onClick={replace}
                    >
                      Replace in {matches.length} editable lines
                    </button>
                  </div>
                </details>
              )}

              {draft && (
                <div data-pdf-controls className={styles.draft}>
                  {draft.typography && (
                    <span
                      className="w-full text-xs leading-relaxed text-muted"
                      data-testid="detected-font"
                    >
                      {draft.typography.face.name} ·{" "}
                      {Number(draft.size.toFixed(2))} pt{" "}
                      {draft.typography.face.subset
                        ? "· subset"
                        : draft.typography.face.embedded
                          ? "· embedded"
                          : ""}{" "}
                      {faceLabel && " · " + faceLabel}
                    </span>
                  )}
                  {!!draft.typography?.spans.length && !draft.cover && (
                    <span className="text-xs text-ok">
                      Native text replacement
                    </span>
                  )}
                  {draft.cover && (
                    <strong className="text-sm text-warn">
                      {draft.confidence !== undefined &&
                        "Estimated scan typography. "}
                      Visual replacement only. Original content remains.{" "}
                      {draft.confidence !== undefined &&
                        "OCR " +
                          Math.round(draft.confidence) +
                          "%" +
                          (draft.confidence < 75
                            ? " · check uncertain word"
                            : "")}
                    </strong>
                  )}
                  {draft.existingField && (
                    <span className="text-sm font-medium">
                      Fill field {draft.existingField}
                    </span>
                  )}
                  {(draft.graphic || draft.field) && !draft.existingField && (
                    <button
                      className={btn}
                      onClick={() =>
                        commit(changes.filter((c) => c.key !== draft.key))
                      }
                    >
                      Delete object
                    </button>
                  )}
                  {!draft.existingField && (
                    <>
                      <select
                        hidden={!!draft.graphic}
                        aria-label="Font"
                        value={draft.font}
                        className={btn}
                        onChange={(e) =>
                          update({ font: e.target.value as Edit["font"] })
                        }
                      >
                        {Object.values(StandardFonts)
                          .slice(0, 12)
                          .map((f) => (
                            <option key={f} value={f}>
                              {draft.typography?.face.fallback === f
                                ? "Match original"
                                : f}
                            </option>
                          ))}
                      </select>
                      {!draft.graphic &&
                        ["Bold", "Italic"].map((style) => (
                          <button
                            key={style}
                            className={
                              btn +
                              " aria-pressed:bg-ink aria-pressed:text-surface"
                            }
                            aria-pressed={
                              draft.font.includes(style) ||
                              (style === "Italic" &&
                                draft.font.includes("Oblique"))
                            }
                            onClick={() => {
                              const base = draft.font.split("-")[0],
                                bold =
                                  draft.font.includes("Bold") !==
                                  (style === "Bold"),
                                italic =
                                  /Italic|Oblique/.test(draft.font) !==
                                  (style === "Italic");
                              const suffix =
                                (bold ? "Bold" : "") +
                                (italic
                                  ? base === "Times"
                                    ? "Italic"
                                    : "Oblique"
                                  : "");
                              update({
                                font: (base +
                                  (suffix
                                    ? "-" + suffix
                                    : base === "Times"
                                      ? "-Roman"
                                      : "")) as Edit["font"],
                              });
                            }}
                          >
                            {style}
                          </button>
                        ))}
                      <details>
                        <summary className="cursor-pointer text-sm">
                          Properties
                        </summary>
                        {(["size", "width", "x", "y"] as const).map((k) => (
                          <label key={k} className="text-xs">
                            {draft.graphic && k === "size" ? "height" : k}{" "}
                            <input
                              className="w-16 rounded border border-line p-2"
                              type="number"
                              value={draft[k]}
                              onChange={(e) =>
                                update({ [k]: Number(e.target.value) })
                              }
                            />
                          </label>
                        ))}
                      </details>
                      <input
                        aria-label="Color"
                        type="color"
                        value={draft.color}
                        onChange={(e) => update({ color: e.target.value })}
                      />
                      {!draft.graphic && (
                        <>
                          <button
                            className={btn}
                            aria-pressed={!!draft.underline}
                            onClick={() =>
                              update({ underline: !draft.underline })
                            }
                          >
                            <u>Underline</u>
                          </button>
                          <select
                            className={btn}
                            aria-label="Alignment"
                            value={draft.align ?? "left"}
                            onChange={(e) =>
                              update({ align: e.target.value as Edit["align"] })
                            }
                          >
                            {["left", "center", "right"].map((a) => (
                              <option key={a}>{a}</option>
                            ))}
                          </select>
                          <button
                            className={btn}
                            onClick={() => update({ text: "" })}
                          >
                            Clear text
                          </button>
                        </>
                      )}
                    </>
                  )}
                  <div className={styles.apply}>
                    <button
                      className={btn}
                      disabled={busy}
                      onClick={() => {
                        setDraft(null);
                        setError("");
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      className={styles.primary}
                      disabled={busy}
                      onClick={apply}
                    >
                      {busy ? "Applying…" : "Apply"}
                    </button>
                  </div>
                </div>
              )}

              {!draft && (
                <p className="mt-4 hidden text-[13px] leading-relaxed text-muted lg:block">
                  {mode === "Text"
                    ? "Select text on the page to edit it. Press Enter to apply or Esc to cancel."
                    : "Choose a point on the page to place your " +
                      (mode === "Add text" ? "text" : mode.toLowerCase()) +
                      "."}
                </p>
              )}
            </aside>
          )}
          <div
            ref={host}
            className={styles.canvas}
            aria-label="Document canvas"
            role="region"
            aria-busy={!ready && !error}
          >
            {!ready && !error && (
              <p className={styles.rendering} role="status">
                Rendering page {page + 1}…
              </p>
            )}
            <div
              data-pdf-page
              className="relative mx-auto bg-white shadow-card"
              style={{
                width: layout?.width,
                height: layout?.height,
                visibility: ready ? "visible" : "hidden",
              }}
              onClick={(e) => {
                if (!layout || !view || !ready || !layout.canAdd || busy)
                  return;
                if (draft) {
                  void apply();
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                const x = (e.clientX - rect.left) / zoom;
                if (mode === "Text") return;
                if (mode !== "Add text" && mode !== "Form field") {
                  const photo = mode === "Image" || mode === "Signature";
                  if (photo && !image)
                    return setError("Choose an image first.");
                  const ratio = photo
                    ? image!.ratio
                    : mode === "Highlight"
                      ? 0.12
                      : 0.55;
                  const width = Math.min(
                    150,
                    layout.width / zoom,
                    layout.height / zoom / ratio,
                    500 / ratio,
                  );
                  const size = width * ratio;
                  setDraft({
                    key: "new-" + crypto.randomUUID(),
                    graphic: mode,
                    image: photo ? image?.bytes : undefined,
                    page,
                    x: Math.min(x, layout.width / zoom - width),
                    y: Math.max(0, (rect.bottom - e.clientY) / zoom - size),
                    width,
                    size,
                    color: mode === "Highlight" ? "#f0bf2d" : "#245abe",
                    text: "",
                    font: StandardFonts.Helvetica,
                  });
                  return;
                }
                setDraft({
                  key: "new-" + crypto.randomUUID(),
                  field: mode === "Form field",
                  page,
                  x,
                  y: (rect.bottom - e.clientY) / zoom,
                  width: Math.min(220, layout.width / zoom - x),
                  size: 14,
                  color: "#000000",
                  font: StandardFonts.Helvetica,
                  text: "",
                });
              }}
            >
              <div
                ref={sheet}
                aria-label={`Page ${page + 1} of ${pages}`}
                role="img"
              />
              {ready &&
                layout?.items.map((c) => (
                  <button
                    key={c.key}
                    className="absolute cursor-text hover:outline hover:outline-1 hover:outline-ember"
                    style={frame(c, layout.transform)}
                    aria-label={
                      "Edit " +
                      (c.graphic ||
                        (c.existingField
                          ? "field " + c.existingField
                          : c.field
                            ? "form field"
                            : c.text))
                    }
                    onClick={(e) => {
                      if (!draft && mode !== "Text" && !c.graphic && !c.field)
                        return;
                      e.stopPropagation();
                      if (draft) void apply();
                      else {
                        const box = e.currentTarget.getBoundingClientRect();
                        const angle =
                          (c.typography?.rotation ?? 0) +
                          Math.atan2(layout.transform[1], layout.transform[0]);
                        setClick(
                          0.5 +
                            ((e.clientX - box.left - box.width / 2) *
                              Math.cos(angle) +
                              (e.clientY - box.top - box.height / 2) *
                                Math.sin(angle)) /
                              (c.width * zoom),
                        );
                        report("");
                        setDraft(c);
                      }
                    }}
                  />
                ))}
              {draft?.graphic && (
                <div
                  className="absolute border-2 border-ember bg-ember/15"
                  style={{
                    left: draft.x * zoom,
                    bottom: draft.y * zoom,
                    width: draft.width * zoom,
                    height: draft.size * zoom,
                  }}
                />
              )}
              {draft && !draft.graphic && layout && (
                <PdfInline
                  key={draft.key}
                  draft={draft}
                  transform={layout.transform}
                  limit={room(draft)}
                  click={click}
                  change={(text) => update({ text })}
                  apply={() => void apply()}
                  cancel={() => setDraft(null)}
                  report={report}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
