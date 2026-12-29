"use client";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { original } from "@/core/layers";
import type { Layer, Snapshot, Box } from "@/core/layers";
import { missesPicture, renderPage, sharePdf } from "@/lib/pdfRender";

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
  insertion,
  toggleWorkflow,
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
  insertion?: number;
  toggleWorkflow?: () => void;
  navigate: (n: number) => void;
  interact: () => void;
  editable: boolean;
  select: (l: Layer) => void;
  update: (l: Layer) => void;
  review?: Layer;
}) {
  const [zoom, scale] = useState(100);
  const [mode, setMode] = useState("Fit Page");
  const [railOpen, toggleRail] = useState(true);
  const visibleRail = railOpen || insertion !== undefined;
  const pan = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [space, measure] = useState({ width: 1, height: 1 });
  const [dimensions, size] = useState({ width: 612, height: 792 });
  const factor =
    mode === "Fit Page"
      ? Math.min(
          space.width / dimensions.width,
          space.height / dimensions.height,
        )
      : mode === "Fit Width"
        ? space.width / dimensions.width
        : mode === "Actual Size"
          ? 1
          : zoom / 100;
  const percent = Math.round(100 * factor);
  function custom(value: number) {
    scale(Math.max(10, Math.min(400, value)));
    setMode("Custom Zoom");
  }
  useEffect(() => {
    const el = viewport.current!;
    const observer = new ResizeObserver(([entry]) => {
      measure({
        width: Math.max(1, entry.contentRect.width),
        height: Math.max(1, entry.contentRect.height),
      });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const el = panel.current!;
    const updateHeight = () => {
      if (el.closest("dialog")) {
        el.style.setProperty("--preview-height", "min(74dvh, 920px)");
        return;
      }
      const top = el.getBoundingClientRect().top + window.scrollY;
      const height = window.visualViewport?.height ?? window.innerHeight;
      // Leave room for the horizontal rail on phones. Very short viewports
      // (e.g. an open keyboard) can still scroll to a usable page.
      const minimum = window.innerWidth <= 600 ? 264 : 208;
      el.style.setProperty(
        "--preview-height",
        Math.max(minimum, Math.floor(height - top - 16)) + "px",
      );
    };
    const observer = new ResizeObserver(updateHeight);
    const workbench = el.closest("#workbench");
    // The composer can be replaced on cancel. Request cards mount after
    // processing starts. Observe the actual siblings that set our offset.
    const observeLayout = () => {
      observer.disconnect();
      const header = document.querySelector(".forge-bar");
      if (header) observer.observe(header);
      workbench
        ?.querySelectorAll(
          ".composer-stack, .file-bar, .job-card, .workspace-command, .transport",
        )
        .forEach((node) => observer.observe(node));
      updateHeight();
    };
    const changes = new MutationObserver(observeLayout);
    if (workbench) changes.observe(workbench, { childList: true });
    const live = el.closest(".live-root");
    if (live) changes.observe(live, { childList: true });
    observeLayout();
    window.addEventListener("resize", updateHeight);
    window.visualViewport?.addEventListener("resize", updateHeight);
    return () => {
      changes.disconnect();
      observer.disconnect();
      window.removeEventListener("resize", updateHeight);
      window.visualViewport?.removeEventListener("resize", updateHeight);
    };
  }, []);
  const [error, fail] = useState("");
  const rail = useRef<HTMLDivElement>(null),
    view = useRef<HTMLDivElement>(null);
  const [opened, set] = useState<{
    bytes: Uint8Array;
    reader: Awaited<ReturnType<typeof sharePdf>>;
  }>();
  const count = state.pages.length;
  const current = Math.max(0, Math.min(index, count - 1));
  useEffect(() => {
    let live = true;
    const opened = sharePdf(state.bytes);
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
    // Playback can move past a placement before the edited PDF is ready.
    // Refresh those thumbnails first, with a fixed limit even for long edits.
    const recent = new Set(state.layers.slice(-2).map((layer) => layer.pageId));
    const queue = new Set<HTMLElement>();
    let active: { slot: HTMLElement; controller: AbortController } | undefined;
    function release(slot: HTMLElement) {
      queue.delete(slot);
      if (active?.slot === slot) active.controller.abort();
      const canvas = slot.querySelector("canvas");
      if (canvas) {
        canvas.width = canvas.height = 0;
        canvas.remove();
      }
    }
    let busy = false;
    async function draw() {
      if (busy || !opened) return;
      busy = true;
      while (queue.size && live) {
        const slot = queue.values().next().value!;
        queue.delete(slot);
        const controller = new AbortController();
        active = { slot, controller };
        try {
          const n = Number(slot.dataset.slot);
          const proxy = await opened.reader.doc.getPage(n + 1);
          const dims = proxy.getViewport({ scale: 1 });
          const canvas = await renderPage(
            opened.reader.doc,
            n,
            Math.min(
              210,
              Math.ceil(
                slot.clientWidth *
                  devicePixelRatio *
                  Math.max(1, dims.height / dims.width),
              ) || 210,
            ) / Math.max(dims.width, dims.height),
            undefined,
            controller.signal,
          );
          if (live && !controller.signal.aborted) {
            slot.style.aspectRatio = canvas.width + "/" + canvas.height;
            slot.replaceChildren(canvas);
          }
        } catch {
          /* A missing thumbnail does not block the document. */
        } finally {
          active = undefined;
        }
      }
      busy = false;
    }
    const observer = new IntersectionObserver(
      (items) => {
        for (const item of items) {
          const slot = item.target as HTMLElement;
          if (item.isIntersecting) queue.add(slot);
          else release(slot);
        }
        void draw();
      },
      { root: rail.current, rootMargin: "180px" },
    );
    const slots = rail.current.querySelectorAll<HTMLElement>("[data-slot]");
    slots.forEach((slot) => {
      if (recent.has(state.pages[Number(slot.dataset.slot)].id)) queue.add(slot);
      else observer.observe(slot);
    });
    void draw();
    return () => {
      live = false;
      observer.disconnect();
      slots.forEach(release);
    };
  }, [opened, state.bytes, state.layers, state.pages]);
  useEffect(() => {
    if (!opened || opened.bytes !== state.bytes) return;
    const controller = new AbortController();
    let live = true;
    void (async () => {
      const page = await opened.reader.doc.getPage(current + 1);
      const { width, height } = page.getViewport({ scale: 1 });
      if (!live) return;
      size((previous) =>
        previous.width === width && previous.height === height
          ? previous
          : { width, height },
      );
      if (
        space.width <= 1 ||
        space.height <= 1 ||
        dimensions.width !== width ||
        dimensions.height !== height
      )
        return;
      const canvas = await renderPage(
        opened.reader.doc,
        current,
        Math.min(4096 / Math.max(width, height), factor * devicePixelRatio),
        undefined,
        controller.signal,
      );
      if (live && view.current) {
        view.current.replaceChildren(canvas);
        view.current.dataset.rendered = String(current + 1);
        fail(
          missesPicture(canvas)
            ? "A picture on this page can't be shown here. It is still in the file."
            : "",
        );
      }
    })().catch(() => {
      if (live) fail("This page could not be rendered.");
    });
    return () => {
      live = false;
      controller.abort();
    };
  }, [opened, current, state.bytes, factor, space, dimensions]);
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
  }, [current, visibleRail, insertion, space.width, space.height]);
  const pageId = state.pages[current].id;
  useEffect(() => {
    viewport.current?.scrollTo(0, 0);
  }, [pageId, mode]);
  return (
    <section
      ref={panel}
      data-rail={visibleRail}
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
            data-insert-before={insertion === n || undefined}
            data-insert-after={
              (insertion === count && n === count - 1) || undefined
            }
            data-page-id={p.id}
            data-thumb={n}
            aria-label={"Page " + (n + 1)}
            aria-current={n === current ? "page" : undefined}
            onClick={() => {
              setMode("Fit Page");
              navigate(n);
            }}
          >
            {insertion === n && <i data-gap aria-hidden />}
            {n + 1}
            <span data-slot={n} />
            {insertion === count && n === count - 1 && (
              <i data-gap aria-hidden />
            )}
          </button>
        ))}
      </div>
      <div className="paper-scroll">
        <div className="page-tools">
          <button
            title="Toggle thumbnails"
            aria-label="Toggle thumbnails"
            aria-expanded={railOpen}
            onClick={() => toggleRail(!railOpen)}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <rect x="2" y="3" width="16" height="14" rx="2" />
              <path d="M8 3v14" />
            </svg>
          </button>
          <div>
            <button
              aria-label="Previous page"
              disabled={!current}
              onClick={() => navigate(current - 1)}
            >
              ‹
            </button>
            <span className="page-number">
              {current + 1} of {count}
            </span>
            <button
              aria-label="Next page"
              disabled={current >= count - 1}
              onClick={() => navigate(current + 1)}
            >
              ›
            </button>
          </div>
          <select
            aria-label="Page fit"
            value={mode}
            onChange={(e) => {
              if (e.target.value === "Custom Zoom") custom(percent);
              else setMode(e.target.value);
            }}
          >
            {["Fit Page", "Fit Width", "Actual Size", "Custom Zoom"].map(
              (m) => (
                <option key={m}>{m}</option>
              ),
            )}
          </select>
          <div>
            <button
              aria-label="Zoom out"
              disabled={percent <= 10}
              onClick={() => custom(percent - 10)}
            >
              −
            </button>
            <button aria-label="Reset zoom" onClick={() => setMode("Fit Page")}>
              {percent}%
            </button>
            <button
              aria-label="Zoom in"
              disabled={percent >= 400}
              onClick={() => custom(percent + 10)}
            >
              +
            </button>
          </div>
          <button
            aria-label="Fullscreen"
            onClick={() =>
              document.fullscreenElement
                ? document.exitFullscreen()
                : panel.current?.requestFullscreen()
            }
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <path d="M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5" />
            </svg>
          </button>
          {toggleWorkflow && (
            <button aria-label="Toggle workflow" onClick={toggleWorkflow}>
              <svg
                width="18"
                height="18"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <rect x="2" y="3" width="16" height="14" rx="2" />
                <path d="M12 3v14" />
              </svg>
            </button>
          )}
        </div>
        <div
          className="sheet-scroll"
          ref={viewport}
          data-pannable={mode !== "Fit Page"}
          onPointerDown={(e) => {
            if (
              mode === "Fit Page" ||
              e.pointerType === "touch" ||
              e.button !== 0 ||
              (e.target as Element).closest("button")
            )
              return;
            const el = e.currentTarget;
            pan.current = {
              x: e.clientX,
              y: e.clientY,
              left: el.scrollLeft,
              top: el.scrollTop,
            };
            el.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const start = pan.current;
            if (start && e.currentTarget.hasPointerCapture(e.pointerId))
              e.currentTarget.scrollTo(
                start.left + start.x - e.clientX,
                start.top + start.y - e.clientY,
              );
          }}
          onLostPointerCapture={() => {
            pan.current = null;
          }}
        >
          {error && <p role="alert">{error}</p>}
          <div
            className="sheet"
            style={{
              width: dimensions.width * factor,
              height: dimensions.height * factor,
            }}
          >
            <div key={pageId} ref={view} className="rendered-page" />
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

export function PdfFileCanvas({
  id,
  bytes,
  count,
}: {
  id: string;
  bytes: Uint8Array;
  count: number;
}) {
  const state = useMemo(
    () => original({ id, name: id, bytes }, count),
    [id, bytes, count],
  );
  const [page, navigate] = useState(0);
  return (
    <PdfCanvas
      state={state}
      index={page}
      navigate={navigate}
      interact={() => {}}
      editable={false}
      select={() => {}}
      update={() => {}}
    />
  );
}
