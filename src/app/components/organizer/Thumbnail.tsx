"use client";

import {
  memo,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { sourceColor, type OrgItem } from "@/core/organizer/types";
import type { Preview } from "@/lib/organizer/adapters";
import { CopyIcon, DotsIcon, EyeIcon, RotateCwIcon, TrashIcon } from "./icons";
import { itemLabel, useOrg } from "./context";
import { SlideView } from "./SlideView";

/** Lazily loads an item's preview once its element is near the viewport. */
export function usePreview(
  item: OrgItem,
  width: number,
  eager = false,
): {
  ref: (el: HTMLElement | null) => void;
  preview: Preview | null;
  failed: boolean;
} {
  const { adapter } = useOrg();
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [visible, setVisible] = useState(eager);
  const [state, setState] = useState<{
    key: string;
    preview: Preview | null;
    failed: boolean;
  }>({
    key: "",
    preview: null,
    failed: false,
  });
  const key = `${item.sourceId}:${item.index}:${width}`;

  useEffect(() => {
    if (eager || !el) return;
    const io = new IntersectionObserver(
      (entries) => setVisible(entries.some((e) => e.isIntersecting)),
      { rootMargin: "400px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [el, eager]);

  useEffect(() => {
    if (!visible || item.blank || !item.sourceId || state.key === key) return;
    const controller = new AbortController();
    adapter.preview(item.sourceId, item.index, width, controller.signal).then(
      (preview) => setState({ key, preview, failed: false }),
      () => {
        if (!controller.signal.aborted)
          setState({ key, preview: null, failed: true });
      },
    );
    return () => controller.abort();
  }, [
    visible,
    key,
    item.blank,
    item.sourceId,
    item.index,
    width,
    adapter,
    state.key,
  ]);

  return {
    ref: setEl,
    preview: state.key === key ? state.preview : null,
    failed: state.key === key && state.failed,
  };
}

/** Display aspect ratio, after rotation. */
export const ratioOf = (item: OrgItem) =>
  item.rotation % 180 ? item.height / item.width : item.width / item.height;

/**
 * The page/slide picture at its true aspect ratio inside a uniform stage, so the grid stays
 * even without distorting anything.
 */
export function ItemFrame({
  item,
  width = 360,
  stage,
  eager,
  noun,
}: {
  item: OrgItem;
  width?: number;
  stage: number;
  eager?: boolean;
  noun: string;
}) {
  const { sources } = useOrg();
  const { ref, preview, failed } = usePreview(item, width, eager);
  const r = ratioOf(item);
  const wide = r >= stage;
  const turned = item.rotation % 180 !== 0;
  const src = item.sourceId ? sources.get(item.sourceId) : undefined;
  return (
    <div
      ref={ref}
      className="grid w-full place-items-center"
      style={{ aspectRatio: stage }}
    >
      <div
        className="relative overflow-hidden rounded-[3px] bg-white shadow-[0_0_0_1px_rgb(16_18_24/0.1),0_1px_3px_rgb(16_18_24/0.12)]"
        data-testid="org-frame"
        style={{
          aspectRatio: r,
          width: wide ? "100%" : "auto",
          height: wide ? "auto" : "100%",
        }}
      >
        <div
          className="absolute top-1/2 left-1/2 transition-transform duration-200 motion-reduce:transition-none"
          style={{
            // Turned 90°/270°: the unrotated picture is as wide as the frame is tall.
            width: turned ? `${(1 / r) * 100}%` : "100%",
            height: turned ? `${r * 100}%` : "100%",
            transform: `translate(-50%, -50%) rotate(${item.rotation}deg)`,
          }}
        >
          {item.blank ? (
            <div className="grid size-full place-items-center bg-white text-[11px] text-muted">
              Blank {noun}
            </div>
          ) : preview?.type === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={preview.url}
              alt=""
              draggable={false}
              className="pointer-events-none size-full select-none"
            />
          ) : preview?.type === "slide" ? (
            preview.slide.ok ? (
              <SlideView slide={preview.slide} deck={preview.deck} />
            ) : (
              <Fallback
                title={`${noun[0]!.toUpperCase()}${noun.slice(1)} ${item.index + 1}`}
                detail={`${src?.name ?? ""}: this ${noun} couldn't be previewed. It is still included in the export.`}
              />
            )
          ) : failed ? (
            <Fallback
              title={`${noun[0]!.toUpperCase()}${noun.slice(1)} ${item.index + 1}`}
              detail={`${src?.name ?? ""}: no preview. It is still included in the export.`}
            />
          ) : (
            <div className="size-full animate-pulse bg-paper motion-reduce:animate-none" />
          )}
        </div>
      </div>
    </div>
  );
}

function Fallback({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex size-full flex-col items-center justify-center gap-1 bg-paper p-2 text-center">
      <span className="text-[11px] font-semibold text-ink-soft">{title}</span>
      <span className="line-clamp-3 text-[10px] leading-tight text-muted">
        {detail}
      </span>
    </div>
  );
}

export interface ThumbHandlers {
  onSelect(id: string, e: MouseEvent | KeyboardEvent): void;
  onMenu(id: string, at: { x: number; y: number } | HTMLElement): void;
  onPreview(id: string): void;
  onDelete(id: string): void;
  onDuplicate(id: string): void;
  onRotate(id: string): void;
  onInsert(position: number, anchor: HTMLElement): void;
}

const quick =
  "inline-flex size-8 items-center justify-center rounded-lg bg-surface/95 text-ink-soft shadow-card ring-1 ring-line transition-colors hover:bg-surface hover:text-ink focus-visible:opacity-100 [@media(hover:none)]:size-9";

/** One page/slide card in the sortable grid. */
export const SortableThumbnail = memo(function SortableThumbnail({
  item,
  position,
  total,
  selected,
  selectMode,
  dimmed,
  sortable,
  stage,
  handlers,
  insertable,
}: {
  item: OrgItem;
  position: number;
  total: number;
  selected: boolean;
  selectMode: boolean;
  dimmed: boolean;
  sortable: boolean;
  stage: number;
  handlers: ThumbHandlers;
  insertable: boolean;
}) {
  const { adapter, sources } = useOrg();
  const noun = adapter.noun.one;
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id, disabled: !sortable });
  const pointer = useRef<string>("mouse");
  const src = item.sourceId ? sources.get(item.sourceId) : undefined;
  const color = src ? sourceColor(src.color) : null;
  const label = itemLabel(item, sources, noun);

  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      role="listitem"
      data-testid="org-item"
      data-item={item.id}
      data-label={item.blank ? "blank" : `${src?.name ?? ""}#${item.index + 1}`}
      data-selected={selected || undefined}
      className={`group/thumb relative ${dimmed ? "opacity-35" : ""}`}
    >
      {insertable && (
        <InsertButton
          position={position - 1}
          onInsert={handlers.onInsert}
          side="left"
          label={`Insert before ${noun} ${position}`}
        />
      )}
      <div
        {...attributes}
        {...listeners}
        aria-roledescription={`sortable ${noun}`}
        aria-label={`${noun[0]!.toUpperCase()}${noun.slice(1)} ${position} of ${total}: ${label}${item.rotation ? `, rotated ${item.rotation}°` : ""}${selected ? ", selected" : ""}`}
        aria-pressed={selected}
        data-testid="org-card"
        onPointerDown={(e: PointerEvent) => {
          pointer.current = e.pointerType;
          listeners?.onPointerDown?.(e);
        }}
        onClick={(e) => handlers.onSelect(item.id, e)}
        onDoubleClick={() => handlers.onPreview(item.id)}
        onContextMenu={(e) => {
          // On touch screens a long press drags; it must not also open a menu.
          e.preventDefault();
          if (pointer.current === "touch") return;
          handlers.onMenu(item.id, { x: e.clientX, y: e.clientY });
        }}
        onKeyDown={(e) => {
          listeners?.onKeyDown?.(e);
          if (e.defaultPrevented) return;
          if (e.key === "Enter") {
            e.preventDefault();
            handlers.onSelect(item.id, e);
          } else if (
            e.key === "ContextMenu" ||
            (e.key === "F10" && e.shiftKey)
          ) {
            e.preventDefault();
            handlers.onMenu(item.id, e.currentTarget as HTMLElement);
          }
        }}
        className={[
          "relative flex cursor-grab touch-manipulation flex-col gap-2 rounded-xl border p-2 select-none [-webkit-touch-callout:none] active:cursor-grabbing sm:p-2.5",
          "transition-[border-color,box-shadow] duration-150",
          selected
            ? "border-ember bg-ember-soft shadow-[0_0_0_1px_var(--ember)]"
            : "border-line bg-surface shadow-card hover:border-line-strong hover:shadow-lift",
          isDragging
            ? "border-dashed border-ember bg-ember-soft shadow-none [&>*]:opacity-0"
            : "",
        ].join(" ")}
      >
        <ItemFrame item={item} stage={stage} noun={noun} />
        <div className="flex min-w-0 items-center gap-1.5 text-xs">
          <span
            className={`inline-flex h-5 min-w-6 shrink-0 items-center justify-center rounded-md px-1 font-semibold tabular-nums ${selected ? "bg-ember text-on-ember" : "bg-paper-deep text-ink"}`}
            data-testid="org-position"
          >
            {position}
          </span>
          {color ? (
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: color.solid }}
              aria-hidden
            />
          ) : null}
          <span className="min-w-0 flex-1 text-muted" title={label}>
            {item.blank ? (
              <span className="italic">Blank {noun}</span>
            ) : (
              <span className="flex min-w-0">
                <span className="truncate text-ink-soft">
                  {src?.name.replace(/\.(pdf|pptx)$/i, "")}
                </span>
                <span className="shrink-0" data-testid="org-original">
                  &nbsp;· {item.index + 1}
                </span>
              </span>
            )}
          </span>
          {item.rotation ? (
            <span className="shrink-0 text-[10px] text-muted">
              {item.rotation}°
            </span>
          ) : null}
        </div>
        {isDragging && (
          <span
            className="absolute inset-y-3 -left-[7px] w-1 rounded-full bg-ember opacity-100!"
            aria-hidden
          />
        )}
      </div>

      {/* Selection checkbox: always in selection mode, otherwise when selected. */}
      {(selectMode || selected) && !isDragging && (
        <span
          aria-hidden
          className={`pointer-events-none absolute top-3.5 left-3.5 flex size-6 items-center justify-center rounded-md border-2 ${selected ? "border-ember bg-ember text-on-ember" : "border-line-strong bg-surface/95"}`}
        >
          {selected && (
            <svg
              viewBox="0 0 24 24"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
            >
              <path d="m5 12 4.5 4.5L19 7" />
            </svg>
          )}
        </span>
      )}

      {!isDragging && (
        <div className="absolute top-3 right-3 flex flex-col gap-1">
          <div className="hidden flex-col gap-1 opacity-0 transition-opacity group-focus-within/thumb:opacity-100 group-hover/thumb:opacity-100 [@media(hover:hover)]:flex">
            <button
              type="button"
              className={quick}
              aria-label={`Preview ${noun} ${position}`}
              title="Preview"
              onClick={() => handlers.onPreview(item.id)}
            >
              <EyeIcon size={16} />
            </button>
            {adapter.kind === "pdf" && (
              <button
                type="button"
                className={quick}
                aria-label={`Rotate ${noun} ${position} clockwise`}
                title="Rotate clockwise"
                onClick={() => handlers.onRotate(item.id)}
              >
                <RotateCwIcon size={16} />
              </button>
            )}
            <button
              type="button"
              className={quick}
              aria-label={`Duplicate ${noun} ${position}`}
              title="Duplicate"
              onClick={() => handlers.onDuplicate(item.id)}
            >
              <CopyIcon size={16} />
            </button>
            <button
              type="button"
              className={`${quick} hover:text-bad`}
              aria-label={`Delete ${noun} ${position}`}
              title="Delete"
              data-testid="org-quick-delete"
              onClick={() => handlers.onDelete(item.id)}
            >
              <TrashIcon size={16} />
            </button>
          </div>
          <button
            type="button"
            className={`${quick} hover:text-bad [@media(hover:hover)]:hidden`}
            aria-label={`Delete ${noun} ${position}`}
            data-testid="org-touch-delete"
            onClick={() => handlers.onDelete(item.id)}
          >
            <TrashIcon size={16} />
          </button>
          <button
            type="button"
            className={`${quick} opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/thumb:opacity-100`}
            aria-label={`More actions for ${noun} ${position}`}
            aria-haspopup="menu"
            data-testid="org-more"
            onClick={(e) => handlers.onMenu(item.id, e.currentTarget)}
          >
            <DotsIcon size={16} />
          </button>
        </div>
      )}
      {insertable && position === total && (
        <InsertButton
          position={position}
          onInsert={handlers.onInsert}
          side="right"
          label={`Insert after ${noun} ${position}`}
        />
      )}
    </div>
  );
});

