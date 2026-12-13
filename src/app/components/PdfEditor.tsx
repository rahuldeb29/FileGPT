"use client";
import { PdfPair } from "./PdfPair";
import { useEffect, useRef, useState } from "react";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { frame, PdfInline } from "./PdfInline";
import { regions } from "@/lib/pdfRegions";
import { editPdf, type Edit } from "@/engines/pdfEdit";
import { openPdf, type OpenPdf } from "@/lib/pdfRender";

type View = {
  reader: OpenPdf;
  original: PDFDocument;
  bytes: Uint8Array;
  changes: Edit[];
};
function Thumbnail({
  reader,
  page,
  onClick,
}: {
  reader: OpenPdf;
  page: number;
  onClick: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    void reader.doc
      .getPage(page + 1)
      .then((p) => {
        const el = canvas.current;
        if (!live || !el) return;
        const viewport = p.getViewport({
          scale: 80 / p.getViewport({ scale: 1 }).width,
        });
        el.width = viewport.width;
        el.height = viewport.height;
        return p.render({ canvas: el, viewport }).promise;
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [reader, page]);
  return (
    <button onClick={onClick} aria-label={"Page " + (page + 1)}>
      <canvas className="border border-line" ref={canvas} />
      {page + 1}
    </button>
  );
}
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
  const [zoom, setZoom] = useState(1);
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
      await p.render({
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
      }).promise;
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
  function fit(full: boolean) {
    if (!layout || !host.current) return;
    setZoom(
      Math.max(
        0.2,
        Math.min(
          3,
          (zoom * (host.current.clientWidth - 32)) / layout.width,
          full ? (zoom * (host.current.clientHeight - 32)) / layout.height : 3,
        ),
      ),
    );
  }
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
  const btn =
    "min-h-10 rounded-lg border border-line bg-surface px-3 text-sm disabled:opacity-40";
  return (
    <section
      className="rounded-2xl border border-line bg-surface p-2 text-ink"
      data-testid="pdf-editor"
      spellCheck={false}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button className={btn} onClick={leave}>
          Close
        </button>
        <button
          className={btn}
          disabled={!at || !!draft}
          onClick={() => setAt(at - 1)}
        >
          Undo
        </button>
        <button
          className={btn}
          disabled={at === history.length - 1 || !!draft}
          onClick={() => setAt(at + 1)}
        >
          Redo
        </button>
        <button
          className={btn}
          disabled={!page || !!draft}
          onClick={() => setPage(page - 1)}
        >
          Previous
        </button>
        {page + 1} / {pages}
        <button
          className={btn}
          disabled={page + 1 >= pages || !!draft}
          onClick={() => setPage(page + 1)}
        >
          Next
        </button>
        <button
          className={btn}
          onClick={() => setZoom(Math.max(0.25, zoom - 0.25))}
        >
          −
        </button>
        {Math.round(zoom * 100)}%
        <button
          className={btn}
          onClick={() => setZoom(Math.min(3, zoom + 0.25))}
        >
          +
        </button>
        <button className={btn} onClick={() => fit(false)}>
          Fit width
        </button>
        <button className={btn} onClick={() => fit(true)}>
          Fit page
        </button>
        <button
          className="ml-auto rounded-lg bg-ember p-3 text-sm font-semibold text-white disabled:opacity-50"
          disabled={view?.changes !== changes || !!draft || busy}
          onClick={download}
        >
          Save PDF
        </button>
        {onContinue && view && at > 0 && !draft && (
          <button
            className={btn}
            disabled={busy || view.changes !== changes}
            onClick={() =>
              onContinue([
                new File(
                  [view.bytes as BlobPart],
                  name.replace(/.pdf$/i, "") + "-edited.pdf",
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
      </div>
      <p className="my-2 text-sm text-muted">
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
        Click text to edit. {warning}
        {changes.some((c) => c.cover) &&
          "Visual replacements keep recoverable original content. This is not secure redaction."}
      </p>
      {!draft && (
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              "Text",
              "Add text",
              "Form field",
              "Rectangle",
              "Highlight",
              "Image",
              "Signature",
            ] as const
          ).map((m) => (
            <button
              key={m}
              className={btn + " aria-pressed:border-ember"}
              aria-pressed={mode === m}
              onClick={() => choose(m)}
            >
              {m}
            </button>
          ))}
          {(mode === "Image" || mode === "Signature") && (
            <label className="text-sm">
              Choose a {mode === "Signature" ? "signature image" : "picture"},
              then click the page{" "}
              <input
                type="file"
                accept="image/jpeg,image/png"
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
        <details className="my-2 text-sm">
          <summary className="cursor-pointer">
            Find and replace on this page
          </summary>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              aria-label="Find"
              placeholder="Find"
              className={btn}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <input
              aria-label="Replace with"
              placeholder="Replace with"
              className={btn}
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
      {error && (
        <p role="alert" className="p-2 text-warn">
          {error}
        </p>
      )}
      {draft && (
        <div
          data-pdf-controls
          className="sticky top-14 z-10 max-h-[40dvh] overflow-y-auto flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-2 shadow-card"
        >
          {draft.typography && (
            <span className="text-xs" data-testid="detected-font">
              {draft.typography.face.name} · {Number(draft.size.toFixed(2))} pt{" "}
              {draft.typography.face.subset
                ? "· subset"
                : draft.typography.face.embedded
                  ? "· embedded"
                  : ""}{" "}
              {faceLabel && " · " + faceLabel}
            </span>
          )}
          {!!draft.typography?.spans.length && !draft.cover && (
            <span className="text-xs text-ok">Native text replacement</span>
          )}
          {draft.cover && (
            <strong className="text-sm text-warn">
              {draft.confidence !== undefined && "Estimated scan typography. "}
              Visual replacement only. Original content remains.{" "}
              {draft.confidence !== undefined &&
                "OCR " +
                  Math.round(draft.confidence) +
                  "%" +
                  (draft.confidence < 75 ? " · check uncertain word" : "")}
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
              onClick={() => commit(changes.filter((c) => c.key !== draft.key))}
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
                      btn + " aria-pressed:bg-ink aria-pressed:text-surface"
                    }
                    aria-pressed={
                      draft.font.includes(style) ||
                      (style === "Italic" && draft.font.includes("Oblique"))
                    }
                    onClick={() => {
                      const base = draft.font.split("-")[0],
                        bold =
                          draft.font.includes("Bold") !== (style === "Bold"),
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
                <summary className="cursor-pointer text-sm">Properties</summary>
                {(["size", "width", "x", "y"] as const).map((k) => (
                  <label key={k} className="text-xs">
                    {draft.graphic && k === "size" ? "height" : k}{" "}
                    <input
                      className="w-16 rounded border border-line p-2"
                      type="number"
                      value={draft[k]}
                      onChange={(e) => update({ [k]: Number(e.target.value) })}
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
                    onClick={() => update({ underline: !draft.underline })}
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
                  <button className={btn} onClick={() => update({ text: "" })}>
                    Clear text
                  </button>
                </>
              )}
            </>
          )}
          <button
            className={btn}
            onClick={() => {
              setDraft(null);
              setError("");
            }}
          >
            Cancel
          </button>
          <button className={btn} disabled={busy} onClick={apply}>
            Apply
          </button>
        </div>
      )}
      {comparing && view && at > 0 && (
        <PdfPair before={bytes} after={view.bytes} initial={page} />
      )}
      <div className={comparing && at > 0 ? "hidden" : "flex h-[72vh] gap-2"}>
        <aside className="hidden w-28 shrink-0 flex-col items-center gap-3 overflow-auto py-3 md:flex">
          {view &&
            Array.from({ length: Math.min(pages, 30) }, (_, i) => (
              <Thumbnail
                key={i}
                reader={view.reader}
                page={i}
                onClick={() => {
                  if (!draft) setPage(i);
                }}
              />
            ))}
        </aside>
        <div
          ref={host}
          className="min-w-0 flex-1 overflow-auto rounded-xl bg-paper p-4"
        >
          <div
            data-pdf-page
            className="relative mx-auto bg-white shadow-card"
            style={{ width: layout?.width, height: layout?.height }}
            onClick={(e) => {
              if (!layout || !view || !ready || !layout.canAdd || busy) return;
              if (draft) {
                void apply();
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              const x = (e.clientX - rect.left) / zoom;
              if (mode === "Text") return;
              if (mode !== "Add text" && mode !== "Form field") {
                const photo = mode === "Image" || mode === "Signature";
                if (photo && !image) return setError("Choose an image first.");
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
                  color: "#ee5500",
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
            <div ref={sheet} />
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
    </section>
  );
}
