"use client";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import type { Layer, Snapshot, Box } from "@/core/layers";
import { openPdf, renderPage } from "@/lib/pdfRender";

function geometry(box: Box): CSSProperties {
  return {
    top: box.y * 100 + "%",
    left: box.x * 100 + "%",
    width: box.w * 100 + "%",
    height: box.h * 100 + "%",
  };
}
function ObjectControl({
  layer,
  select,
  update,
  active,
}: {
  layer: Layer;
  active: boolean;
  select: () => void;
  update: (next: Layer) => void;
}) {
  const [draft, set] = useState<Layer>();
  const origin = useRef<{
    x: number;
    y: number;
    w: number;
    h: number;
    resize: boolean;
  } | null>(null);
  function move(e: PointerEvent) {
    const start = origin.current;
    if (!start) return;
    const dx = (e.clientX - start.x) / start.w,
      dy = (e.clientY - start.y) / start.h;
    if (start.resize) {
      const scale = Math.min(
        (1 - layer.x) / layer.w,
        (1 - layer.y) / layer.h,
        Math.max(
          0.15,
          1 + (Math.abs(dx) > Math.abs(dy) ? dx / layer.w : dy / layer.h),
        ),
      );
      set({ ...layer, w: layer.w * scale, h: layer.h * scale });
    } else
      set({
        ...layer,
        x: Math.max(0, Math.min(1 - layer.w, layer.x + dx)),
        y: Math.max(0, Math.min(1 - layer.h, layer.y + dy)),
      });
  }
  return (
    <button
      aria-label="Select or drag image"
      aria-pressed={active}
      style={geometry(draft ?? layer)}
      className="placed"
      onClick={select}
      onPointerDown={(e) => {
        select();
        const b = e.currentTarget.parentElement!.getBoundingClientRect();
        origin.current = {
          x: e.clientX,
          y: e.clientY,
          w: b.width,
          h: b.height,
          resize: e.target !== e.currentTarget,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={move}
      onPointerCancel={() => {
        origin.current = null;
        set(undefined);
      }}
      onPointerUp={() => {
        origin.current = null;
        if (draft) update(draft);
        set(undefined);
      }}
    >
      <span title="Drag to resize" />
    </button>
  );
}
export function PdfCanvas({
  state,
  index,
  region,
  navigate,
  interact,
  editable,
  select,
  update,
  review,
}: {
  state: Snapshot;
  index: number;
  region?: Layer;
  navigate: (n: number) => void;
  interact: () => void;
  editable: boolean;
  select: (l: Layer) => void;
  update: (l: Layer) => void;
  review?: Layer;
}) {
  const [zoom, scale] = useState(100);
  const [error, fail] = useState("");
  const rail = useRef<HTMLDivElement>(null),
    view = useRef<HTMLDivElement>(null);
  const [opened, set] = useState<{
    bytes: Uint8Array;
    reader: Awaited<ReturnType<typeof openPdf>>;
  }>();
  const count = state.pages.length;
  const current = Math.max(0, Math.min(index, count - 1));
  useEffect(() => {
    let live = true;
    const opened = openPdf(state.bytes);
    void opened
      .then((reader) => {
        if (live) {
          set({ reader, bytes: state.bytes });
          fail("");
        }
      })
      .catch(() => {
        if (live) fail("Preview unavailable. Try reopening the file.");
      });
    return () => {
      live = false;
      void opened.then((r) => r.close()).catch(() => {});
    };
  }, [state.bytes]);
  useEffect(() => {
    if (!opened || opened.bytes !== state.bytes || !rail.current) return;
    let live = true;
    const queue: HTMLElement[] = [];
    let busy = false;
    async function draw() {
      if (busy || !opened) return;
      busy = true;
      while (queue.length && live) {
        const slot = queue.shift()!;
        try {
          const n = Number(slot.dataset.slot);
          const proxy = await opened.reader.doc.getPage(n + 1);
          const canvas = await renderPage(
            opened.reader.doc,
            n,
            160 / proxy.getViewport({ scale: 1 }).width,
          );
          if (live) slot.replaceChildren(canvas);
        } catch {
          /* A missing thumbnail does not block the document. */
        }
      }
      busy = false;
    }
    const observer = new IntersectionObserver(
      (items) => {
        for (const item of items)
          if (item.isIntersecting) {
            observer.unobserve(item.target);
            queue.push(item.target as HTMLElement);
          }
        void draw();
      },
      { root: rail.current, rootMargin: "180px" },
    );
    // Render changed pages first, including thumbnails scrolled out of view during playback.
    const edited = new Set(state.layers.map((l) => l.pageId));
    rail.current.querySelectorAll<HTMLElement>("[data-slot]").forEach((el) => {
      const hasImage = edited.has(state.pages[Number(el.dataset.slot)].id);
      if (hasImage || el.dataset.edited === "true") queue.push(el);
      else observer.observe(el);
      el.dataset.edited = String(hasImage);
    });
    void draw();
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [opened, state.bytes, state.layers, state.pages]);
  useEffect(() => {
    if (!opened || opened.bytes !== state.bytes) return;
    let live = true;
    void (async () => {
      const page = await opened.reader.doc.getPage(current + 1);
      const canvas = await renderPage(
        opened.reader.doc,
        current,
        Math.min(2.8, 1480 / page.getViewport({ scale: 1 }).width),
      );
      if (live && view.current) {
        view.current.replaceChildren(canvas);
        view.current.dataset.rendered = String(current + 1);
        fail("");
      }
    })().catch(() => {
      if (live) fail("This page could not be rendered.");
    });
    return () => {
      live = false;
    };
  }, [opened, current, state.bytes]);
  useEffect(() => {
    const el = rail.current?.querySelector<HTMLElement>(
      '[data-thumb="' + current + '"]',
    );
    if (el && rail.current) {
      const parent = rail.current;
      parent.scrollTop =
        el.offsetTop - parent.clientHeight / 2 + el.offsetHeight / 2;
      parent.scrollLeft =
        el.offsetLeft - parent.clientWidth / 2 + el.offsetWidth / 2;
    }
  }, [current]);
  return (
    <section
      className="pdf-view"
      aria-label="Document preview"
      data-testid="source-preview"
      onWheel={interact}
      onPointerDown={interact}
    >
      <div className="page-rail" ref={rail}>
        <h3>
          Pages <span>({count})</span>
        </h3>
        {state.pages.map((p, n) => (
          <button
            key={p.id}
            data-thumb={n}
            aria-label={"Page " + (n + 1)}
            aria-current={n === current ? "page" : undefined}
            onClick={() => navigate(n)}
          >
            {n + 1}
            <span data-slot={n} />
          </button>
        ))}
      </div>
      <div className="paper-scroll">
        <div className="page-tools">
          <div>
            <button
              aria-label="Previous page"
              disabled={!current}
              onClick={() => navigate(current - 1)}
            >
              ‹
            </button>
            Page {current + 1} of {count}
            <button
              aria-label="Next page"
              disabled={current >= count - 1}
              onClick={() => navigate(current + 1)}
            >
              ›
            </button>
          </div>
          <div>
            <button
              aria-label="Zoom out"
              disabled={zoom <= 50}
              onClick={() => scale(zoom - 25)}
            >
              −
            </button>
            <button aria-label="Reset zoom" onClick={() => scale(100)}>
              {zoom}%
            </button>
            <button
              aria-label="Zoom in"
              disabled={zoom >= 250}
              onClick={() => scale(zoom + 25)}
            >
              +
            </button>
          </div>
        </div>
        <div className="sheet-scroll" key={current}>
          {error && <p role="alert">{error}</p>}
          <div
            className="sheet"
            style={{ width: zoom * 0.89 + "%", maxWidth: zoom * 6.1 + "px" }}
          >
            <div ref={view} className="rendered-page" />
            {region && <div data-region style={geometry(region)} />}
            {editable &&
              (review
                ? [review]
                : state.layers.filter(
                    (l) => l.pageId === state.pages[current]?.id,
                  )
              ).map((l) => (
                <ObjectControl
                  key={l.id}
                  layer={l}
                  active={!!review || state.selected === l.id}
                  select={() => select(l)}
                  update={update}
                />
              ))}
          </div>
        </div>
      </div>
    </section>
  );
}