/** A round "+" in the gap beside a card: insert at an exact position. */
function InsertButton({
  position,
  side,
  label,
  onInsert,
}: {
  position: number;
  side: "left" | "right";
  label: string;
  onInsert(position: number, anchor: HTMLElement): void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-testid="org-insert"
      data-position={position}
      onClick={(e) => onInsert(position, e.currentTarget)}
      className={`absolute top-1/2 z-10 hidden size-7 -translate-y-1/2 items-center justify-center rounded-full border border-line-strong bg-surface text-ink-soft opacity-0 shadow-card transition-opacity group-hover/thumb:opacity-100 hover:border-ember hover:text-ember focus-visible:opacity-100 [@media(hover:hover)]:flex ${side === "left" ? "-left-3 sm:-left-[1.15rem]" : "-right-3 sm:-right-[1.15rem]"}`}
    >
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        aria-hidden
      >
        <path d="M12 5v14M5 12h14" />
      </svg>
    </button>
  );
}

/** The floating card under the pointer while dragging. */
export function DragCard({
  item,
  count,
  stage,
}: {
  item: OrgItem;
  count: number;
  stage: number;
}): ReactNode {
  const { adapter } = useOrg();
  return (
    <div className="relative" data-testid="org-drag-overlay">
      {count > 1 && (
        <>
          <div className="absolute inset-0 translate-x-2 translate-y-2 rounded-xl border border-line bg-surface shadow-card" />
          <div className="absolute inset-0 translate-x-1 translate-y-1 rounded-xl border border-line bg-surface" />
        </>
      )}
      <div className="relative flex scale-[1.04] cursor-grabbing flex-col rounded-xl border border-ember bg-surface p-2 shadow-lift sm:p-2.5">
        <ItemFrame item={item} stage={stage} noun={adapter.noun.one} eager />
      </div>
      {count > 1 && (
        <span className="absolute -top-2.5 -right-2.5 flex h-7 min-w-7 items-center justify-center rounded-full bg-ember px-2 text-sm font-bold text-on-ember shadow-lift">
          {count}
        </span>
      )}
    </div>
  );
}
