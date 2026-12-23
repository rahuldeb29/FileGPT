"use client";
import { Pointer } from "./Pointer";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import {
  artifactId,
  describe as artifactOf,
  nextStamp,
  type Edited,
  type Entry,
} from "./HomeWorkspace";
import type { Context, Placed } from "@/core/language/interpret";
import { PHASES, type Phase } from "@/core/lifecycle";
import type { ImageStep } from "@/core/composition";
import type { Plan, Step } from "@/core/plan";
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
import { CommandBar, type Ready } from "./CommandBar";
import { PdfPair } from "./PdfPair";
import { PdfCanvas } from "./PdfCanvas";

type Version = {
  state: Snapshot;
  events: Execution[];
  label: string;
  stamp: number;
  plan?: Plan;
};
const drafts = new WeakMap<
  File,
  { sources: string; history: Version[]; at: number }
>();
type Confirmation = Review & { approve: (layer: Layer) => void };
const asSource = (item: Entry) => ({
  id: artifactId(item),
  bytes: item.bytes!,
  name: item.file.name,
});
/** Edits this workspace can make itself: pictures in the PDF, then compression. */
function split(plan: Plan, pdf: string): [Plan, Plan] {
  const here = (s: Step) => !s.on || (s.on.length === 1 && s.on[0] === pdf);
  let n = 0;
  while (n < plan.length && plan[n].op === "place" && here(plan[n])) n++;
  const next = plan[n];
  if (next?.op === "compress" && (next.on ? here(next) : n > 0)) n++;
  return [plan.slice(0, n), plan.slice(n)];
}
export function LiveWorkspace({
  entries,
  pictures,
  lastStamp,
  onUseResult,
  ...props
}: Omit<ComponentProps<typeof CommandBar>, "run"> & {
  entries: Entry[];
  /** Every picture in the workspace, in the order instructions count them. */
  pictures: Entry[];
  /** When the latest change outside this workspace was made. */
  lastStamp: number;
  run: (
    plan: Plan,
    text: string,
    reading?: Ready,
    edited?: Edited,
  ) => Promise<void>;
  onUseResult: (file: File) => void;
}) {
  const pdf = entries.find((i) => i.pages)!;
  const base = asSource(pdf);
  const images = pictures.map(asSource);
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
        {
          state: original(base, pdf.pages!),
          events: [],
          label: "Original",
          stamp: 0,
        },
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
  const [target, limit] = useState(String(state.target ?? ""));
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
    limit(String(history[index].state.target ?? ""));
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
  /** What an instruction can refer to: the edited PDF and the pictures already in it. */
  const known: Context = {
    ...props.context!,
    files: props.context!.files.map((f) =>
      f.id === base.id
        ? { ...f, pages: state.pages.length, bytes: state.bytes.length }
        : f,
    ),
    page: page + 1,
    ...(at > 0
      ? {
          focus: [base.id],
          last: { plan: version.plan!, files: [artifactOf(pdf)] },
        }
      : {}),
    placed: [
      // Pictures an earlier step saved into the pages follow those pages.
      ...(props.context!.placed ?? []).flatMap((p): Placed[] => {
        const now = state.pages.findIndex((q) => q.original === p.page - 1);
        return now < 0 ? [] : [{ ...p, page: now + 1 }];
      }),
      ...state.layers.map((l): Placed => {
        const n = state.pages.findIndex((p) => p.id === l.pageId);
        return {
          image: l.source,
          page: n + 1,
          own: state.pages[n].original === null,
        };
      }),
    ],
  };
  async function command(plan: Plan, text: string, reading: Ready) {
    if (busy) return;
    const [only] = plan;
    if (plan.length === 1 && only.op === "undo")
      return at && version.stamp > lastStamp
        ? travel(at - 1)
        : props.run(plan, text, reading);
    if (plan.length === 1 && only.op === "redo")
      return history[at + 1] ? travel(at + 1) : props.run(plan, text, reading);
    // A correction starts from files this canvas no longer shows.
    if (reading.over) {
      end();
      return props.run(plan, text, reading);
    }
    const [edits, rest] = split(plan, base.id);
    let bytes = state.bytes;
    if (edits.length) {
      const done = await run(edits, text);
      // The message is already shown. Later steps must not run on an unfinished document.
      if (!done) throw Error("");
      if (rest.length && done.warning) throw Error(done.warning);
      bytes = done.bytes;
    }
    if (rest.length) {
      end();
      await props.run(rest, text, reading, {
        artifact: base.id,
        file: bytes === base.bytes ? pdf.file : file({ ...state, bytes }),
      });
    }
  }
  async function run(
    plan: Plan,
    text: string,
    manual?: Layer,
    low = false,
  ): Promise<Snapshot | undefined> {
    if (busy) return;
    plan = plan.map(({ on: _on, ...s }) => {
      void _on;
      return s.op === "place" && s.mode === "new"
        ? { ...s, pageSize, margin }
        : s;
    }) as Plan;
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
    // The label shows the limit that was asked for, from the first moment.
    const asked = plan.find((s) => s.op === "compress")?.targetKB;
    if (asked) limit(String(asked));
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
        { state: result, events, label: text, stamp: nextStamp(), plan },
      ];
      if (next.length > 10) next.splice(1, 1);
      store(next);
      go(next.length - 1);
      choose(undefined);
      if (!player.current && plan.some((p) => p.op === "place")) navigate(last);
      return result;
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
    if (!n) return fail("That picture is no longer in the workspace.");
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
  const made = !!pdf.made;
  const phase: Phase = error
    ? error.startsWith("Cancelled")
      ? "cancelled"
      : "failed"
    : review || (!busy && state.warning)
      ? "attention"
      : !busy
        ? "completed"
        : labels.length < 2
          ? "preparing"
          : confirmed >= labels.length - 1
            ? "validating"
            : "processing";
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
        context={known}
        settle={async (text) => {
          const facts = await props.settle!(text);
          const colors = new Map(facts.files.map((f) => [f.id, f.color]));
          return {
            ...known,
            files: known.files.map((f) => {
              const color = colors.get(f.id);
              return color ? { ...f, color } : f;
            }),
          };
        }}
        run={command}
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
      {(playing || made || at > 0 || history.length > 1) && (
        <div className="transport" role="group" aria-label="Document actions">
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
                for (const event of version.events) player.current?.push(event);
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
          <button
            disabled={!at || busy}
            onClick={() =>
              version.stamp > lastStamp
                ? travel(at - 1)
                : void props.run([{ op: "undo" }], "Undo")
            }
          >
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
                  <button onClick={() => edit("delete")}>Delete image</button>
                </span>
              </>
            )}
          {(at > 0 || made) && (
            <button
              className="download-result"
              data-testid="live-download"
              onClick={download}
            >
              ↓　Download {busy ? "previous version" : "result"}
            </button>
          )}
        </div>
      )}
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
              <small className="ml-auto text-xs" role="status">
                {playing && paused ? "Paused" : PHASES[phase]}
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
                const missed =
                  label === "Compress PDF" && !busy && !!state.warning;
                const done =
                  !missed && i < confirmed && (!playing || i < current);
                return (
                  <li
                    key={i}
                    data-compression={
                      label === "Compress PDF" ? "true" : undefined
                    }
                    data-active={i === current}
                    data-done={done}
                  >
                    <i>{missed ? "!" : done ? "✓" : ""}</i>
                    <div>
                      {label}
                      {label === "Compress PDF" && (
                        <small>
                          {progress && (!playing || i <= current)
                            ? progress + " · "
                            : ""}
                          {target &&
                            "Target < " +
                              (state.target && !busy ? state.target : target) +
                              " KB"}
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
          {(at > 0 || made) && (
            <div className="live-result">
              <strong>{at ? file(state).name : base.name}</strong>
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

              <div className="flex justify-between gap-2 pt-2 text-xs">
                <button
                  disabled={(!isEditable && !compare) || !at}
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
        </aside>
      </div>
    </div>
  );
}
