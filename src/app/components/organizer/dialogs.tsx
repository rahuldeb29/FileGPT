"use client";

import { useEffect, useRef, useState } from "react";
import { mmToPt, PAGE_SIZES, parsePosition } from "@/core/organizer/plan";
import {
  sourceColor,
  type BlankSpec,
  type OrgItem,
  type OrgSource,
  type OrgState,
} from "@/core/organizer/types";
import { itemLabel, useOrg } from "./context";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ImportIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "./icons";
import { Modal, btnPrimary, btnSecondary } from "./Modal";
import { SlideView } from "./SlideView";
import { ItemFrame, ratioOf, usePreview } from "./Thumbnail";

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/* ---------------------------------------------------------------- move to position */

export function MoveDialog({
  state,
  ids,
  stage,
  onMove,
  onClose,
}: {
  state: OrgState;
  ids: readonly string[];
  stage: number;
  onMove(index: number): void;
  onClose(): void;
}) {
  const { adapter, sources } = useOrg();
  const noun = adapter.noun;
  const first = state.items[ids[0]!]!;
  const current = state.order.indexOf(first.id) + 1;
  const total = state.order.length;
  const [value, setValue] = useState(String(current));
  const [error, setError] = useState<string | null>(null);
  const src = first.sourceId ? sources.get(first.sourceId) : undefined;
  const submit = () => {
    const r = parsePosition(value, total);
    if (!r.ok) return setError(r.message);
    onMove(r.index);
    onClose();
  };
  return (
    <Modal
      title={
        ids.length > 1 ? `Move ${ids.length} ${noun.many}` : `Move ${noun.one}`
      }
      onClose={onClose}
      testid="org-move-dialog"
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={btnPrimary}
            onClick={submit}
            data-testid="org-move-confirm"
          >
            Move
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex gap-4"
      >
        <div className="w-28 shrink-0">
          <ItemFrame item={first} stage={stage} noun={noun.one} eager />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted">Source</dt>
            <dd className="truncate text-ink">
              {first.blank ? `Blank ${noun.one}` : src?.name}
            </dd>
            {!first.blank && (
              <>
                <dt className="text-muted">Original</dt>
                <dd className="text-ink">
                  {cap(noun.one)} {first.index + 1}
                </dd>
              </>
            )}
            <dt className="text-muted">Now at</dt>
            <dd className="text-ink">
              Position {current} of {total}
            </dd>
          </dl>
          <label className="flex flex-col gap-1">
            <span className="font-medium text-ink">
              New position (1–{total})
            </span>
            <input
              autoFocus
              inputMode="numeric"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
              data-testid="org-move-input"
              aria-invalid={!!error}
              aria-describedby="org-move-help"
              className="h-10 rounded-lg border border-line-strong bg-surface px-3 text-ink tabular-nums focus:border-ember focus:outline-none"
            />
          </label>
          <p
            id="org-move-help"
            className={`text-xs ${error ? "text-bad" : "text-muted"}`}
            role={error ? "alert" : undefined}
          >
            {error ??
              (ids.length > 1
                ? `The ${ids.length} ${noun.many} stay together in their current order; the first lands at this position.`
                : "Everything else shifts to make room.")}
          </p>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------------- blank page size (PDF) */

type SizeChoice = "same" | "a4" | "a3" | "letter" | "custom";

export function BlankPageDialog({
  neighbour,
  onInsert,
  onClose,
}: {
  neighbour: BlankSpec;
  onInsert(spec: BlankSpec): void;
  onClose(): void;
}) {
  const [choice, setChoice] = useState<SizeChoice>("same");
  const [landscape, setLandscape] = useState(false);
  const [w, setW] = useState("210");
  const [h, setH] = useState("297");
  const [error, setError] = useState<string | null>(null);
  const mm = (pt: number) => Math.round((pt / 72) * 25.4);
  const submit = () => {
    let spec: BlankSpec;
    if (choice === "same") spec = neighbour;
    else if (choice === "custom") {
      const wv = Number(w);
      const hv = Number(h);
      if (!(wv >= 13 && wv <= 5080 && hv >= 13 && hv <= 5080))
        return setError("Enter a width and height between 13 and 5080 mm.");
      spec = { width: mmToPt(wv), height: mmToPt(hv) };
    } else {
      const p = PAGE_SIZES[choice];
      spec = landscape
        ? { width: p.height, height: p.width }
        : { width: p.width, height: p.height };
    }
    onInsert(spec);
    onClose();
  };
  const opt = (v: SizeChoice, label: string) => (
    <label className="flex h-10 items-center gap-2.5 rounded-lg px-2 hover:bg-paper">
      <input
        type="radio"
        name="blank-size"
        checked={choice === v}
        onChange={() => setChoice(v)}
        className="accent-[var(--ember)]"
      />
      <span className="text-sm text-ink">{label}</span>
    </label>
  );
  return (
    <Modal
      title="Insert a blank page"
      onClose={onClose}
      testid="org-blank-dialog"
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={btnPrimary}
            onClick={submit}
            data-testid="org-blank-confirm"
          >
            Insert page
          </button>
        </>
      }
    >
      <fieldset className="flex flex-col">
        <legend className="mb-1 text-sm font-medium text-ink">Page size</legend>
        {opt(
          "same",
          `Same as the page next to it (${mm(neighbour.width)} × ${mm(neighbour.height)} mm)`,
        )}
        {opt("a4", "A4 (210 × 297 mm)")}
        {opt("a3", "A3 (297 × 420 mm)")}
        {opt("letter", "Letter (8.5 × 11 in)")}
        {opt("custom", "Custom size")}
      </fieldset>
      {(choice === "a4" || choice === "a3" || choice === "letter") && (
        <label className="mt-2 flex items-center gap-2 px-2 text-sm text-ink-soft">
          <input
            type="checkbox"
            checked={landscape}
            onChange={(e) => setLandscape(e.target.checked)}
            className="accent-[var(--ember)]"
          />
          Landscape
        </label>
      )}
      {choice === "custom" && (
        <div className="mt-2 flex items-end gap-2 px-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted">Width (mm)</span>
            <input
              inputMode="decimal"
              value={w}
              onChange={(e) => setW(e.target.value)}
              className="h-10 w-24 rounded-lg border border-line-strong bg-surface px-3"
              data-testid="org-blank-w"
            />
          </label>
          <span className="pb-2.5 text-muted">×</span>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted">Height (mm)</span>
            <input
              inputMode="decimal"
              value={h}
              onChange={(e) => setH(e.target.value)}
              className="h-10 w-24 rounded-lg border border-line-strong bg-surface px-3"
              data-testid="org-blank-h"
            />
          </label>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 px-2 text-sm text-bad">
          {error}
        </p>
      )}
    </Modal>
  );
}

/* ---------------------------------------------------------------- item picker */

/** Grid of one source's pages/slides to pick from (import, replace). */
function SourceGrid({
  source,
  dims,
  picked,
  onPick,
  stage,
  single,
}: {
  source: OrgSource;
  dims: readonly { width: number; height: number }[];
  picked: ReadonlySet<number>;
  onPick(index: number): void;
  stage: number;
  single?: boolean;
}) {
  const { adapter } = useOrg();
  const items: OrgItem[] = dims.map((d, index) => ({
    id: `${source.id}-pick-${index}`,
    sourceId: source.id,
    index,
    rotation: 0,
    width: d.width,
    height: d.height,
  }));
  return (
    <ul
      className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6"
      data-testid="org-pick-grid"
    >
      {items.map((it) => {
        const on = picked.has(it.index);
        return (
          <li key={it.id}>
            <button
              type="button"
              onClick={() => onPick(it.index)}
              aria-pressed={single ? undefined : on}
              aria-label={`${cap(adapter.noun.one)} ${it.index + 1}`}
              data-testid="org-pick"
              className={`flex w-full flex-col gap-1 rounded-lg border p-1.5 text-xs transition-colors ${on ? "border-ember bg-ember-soft shadow-[0_0_0_1px_var(--ember)]" : "border-line hover:border-line-strong"}`}
            >
              <ItemFrame
                item={it}
                stage={stage}
                noun={adapter.noun.one}
                width={240}
              />
              <span className="text-muted tabular-nums">{it.index + 1}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export interface PendingImport {
  readonly source: OrgSource;
  readonly dims: readonly { width: number; height: number }[];
  /** Requested position (0-based insert index). */
  readonly at: number;
}

export function ImportDialog({
  pending,
  total,
  stage,
  onImport,
  onClose,
}: {
  pending: PendingImport;
  total: number;
  stage: number;
  onImport(indices: readonly number[] | null, at: number): void;
  onClose(): void;
}) {
  const { adapter } = useOrg();
  const noun = adapter.noun;
  const [mode, setMode] = useState<"all" | "some">("all");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [where, setWhere] = useState<"here" | "end">(
    pending.at >= total ? "end" : "here",
  );
  const count = mode === "all" ? pending.dims.length : picked.size;
  return (
    <Modal
      wide
      title={`Import from ${pending.source.name}`}
      onClose={onClose}
      testid="org-import-dialog"
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={btnPrimary}
            disabled={count === 0}
            data-testid="org-import-confirm"
            onClick={() => {
              onImport(
                mode === "all" ? null : [...picked].sort((a, b) => a - b),
                where === "end" ? total : pending.at,
              );
              onClose();
            }}
          >
            <ImportIcon size={16} /> Import {count}{" "}
            {count === 1 ? noun.one : noun.many}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <legend className="sr-only">What to import</legend>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={mode === "all"}
                onChange={() => setMode("all")}
                className="accent-[var(--ember)]"
              />
              Every {noun.one} ({pending.dims.length})
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={mode === "some"}
                onChange={() => setMode("some")}
                className="accent-[var(--ember)]"
                data-testid="org-import-some"
              />
              Selected {noun.many}
            </label>
          </fieldset>
          <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <legend className="sr-only">Where</legend>
            {pending.at < total && (
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={where === "here"}
                  onChange={() => setWhere("here")}
                  className="accent-[var(--ember)]"
                />
                At position {pending.at + 1}
              </label>
            )}
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={where === "end"}
                onChange={() => setWhere("end")}
                className="accent-[var(--ember)]"
              />
              At the end
            </label>
          </fieldset>
        </div>
        {mode === "some" && (
          <SourceGrid
            source={pending.source}
            dims={pending.dims}
            picked={picked}
            stage={stage}
            onPick={(i) =>
              setPicked((p) => {
                const n = new Set(p);
                if (n.has(i)) n.delete(i);
                else n.add(i);
                return n;
              })
            }
          />
        )}
      </div>
    </Modal>
  );
}

export function ReplaceDialog({
  state,
  target,
  dimsOf,
  stage,
  onReplace,
  onAddFile,
  onClose,
}: {
  state: OrgState;
  target: OrgItem;
  dimsOf(sourceId: string): readonly { width: number; height: number }[];
  stage: number;
  onReplace(sourceId: string, index: number): void;
  onAddFile(): void;
  onClose(): void;
}) {
  const { adapter, sources } = useOrg();
  const [sourceId, setSourceId] = useState(
    target.sourceId ?? state.sources[0]?.id ?? "",
  );
  const source = sources.get(sourceId);
  const position = state.order.indexOf(target.id) + 1;
  return (
    <Modal
      wide
      title={`Replace ${adapter.noun.one} ${position}`}
      onClose={onClose}
      testid="org-replace-dialog"
      footer={
        <button type="button" className={btnSecondary} onClick={onClose}>
          Cancel
        </button>
      }
    >
      <p className="mb-3 text-sm text-muted">
        Replacing {itemLabel(target, sources, adapter.noun.one)}. Choose the{" "}
        {adapter.noun.one} to put in its place.
      </p>
      <div className="mb-3 flex flex-wrap gap-2">
        {state.sources.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSourceId(s.id)}
            aria-pressed={s.id === sourceId}
            className={`inline-flex h-9 max-w-60 items-center gap-2 rounded-lg border px-3 text-sm ${s.id === sourceId ? "border-ember bg-ember-soft text-ink" : "border-line text-ink-soft hover:border-line-strong"}`}
          >
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: sourceColor(s.color).solid }}
            />
            <span className="truncate">{s.name}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={onAddFile}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-dashed border-line-strong px-3 text-sm text-ink-soft hover:border-ember hover:text-ember"
        >
          <ImportIcon size={16} /> From another file…
        </button>
      </div>
      {source && (
        <SourceGrid
          single
          source={source}
          dims={dimsOf(source.id)}
          picked={new Set()}
          stage={stage}
          onPick={(i) => {
            onReplace(source.id, i);
            onClose();
          }}
        />
      )}
    </Modal>
  );
}

/* ---------------------------------------------------------------- preview */

export function PreviewDialog({
  state,
  id,
  onNavigate,
  onClose,
}: {
  state: OrgState;
  id: string;
  onNavigate(id: string): void;
  onClose(): void;
}) {
  const { adapter, sources } = useOrg();
  const item = state.items[id];
  const at = state.order.indexOf(id);
  const [zoom, setZoom] = useState(1);
  const stage = useRef<HTMLDivElement>(null);
  const prev = state.order[at - 1];
  const next = state.order[at + 1];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && prev) onNavigate(prev);
      if (e.key === "ArrowRight" && next) onNavigate(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, onNavigate]);

  if (!item) return null;
  const noun = adapter.noun.one;
  return (
    <Modal
      wide
      title={`${cap(noun)} ${at + 1} of ${state.order.length}`}
      onClose={onClose}
      testid="org-preview-dialog"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              className={btnSecondary}
              disabled={!prev}
              onClick={() => prev && onNavigate(prev)}
              aria-label={`Previous ${noun}`}
              data-testid="org-preview-prev"
            >
              <ChevronLeftIcon />
            </button>
            <button
              type="button"
              className={btnSecondary}
              disabled={!next}
              onClick={() => next && onNavigate(next)}
              aria-label={`Next ${noun}`}
              data-testid="org-preview-next"
            >
              <ChevronRightIcon />
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className={btnSecondary}
              disabled={zoom <= 0.5}
              onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
              aria-label="Zoom out"
            >
              <ZoomOutIcon />
            </button>
            <span
              className="w-14 text-center text-sm text-muted tabular-nums"
              aria-live="polite"
            >
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              className={btnSecondary}
              disabled={zoom >= 3}
              onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
              aria-label="Zoom in"
            >
              <ZoomInIcon />
            </button>
            <button
              type="button"
              className={btnSecondary}
              disabled={zoom === 1}
              onClick={() => setZoom(1)}
              data-testid="org-preview-fit"
            >
              Fit
            </button>
            <button
              type="button"
              className={btnSecondary}
              data-testid="org-preview-fullscreen"
              onClick={() => {
                const el = stage.current;
                if (!el) return;
                if (document.fullscreenElement) void document.exitFullscreen();
                else void el.requestFullscreen?.().catch(() => {});
              }}
            >
              Full screen
            </button>
          </div>
        </div>
      }
    >
      <p
        className="mb-3 truncate text-sm text-muted"
        data-testid="org-preview-info"
      >
        {itemLabel(item, sources, noun)}
        {item.rotation ? ` · rotated ${item.rotation}°` : ""}
      </p>
      <div
        ref={stage}
        className="overflow-auto rounded-lg bg-paper p-3 [&:fullscreen]:flex [&:fullscreen]:items-center [&:fullscreen]:bg-black"
      >
        <div
          className="mx-auto"
          style={{
            width: `${zoom * 100}%`,
            maxWidth: zoom <= 1 ? `calc(60dvh * ${ratioOf(item)})` : undefined,
          }}
        >
          <LargePreview key={id} item={item} />
        </div>
      </div>
    </Modal>
  );
}

function LargePreview({ item }: { item: OrgItem }) {
  const { adapter } = useOrg();
  const { preview } = usePreview(item, 1400, true);
  const r = ratioOf(item);
  const turned = item.rotation % 180 !== 0;
  return (
    <div className="flex flex-col gap-2">
      <div
        className="relative w-full overflow-hidden bg-white shadow-card"
        style={{ aspectRatio: r }}
      >
        <div
          className="absolute top-1/2 left-1/2"
          style={{
            width: turned ? `${(1 / r) * 100}%` : "100%",
            height: turned ? `${r * 100}%` : "100%",
            transform: `translate(-50%, -50%) rotate(${item.rotation}deg)`,
          }}
        >
          {item.blank ? (
            <div className="grid size-full place-items-center text-sm text-muted">
              Blank {adapter.noun.one}
            </div>
          ) : preview?.type === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview.url} alt="" className="size-full" />
          ) : preview?.type === "slide" ? (
            <SlideView slide={preview.slide} deck={preview.deck} />
          ) : (
            <div className="size-full animate-pulse bg-paper motion-reduce:animate-none" />
          )}
        </div>
      </div>
      {preview?.type === "slide" && (
        <p
          className="text-xs leading-relaxed text-muted"
          data-testid="org-preview-note"
        >
          Simplified preview drawn by FileForge from the slide&apos;s text,
          shapes and pictures. Fonts, effects and spacing can differ from
          PowerPoint; the exported file keeps the original slide exactly.
          {preview.slide.notShown.length > 0 &&
            ` Not shown here: ${preview.slide.notShown.join(", ")}.`}
          {preview.slide.hidden && " This slide is hidden in the slide show."}
        </p>
      )}
    </div>
  );
}
