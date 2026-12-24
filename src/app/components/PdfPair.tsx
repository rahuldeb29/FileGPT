"use client";
/* eslint-disable @next/next/no-img-element */
import { useState, useEffect, useRef, useMemo } from "react";
import { parsePages } from "@/core/docs/pages";
import { CompareSlider } from "./CompareSlider";
import { openPdf, renderPage, type OpenPdf } from "@/lib/pdfRender";
import { formatBytes } from "@/core/limits";
async function render(reader: OpenPdf, n: number, width: number) {
  const page = await reader.doc.getPage(n + 1),
    v = page.getViewport({ scale: 1 });
  const canvas = await renderPage(
    reader.doc,
    n,
    Math.min(width / v.width, Math.sqrt(5500000 / (v.width * v.height))),
  );
  const blob = await new Promise<Blob>((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(Error()))),
  );
  canvas.width = 1;
  return blob;
}
const thumbs = new WeakMap<OpenPdf, Map<number, Promise<Blob>>>();
function thumbnail(doc: OpenPdf, n: number) {
  const saved = thumbs.get(doc) ?? new Map<number, Promise<Blob>>();
  thumbs.set(doc, saved);
  if (!saved.has(n)) saved.set(n, render(doc, n, 110));
  return saved.get(n)!;
}
function Tile({ doc, n }: { doc: OpenPdf; n: number }) {
  const [el, attach] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!el) return;
    let url = "",
      live = true;
    const io = new IntersectionObserver((entries) => {
      if (n < 2 || entries[0].isIntersecting) {
        io.disconnect();
        void thumbnail(doc, n)
          .then((b) => {
            if (live) el.src = url = URL.createObjectURL(b);
          })
          .catch(() => {});
      }
    });
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
      URL.revokeObjectURL(url);
    };
  }, [el, doc, n]);
  return (
    <img
      ref={attach}
      alt={"Page " + (n + 1)}
      className="h-16 w-12 object-contain [&:not([src])]:invisible"
    />
  );
}
const tool =
  "min-h-9 rounded-lg border border-line bg-surface px-3 hover:bg-paper";
