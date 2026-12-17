"use client";
import { Pointer } from "./Pointer";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import type { Entry } from "./HomeWorkspace";
import type { ImageStep } from "@/core/composition";
import type { Plan } from "@/core/assistant";
import { docOp } from "@/core/docs/ops";
import { original, type Layer, type Snapshot } from "@/core/layers";
import { compose, type Event as Execution, type Review } from "@/lib/compose";
import {
  Playback,
  defaults,
  type Frame,
  type Mode,
  type Transport,
} from "@/lib/playback";
import { formatBytes } from "@/core/limits";
import { CommandBar } from "./CommandBar";
import { PdfPair } from "./PdfPair";
import { PdfCanvas } from "./PdfCanvas";

type Version = { state: Snapshot; events: Execution[]; label: string };
const drafts = new WeakMap<
  File,
  { sources: string; history: Version[]; at: number }
>();
type Confirmation = Review & { approve: (layer: Layer) => void };
const asSource = (item: Entry) => ({
  id: item.id,
  bytes: item.bytes!,
  name: item.file.name,
});
export function LiveWorkspace({
  entries,
  onUseResult,
  ...props
}: ComponentProps<typeof CommandBar> & {
  entries: Entry[];
  onUseResult: (file: File) => void;
}) {
  const pdf = entries.find((i) => i.pages)!;
  const base = asSource(pdf);
  const images = entries.filter((i) => i.pixel).map(asSource);
  const sources = images
    .map((i) => i.id)
    .sort()
    .join(",");
  const [draft] = useState(() => {
    const previous = drafts.get(pdf.file);
    return previous &&
      previous.history.every((v) =>
        v.state.layers.every((l) => images.some((i) => i.id === l.source)),
      )
      ? previous
      : undefined;
  });
  const [history, store] = useState<Version[]>(
    () =>
      draft?.history ?? [
        { state: original(base, pdf.pages!), events: [], label: "Original" },
      ],
  );
  const [at, go] = useState(draft?.at ?? 0);
  useEffect(() => {
    if (history.length > 1) drafts.set(pdf.file, { sources, history, at });
  }, [pdf.file, sources, history, at]);
  const version = history[at];
  const [selected, choose] = useState<string>();
  const state = {
    ...version.state,
    selected: selected ?? version.state.selected,
  };
  const [pageSize, setPageSize] = useState<"document" | "image">("document");
  const [margin, setMargin] = useState(0);
  const [workflow, showWorkflow] = useState(true);
  const [page, navigate] = useState(() =>
    Math.max(
      0,
      state.pages.findIndex(
        (p) =>
          p.id === state.layers.find((l) => l.id === state.selected)?.pageId,
      ),
    ),
  );
  const [frame, display] = useState<Frame>();
  const [mode, setMode] = useState<Mode>("Live");
  const [paused, pause] = useState(false);
  const [playing, play] = useState(false);
  const [cancelled, resetComposer] = useState(0);
  const [busy, work] = useState(false);
  const [error, fail] = useState("");
  const [request, describe] = useState("");
  const [labels, list] = useState<string[]>(() => {
    const first = version.events[0];
    return first?.type === "start" ? first.labels : [];
  });
  const [progress, report] = useState("");
  const [confirmed, mark] = useState(at ? Infinity : 0);
  const [review, propose] = useState<Confirmation>();
  const root = useRef<HTMLDivElement>(null);
  const controls = useRef<Transport>({
    paused: false,
    skip: false,
    mode: "Live",
  });
  const player = useRef<Playback | null>(null);
  const job = useRef<AbortController | null>(null);
  const active = useRef<Execution[]>([]);
  const [compare, showOriginal] = useState(false);
  const [retry, remember] = useState<Plan>();
  const [target, limit] = useState(String(state.target ?? 30));
  useEffect(() => {
    const change = () => {
      const next = defaults();
      controls.current.mode = next;
      setMode(next);
    };
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    queueMicrotask(change);
    window.addEventListener("forge-mode", change);
    motion.addEventListener("change", change);
    return () => {
      window.removeEventListener("forge-mode", change);
      motion.removeEventListener("change", change);
      player.current?.dispose();
      job.current?.abort();
    };
  }, []);
  function toggle(value: boolean) {
    controls.current.paused = value;
    pause(value);
  }
  function end() {
    player.current?.dispose();
    player.current = null;
    toggle(false);
    play(false);
    display(undefined);
  }
  function begin() {
    end();
    controls.current.skip = false;
    play(true);
    player.current = new Playback(
      root.current!,
      controls.current,
      (f) => {
        display(f);
        navigate(f.index);
      },
      end,
    );
  }
  function travel(index: number) {
    if (!history[index]) throw Error("There is no change in that direction.");
    end();
    const next = history[index].state;
    const focused = next.layers.find((l) => l.id === next.selected)?.pageId;
    navigate(
      Math.max(
        0,
        next.pages.findIndex(
          (p) => p.id === (focused ?? state.pages[page]?.id),
        ),
      ),
    );
    go(index);
    choose(undefined);
    fail("");
    showOriginal(false);
    describe(history[index].label);
    limit(String(history[index].state.target ?? 30));
    report("");
    const start = history[index].events[0];
    list(start?.type === "start" ? start.labels : []);
    mark(start?.type === "start" ? start.labels.length : 0);
  }
  function cancel() {
    job.current?.abort();
    resetComposer((n) => n + 1);
    list([]);
    mark(0);
    active.current.push({ type: "cancelled", message: "Cancelled" });
    job.current = null;
    end();
    propose(undefined);
    work(false);
    fail("Cancelled. The previous version is unchanged.");
  }
  const file = (s: Snapshot) =>
    new File(
      [s.bytes.slice().buffer],
      base.name.replace(/\.pdf$/i, "") + "-edited.pdf",
      { type: "application/pdf" },
    );
  async function run(plan: Plan, text: string, manual?: Layer, low = false) {
    if (busy) return;
    if (plan.length === 1 && (plan[0].op === "undo" || plan[0].op === "redo"))
      return travel(at + (plan[0].op === "undo" ? -1 : 1));
    if (
      plan[0].op === "scope" ||
      !plan.some((p) => p.op === "place" || p.op === "compress")
    )
      return props.run(plan, text);
    plan = plan.map((s) =>
      s.op === "place" && s.mode === "new" ? { ...s, pageSize, margin } : s,
    );
    docOp("pdf-compose")!.params.parse({ plan });
    const controller = new AbortController();
    job.current = controller;
    const events: Execution[] = [];
    active.current = events;
    mark(0);
    list([]);
    work(true);
    report("");
    fail("");
    describe(text);
    showOriginal(false);
    remember(plan);
    showWorkflow(true);
    begin();
    let last = 0;
    try {
      const result = await compose(
        base,
        images,
        state,
        plan,
        controller.signal,
        (e) => {
          events.push(e);
          if (e.type === "start") {
            list(e.labels);
            mark(1);
          }
          if (e.type === "commit") {
            mark((n) => n + 1);
            last = e.change.index;
          }
          if (e.type === "compress") {
            report("Optimizing " + formatBytes(e.input));
            limit(String(e.target));
          }
          if (e.type === "progress") report(e.message);
          if (e.type === "candidate") {
            mark((n) => n + 1);
            report(formatBytes(e.bytes));
          }
          if (e.type === "completed") mark(Infinity);
          if (e.type === "region" && e.change.step.mode === "new")
            return player.current?.drop(e);
          if (e.type !== "progress") player.current?.push(e);
        },
        (proposal) =>
          new Promise<Layer>((ok, reject) => {
            controller.signal.throwIfAborted();
            end();
            propose({
              ...proposal,
              approve: (l) => {
                propose(undefined);
                ok(l);
              },
            });
            controller.signal.addEventListener(
              "abort",
              () => reject(Error("Cancelled")),
              { once: true },
            );
          }),
        manual,
        low,
      );
      if (controller.signal.aborted) return;
      const next = [
        ...history.slice(0, at + 1),
        { state: result, events, label: text },
      ];
      if (next.length > 10) next.splice(1, 1);
      store(next);
      go(next.length - 1);
      choose(undefined);
      if (!player.current && plan.some((p) => p.op === "place")) navigate(last);
    } catch (e) {
      if (!controller.signal.aborted) {
        const message =
          e instanceof Error ? e.message : "Could not complete the edit.";
        events.push({ type: "failed", message });
        end();
        list([]);
        mark(0);
        fail(message);
      }
    } finally {
      if (job.current === controller) {
        job.current = null;
        work(false);
      }
    }
  }
  function edit(mode: ImageStep["mode"], manual?: Layer) {
    const layer = manual ?? state.layers.find((l) => l.id === state.selected);
    if (!layer) return;
    const n = images.findIndex((i) => i.id === layer.source) + 1;
    const step: ImageStep = {
      op: "place",
      mode,
      image: n,
      ...(manual
        ? { page: state.pages.findIndex((p) => p.id === manual.pageId) + 1 }
        : {}),
    };
    void run([step], mode + " image " + n, manual);
  }
  const screen =
    review?.state ?? (compare ? history[0].state : (frame?.state ?? state));
  const index = review?.index ?? page;
  const isEditable = !busy && !playing && !compare;
  const selectedLayer = state.layers.find((l) => l.id === state.selected);
  const download = () => {
    const output = file(state);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(output);
    a.download = output.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  const applyTarget = (low = false) => {
    if (+target > 0 && +target <= 512000)
      void run(
        [{ op: "compress", targetKB: +target }],
        "Compress under " + target + " KB",
        undefined,
        low,
      );
    else fail("Enter a positive size up to 512000 KB.");
  };
  return (
    <div className="live-root" data-playing={playing} ref={root}>
      <CommandBar
        key={cancelled + ":" + (props.initial ?? "")}
        {...props}
        interpretPlacement
        controls={
          <>
            <details
              className="page-options"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget))
                  e.currentTarget.open = false;
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") e.currentTarget.open = false;
              }}
            >
              <summary title="New page settings" aria-label="New page settings">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                >
                  <path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h8" />
                </svg>
              </summary>
              <div>
                <label>
                  Page size{" "}
                  <select
                    aria-label="Page size"
                    value={pageSize}
                    onChange={(e) =>
                      setPageSize(e.target.value as typeof pageSize)
                    }
                  >
                    <option value="document">Match document</option>
                    <option value="image">Image size</option>
                  </select>
                </label>
                <label>
                  Margin (pt){" "}
                  <input
                    type="number"
                    min="0"
                    max="720"
                    value={margin}
                    onChange={(e) => setMargin(Number(e.target.value))}
                  />
                </label>
              </div>
            </details>{" "}
            <select
              aria-label="Playback speed"
              value={mode}
              onChange={(e) => {
                const m = e.target.value as Mode;
                controls.current.mode = m;
                setMode(m);
                localStorage.setItem("forge.mode", m);
                if (m === "Instant") toggle(false);
              }}
            >
              <option>Live</option>
              <option>Fast</option>
              <option>Instant</option>
            </select>
          </>
        }
        run={run}
        placeholder={at ? "What would you like to do next?" : undefined}
        stop={busy ? cancel : props.stop}
        suggestions={[
          "Insert first image as page " + (page + 1),
          "Place first image inside page " + (page + 1),
          "Compress PDF under 100 KB",
        ]}
      />
      <div data-pointer hidden aria-hidden>
        <Pointer />
      </div>
      <div className="live-grid" data-workflow={workflow}>
        {compare && state.pages.length === history[0].state.pages.length ? (
          <PdfPair
            before={base.bytes}
            after={state.bytes}
            initial={Math.min(index, state.pages.length - 1)}
          />
        ) : (
          <PdfCanvas
            state={screen}
            index={index}
            insertion={frame?.insertion}
            toggleWorkflow={() => showWorkflow(!workflow)}
            region={frame?.region}
            navigate={navigate}
            interact={() => {
              if (playing) toggle(true);
            }}
            editable={!!review || isEditable}
            review={review?.layer}
            select={(l) => choose(l.id)}
            update={(l) =>
              review ? propose({ ...review, layer: l }) : edit("move", l)
            }
          />
        )}
        <aside className="workflow">
          <header>
            <svg
              width="24"
              height="23"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              fill="none"
            >
              <path d="M1 12h3l2-6 3 12 3-16 3 20 2-14 2 4h4" />
            </svg>
            Live workflow
            {labels.length > 0 && (
              <small className="ml-auto text-xs">
                {playing
                  ? paused
                    ? "Paused"
                    : "Playing"
                  : error
                    ? "Stopped"
                    : review
                      ? "Review"
                      : busy
                        ? "Processing"
                        : state.warning
                          ? "Check result"
                          : "Complete"}
              </small>
            )}
          </header>
          {!labels.length && !error && (
            <div className="space-y-3 px-2 py-4 text-sm">
              <strong>{base.name}</strong>
              <p>
                {state.pages.length} pages · {images.length}{" "}
                {images.length === 1 ? "image" : "images"}
              </p>
              <p className="text-muted">
                Select a page, then insert an image as a new page or place it on
                the current page.
              </p>
              {images.map((i, n) => (
                <div key={i.id} className="workflow-image">
                  <p className="truncate" title={i.name}>
                    {i.name}
                  </p>
                  <button
                    className="mac-btn"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        [
                          {
                            op: "place",
                            mode: "new",
                            page: page + 1,
                            image: n + 1,
                          },
                        ],
                        "Insert " + i.name + " as page " + (page + 1),
                      )
                    }
                  >
                    Insert as page {page + 1}
                  </button>
                  <button
                    className="mac-btn"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        [
                          {
                            op: "place",
                            mode: "insert",
                            page: page + 1,
                            image: n + 1,
                          },
                        ],
                        "Place " + i.name + " on page " + (page + 1),
                      )
                    }
                  >
                    Place on page {page + 1}
                  </button>
                </div>
              ))}
            </div>
          )}
          {labels.length > 0 && (
            <ol>
              {labels.map((label, i) => {
                const current = frame?.step ?? confirmed;
                const done = i < confirmed && (!playing || i < current);
                return (
                  <li
                    key={i}
                    data-compression={
                      label === "Compress PDF" ? "true" : undefined
                    }
                    data-active={i === current}
                    data-done={done}
                  >
                    <i>{done ? "✓" : ""}</i>
                    <div>
                      {label}
                      {label === "Compress PDF" && (
                        <small>
                          {progress && (!playing || i <= current)
                            ? progress + " · "
                            : ""}
                          Target &lt;{" "}
                          {state.target && !busy ? state.target : target} KB
                        </small>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {review && (
            <div role="alert" className="space-y-2 text-sm">
              This placement may cover content. Drag or resize the outlined area
              on page {review.index + 1}, then confirm.
              <button
                className="mac-btn px-3 py-2"
                onClick={() => review.approve(review.layer)}
              >
                Confirm placement
              </button>{" "}
              <button onClick={cancel}>Cancel</button>
            </div>
          )}
          {error && (
            <p className="text-sm text-bad" role="alert">
              {error}{" "}
              {retry && (
                <button
                  className="underline"
                  onClick={() => void run(retry, request)}
                >
                  Retry
                </button>
              )}
            </p>
          )}
          {at > 0 && (
            <div className="live-result">
              <strong>{base.name.replace(/\.pdf$/i, "")}-edited.pdf</strong>
              <div className="my-3 flex justify-between">
                <span>
                  <small>Original · {pdf.pages} pages</small>
                  {formatBytes(base.bytes.length)}
                </span>
                →
                <span>
                  <small>{state.pages.length} pages</small>
                  <b
                    title={state.bytes.length.toLocaleString() + " bytes"}
                    data-testid="actual-size"
                    data-bytes={state.bytes.length}
                  >
                    {formatBytes(state.bytes.length)}
                  </b>
                </span>
              </div>
              {state.warning && (
                <div className="mb-2 space-y-2 text-sm" role="status">
                  <p>{state.warning}</p>
                  <label>
                    Target{" "}
                    <input
                      aria-label="Revised KB"
                      type="number"
                      className="w-20 rounded border border-line p-1"
                      value={target}
                      onChange={(e) => limit(e.target.value)}
                    />{" "}
                    KB
                  </label>{" "}
                  <button
                    disabled={busy}
                    className="underline"
                    onClick={() => applyTarget()}
                  >
                    Retry compression
                  </button>
                  <button
                    disabled={busy}
                    className="underline"
                    onClick={() => applyTarget(true)}
                  >
                    Reduce image resolution
                  </button>
                </div>
              )}
              <button
                className="download-result"
                data-testid="live-download"
                onClick={download}
              >
                ↓　Download {busy ? "previous version" : "result"}
              </button>
              <div className="flex justify-between gap-2 pt-2 text-xs">
                <button
                  disabled={!isEditable && !compare}
                  onClick={() => showOriginal(!compare)}
                >
                  {compare
                    ? "Show edited"
                    : state.pages.length === history[0].state.pages.length
                      ? "Compare"
                      : "View original"}
                </button>
                <button
                  disabled={busy}
                  onClick={() => onUseResult(file(state))}
                >
                  Continue with PDF →
                </button>
              </div>
            </div>
          )}
          {(playing || at > 0 || history.length > 1) && (
            <div className="transport">
              {playing ? (
                <>
                  <button onClick={() => toggle(!paused)}>
                    {paused ? "Resume" : "Pause"}
                  </button>
                  <button
                    onClick={() => {
                      controls.current.skip = true;
                      toggle(false);
                    }}
                  >
                    Skip
                  </button>
                </>
              ) : (
                <button
                  disabled={!at || busy}
                  onClick={() => {
                    showOriginal(false);
                    begin();
                    for (const event of version.events)
                      player.current?.push(event);
                  }}
                >
                  Replay
                </button>
              )}
              {playing && (
                <progress
                  aria-label="Workflow steps"
                  value={Math.min(labels.length, frame?.step ?? confirmed)}
                  max={labels.length || 1}
                />
              )}
              <button disabled={!at || busy} onClick={() => travel(at - 1)}>
                Undo
              </button>
              <button
                disabled={at === history.length - 1 || busy}
                onClick={() => travel(at + 1)}
              >
                Redo
              </button>
              {isEditable &&
                selectedLayer &&
                state.pages[index]?.id === selectedLayer.pageId && (
                  <>
                    <span className="image-controls">
                      <button onClick={() => edit("smaller")}>Smaller</button>
                      <button onClick={() => edit("larger")}>Larger</button>
                      <button onClick={() => edit("rotate")}>Rotate</button>
                      <button onClick={() => edit("delete")}>
                        Delete image
                      </button>
                    </span>
                  </>
                )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