export function PdfPair({
  before,
  after,
  initial = 0,
}: {
  before: Uint8Array;
  after: Uint8Array;
  initial?: number;
}) {
  const [docs, set] = useState<OpenPdf[]>(),
    [n, select] = useState(initial),
    [error, fail] = useState(false);
  const [images, show] = useState<{
    a: string;
    b: string;
    page: number;
    text: string;
    equal: boolean;
  }>();
  useEffect(() => {
    let live = true;
    const all: OpenPdf[] = [];
    void (async () => {
      for (const bytes of [before, after]) {
        const reader = await openPdf(bytes);
        if (!live) {
          reader.close();
          return;
        }
        all.push(reader);
      }
      set(all);
    })().catch(() => {
      if (live) fail(true);
    });
    return () => {
      live = false;
      all.forEach((d) => d.close());
    };
  }, [before, after]);
  useEffect(() => {
    if (!docs) return;
    let live = true;
    const urls: string[] = [];
    void Promise.all(
      docs.map(async (reader) => {
        const p = await reader.doc.getPage(n + 1),
          v = p.getViewport({ scale: 1 });
        const text = (await p.getTextContent()).items
          .map((t) => ("str" in t ? t.str : ""))
          .join("")
          .trim();
        const blob = await render(reader, n, 1200);
        if (!live) return;
        const url = URL.createObjectURL(blob);
        urls.push(url);
        return { url, text, size: v.width + "x" + v.height };
      }),
    )
      .then(([a, b]) => {
        if (a && b && live)
          show({
            a: a.url,
            b: b.url,
            page: n,
            equal: a.size === b.size,
            text: a.text
              ? a.text === b.text
                ? "Extracted page text matches"
                : "Page text changed"
              : "No original text detected",
          });
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [docs, n]);
  if (error)
    return <p>Comparison unavailable. You can still download the result.</p>;
  return (
    <div data-testid="pdf-comparison" className="min-w-0">
      {docs && (
        <>
          <div className="flex gap-2 overflow-auto py-2">
            {Array.from(
              { length: Math.min(...docs.map((d) => d.doc.numPages)) },
              (_, i) => (
                <button
                  type="button"
                  className={
                    "shrink-0 rounded border p-1 text-xs " +
                    (i === n ? "border-ember" : "border-line")
                  }
                  key={i}
                  onClick={() => select(i)}
                >
                  <Tile doc={docs[0]} n={i} />
                  {i + 1}
                </button>
              ),
            )}
          </div>
          <p className="text-xs">
            {formatBytes(before.length)} → {formatBytes(after.length)} ·{" "}
            {docs[0].doc.numPages} → {docs[1].doc.numPages} pages
          </p>
        </>
      )}
      {images?.page === n ? (
        <CompareSlider
          before={images.a}
          after={images.b}
          beforeLabel="Source page"
          afterLabel="Result page"
          allowOverlay={images.equal}
          info={images.text}
        />
      ) : (
        <p>Rendering both pages…</p>
      )}
    </div>
  );
}

export function WordPair({
  before,
  after,
  pages,
}: {
  before: Uint8Array;
  after?: Uint8Array;
  pages: string;
}) {
  const [reader, set] = useState<OpenPdf>(),
    [selected, select] = useState<number>(),
    [url, show] = useState(""),
    [rendered, paginate] = useState(0),
    [view, choose] = useState("Side by side"),
    [split, divide] = useState(50),
    [compatible, match] = useState(false),
    [overflow, setOverflow] = useState(false),
    [summary, describe] = useState("Checking pages…"),
    [zoom, scale] = useState(1),
    [error, fail] = useState("");
  const root = useRef<HTMLDivElement>(null),
    word = useRef<HTMLDivElement>(null),
    original = useRef<HTMLDivElement>(null);
  const mode = after && compatible ? view : "Side by side";
  const stacked = mode !== "Side by side";
  const chosen = useMemo(() => {
    if (!reader) return [];
    const total = reader.doc.numPages;
    try {
      return parsePages(after ? pages : "", total);
    } catch {
      return [];
    }
  }, [pages, after, reader]);
  const n =
    selected !== undefined && chosen.includes(selected)
      ? selected
      : (chosen[0] ?? 0);
  useEffect(() => {
    let live = true,
      opened: OpenPdf | undefined;
    void (async () => {
      const d = await openPdf(before);
      if (!live) {
        d.close();
        return;
      }
      opened = d;
      set(d);
      const { analyzePage } = await import("@/engines/pdfAnalysis");
      let scans = 0;
      for (let i = 0; live && i < Math.min(d.doc.numPages, 150); i++) {
        const a = await analyzePage(before, d.doc, i);
        if (a.kind !== "native" && a.kind !== "unsupported") scans++;
        const count = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;
        if (live)
          describe(
            `${count(i + 1)} checked. ` +
              (scans
                ? `${count(scans)} may need text recognition, which runs on this device.`
                : "The text can be used as it is."),
          );
      }
    })().catch(() => {
      if (live) describe("Some pages could not be checked. Try a page range.");
    });
    return () => {
      live = false;
      opened?.close();
    };
  }, [before]);
  useEffect(() => {
    if (!reader) return;
    let live = true,
      u = "";
    void render(reader, n, 1200)
      .then((blob) => {
        if (live) show((u = URL.createObjectURL(blob)));
      })
      .catch(() => {
        if (live) fail("Could not render this page.");
      });
    return () => {
      live = false;
      URL.revokeObjectURL(u);
    };
  }, [reader, n]);
  useEffect(() => {
    if (!after || !word.current) return;
    const host = word.current,
      container = document.createElement("div");
    host.replaceChildren(container);
    let live = true;
    void Promise.all([import("docx-preview"), import("@/lib/wordPreview")])
      .then(async ([m, preview]) => {
        const copy = preview.markPageFields(after).slice().buffer;
        await m.renderAsync(copy, container, undefined, {
          useBase64URL: true,
          experimental: true,
          ignoreLastRenderedPageBreak: true,
          renderAltChunks: false,
        });
        preview.numberPages(container);
        if (live) preview.positionWordPreview(after, container);
      })
      .then(() => {
        if (!live) return;
        paginate(container.querySelectorAll("section.docx").length);
        // This writer puts a right tab at the start of the trailing run.
        // Browser tab widths measured at one zoom become stale after resizing.
        for (const tab of container.querySelectorAll<HTMLElement>(
          ".docx-tab-stop",
        )) {
          const run = tab.parentElement;
          if (
            run?.tagName === "SPAN" &&
            run.parentElement?.tagName === "P" &&
            run === run.parentElement.lastElementChild
          ) {
            tab.style.display = "none";
            run.style.cssFloat = "right";
          }
        }
        for (const link of container.querySelectorAll("a")) {
          link.target = "_blank";
          link.rel = "noopener noreferrer";
        }
      })
      .catch(() => {
        if (live)
          fail("Word preview unavailable. Download to inspect the document.");
      });
    return () => {
      live = false;
      container.remove();
    };
  }, [after]);
  useEffect(() => {
    const host = word.current;
    if (!host || !after || !reader) return;
    let active = true;
    const index = chosen.indexOf(n);
    let size: { width: number; height: number } | undefined;
    void reader.doc
      .getPage(n + 1)
      .then((page) => {
        if (!active) return;
        size = page.getViewport({ scale: 1 });
        fit();
      })
      .catch(() => {
        if (active) match(false);
      });
    function fit() {
      if (!host || !reader) return;
      const sections = host.querySelectorAll<HTMLElement>("section.docx");
      sections.forEach((el, i) => {
        el.style.display =
          sections.length !== chosen.length ||
          index < 0 ||
          index >= sections.length ||
          index === i
            ? "block"
            : "none";
        if (el.offsetWidth) {
          el.style.margin = "0";
          el.style.position = "relative";
          el.style.boxShadow = "none";
          el.style.zoom = String((zoom * host.clientWidth) / el.offsetWidth);
          if (i === index && size) {
            const declared = parseFloat(el.style.minHeight || el.style.height);
            const unit = (el.style.minHeight || el.style.height).endsWith("pt")
              ? 1
              : 0.75;
            const same =
              sections.length === chosen.length &&
              Math.abs(el.offsetWidth * 0.75 - size.width) < 1 &&
              Math.abs(declared * unit - size.height) < 1;
            match(same);
            setOverflow(
              el.scrollHeight * 0.75 > size.height + 3 ||
                el.scrollWidth > el.offsetWidth + 3,
            );
          }
        }
      });
    }
    const obs = new ResizeObserver(fit),
      mut = new MutationObserver(fit);
    obs.observe(host);
    mut.observe(host, { childList: true, subtree: true });
    fit();
    return () => {
      active = false;
      obs.disconnect();
      mut.disconnect();
    };
  }, [n, zoom, chosen, reader, after, rendered, stacked]);
  useEffect(() => {
    const a = original.current,
      b = word.current;
    if (!a || !b || !after || stacked) return;
    function sync(from: HTMLElement, to: HTMLElement) {
      to.scrollLeft = from.scrollLeft;
      to.scrollTop = from.scrollTop;
    }
    const left = () => sync(a, b),
      right = () => sync(b, a);
    a.addEventListener("scroll", left);
    b.addEventListener("scroll", right);
    return () => {
      a.removeEventListener("scroll", left);
      b.removeEventListener("scroll", right);
    };
  }, [after, stacked]);
  return (
    <div
      className="min-w-0 overflow-auto bg-surface p-2"
      ref={root}
      data-testid="word-pair"
    >
      <p className="text-sm">{summary}</p>
      {reader && (
        <div className="flex gap-2 overflow-auto py-2">
          {chosen.map((i) => (
            <button
              type="button"
              key={i}
              aria-pressed={n === i}
              onClick={() => select(i)}
              className={
                "shrink-0 rounded-lg border bg-surface p-1 text-xs " +
                (i === n ? "border-ember ring-1 ring-ember" : "border-line")
              }
            >
              <Tile doc={reader} n={i} />
              {i + 1}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 py-2 text-sm">
        <button type="button" className={tool} onClick={() => scale(1)}>
          Fit width
        </button>
        <input
          aria-label="Zoom"
          type="range"
          min=".6"
          max="2.5"
          step=".1"
          value={zoom}
          onChange={(e) => scale(+e.target.value)}
        />
        <button
          type="button"
          className={tool}
          onClick={() =>
            document.fullscreenElement
              ? document.exitFullscreen()
              : root.current?.requestFullscreen()
          }
        >
          Full screen
        </button>
      </div>
      {after && (
        <>
          <div className="flex flex-wrap items-center gap-2 pb-2 text-xs">
            {["Side by side", "Divider", "Overlay", "Difference"].map(
              (option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={option === mode}
                  disabled={!compatible && option !== "Side by side"}
                  onClick={() => choose(option)}
                  className="rounded border border-line px-3 py-2 aria-pressed:bg-ember aria-pressed:text-on-ember disabled:opacity-40"
                >
                  {option}
                </button>
              ),
            )}
            {(mode === "Divider" || mode === "Overlay") && (
              <input
                type="range"
                min="0"
                max="100"
                aria-label={
                  mode === "Divider" ? "Comparison divider" : "Word opacity"
                }
                value={split}
                onChange={(e) => divide(+e.target.value)}
              />
            )}
            {mode === "Difference" && (
              <span>
                Bright areas show differences between the two renders.
              </span>
            )}
          </div>
          <p className="pb-2 text-xs">
            {chosen.length} selected PDF pages · {rendered || "…"} DOCX preview
            sections. Word pagination may vary.
            {!!rendered &&
              !compatible &&
              " Page sizes or counts differ. Overlay unavailable."}
            {overflow && " Content may exceed the page. Check spacing in Word."}
          </p>
        </>
      )}
      {error && <p>{error}</p>}
      <div
        className={
          // The shade around the pages shows where the paper ends.
          "relative isolate grid min-w-0 gap-3 rounded-lg bg-canvas p-3 " +
          (stacked
            ? "overflow-auto max-h-[75vh]"
            : after
              ? "md:grid-cols-2"
              : "")
        }
      >
        <div
          ref={original}
          className={
            "min-w-0 text-xs " +
            (stacked ? "col-start-1 row-start-1" : "max-h-[75vh] overflow-auto")
          }
        >
          {!stacked && (
            <div className="h-6">
              Original PDF · {formatBytes(before.length)} ·{" "}
              {reader?.doc.numPages} pages
            </div>
          )}
          {url && (
            <img
              alt="Original PDF page"
              src={url}
              style={{ width: zoom * 100 + "%", maxWidth: "none" }}
            />
          )}
        </div>
        {after && (
          <div
            className={
              "min-w-0 text-xs " + (stacked ? "col-start-1 row-start-1" : "")
            }
            style={{
              opacity: mode === "Overlay" ? split / 100 : 1,
              mixBlendMode: mode === "Difference" ? "difference" : "normal",
              clipPath:
                mode === "Divider" ? "inset(0 0 0 " + split + "%)" : undefined,
            }}
          >
            {!stacked && (
              <div className="h-6">
                Word · {formatBytes(after.length)} · DOCX preview
              </div>
            )}
            <div
              ref={word}
              data-testid="word-output"
              className={
                "[&_.docx-wrapper]:!block [&_.docx-wrapper]:!p-0 [&_.docx-wrapper]:!bg-transparent " +
                (stacked ? "" : "max-h-[calc(75vh-1.5rem)] overflow-auto")
              }
            />
          </div>
        )}
      </div>
    </div>
  );
}
