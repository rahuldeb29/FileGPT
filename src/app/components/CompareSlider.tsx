"use client";
/* eslint-disable @next/next/no-img-element */
import { useRef, useState } from "react";
export function CompareSlider({
  before,
  after,
  beforeLabel,
  afterLabel,
  start = "Compare",
  allowOverlay = true,
  info = "",
  compact = false,
}: {
  before: string;
  after?: string;
  beforeLabel: string;
  afterLabel: string;
  start?: string;
  allowOverlay?: boolean;
  info?: string;
  compact?: boolean;
}) {
  const [mode, choose] = useState(start),
    [zoom, scale] = useState(1),
    [split, divide] = useState(50),
    [pan, setPan] = useState([0, 0]),
    [dims, setDims] = useState<Record<string, string>>({});
  const host = useRef<HTMLDivElement>(null),
    drag = useRef([0, 0]);
  const active = !after
    ? "Before"
    : !allowOverlay && mode === "Compare"
      ? "Side by side"
      : mode;
  const fit = () => {
    scale(1);
    setPan([0, 0]);
  };
  function picture(url: string, label: string, original: boolean) {
    return (
      <div
        className={
          active === "Side by side"
            ? "relative flex-1 overflow-hidden"
            : "absolute inset-0 overflow-hidden"
        }
        style={{
          clipPath:
            active !== "Compare"
              ? undefined
              : original
                ? "inset(0 " + (100 - split) + "% 0 0)"
                : "inset(0 0 0 " + split + "%)",
        }}
      >
        <img
          data-testid={original ? "preview-before" : "preview-after"}
          draggable={false}
          alt={label}
          src={url}
          onLoad={(e) => {
            const el = e.currentTarget;
            setDims((d) => ({
              ...d,
              [url]: el.naturalWidth + " × " + el.naturalHeight,
            }));
          }}
          style={{
            transform:
              "translate(" +
              pan[0] +
              "px," +
              pan[1] +
              "px) scale(" +
              zoom +
              ")",
          }}
          className="pointer-events-none absolute inset-0 size-full object-contain"
        />
        <span
          className={
            "absolute top-2 rounded bg-black/70 px-2 py-1 text-white " +
            (original ? "left-2" : "right-2")
          }
        >
          {original ? "Original" : "Result"}
        </span>
      </div>
    );
  }
  return (
    <div
      ref={host}
      className="min-w-0 rounded-xl bg-surface text-xs text-ink fullscreen:flex fullscreen:flex-col fullscreen:p-3"
      data-testid="comparison"
    >
      <div className="flex flex-wrap items-center gap-1 py-2">
        {["Before", "After", "Side by side", "Compare"].map((m) => (
          <button
            type="button"
            key={m}
            aria-pressed={active === m}
            disabled={
              (!after && m !== "Before") || (!allowOverlay && m === "Compare")
            }
            className="rounded-lg border border-line px-3 py-2 aria-pressed:bg-ember aria-pressed:text-on-ember disabled:opacity-40"
            onClick={() => {
              fit();
              choose(m);
            }}
          >
            {m}
          </button>
        ))}
        <button
          type="button"
          className="ml-auto p-2"
          onClick={() =>
            document.fullscreenElement
              ? document.exitFullscreen()
              : host.current?.requestFullscreen?.()
          }
        >
          Full screen
        </button>
      </div>
      <div
        className={
          "checker relative flex flex-1 gap-1 overflow-hidden rounded-xl border border-line " +
          (compact ? "min-h-56" : "min-h-[clamp(280px,52vh,760px)]")
        }
        style={{
          touchAction: zoom > 1 ? "none" : "pan-y",
          cursor: zoom > 1 ? "grab" : "default",
        }}
        onPointerDown={(e) => {
          if (zoom > 1) {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = [e.clientX - pan[0], e.clientY - pan[1]];
          }
        }}
        onPointerMove={(e) => {
          if (zoom > 1 && e.currentTarget.hasPointerCapture(e.pointerId)) {
            const clamp = (x: number, max: number) =>
              Math.min(max, Math.max(-max, x));
            setPan([
              clamp(
                e.clientX - drag.current[0],
                ((zoom - 1) * e.currentTarget.clientWidth) /
                  (active === "Side by side" ? 4 : 2),
              ),
              clamp(
                e.clientY - drag.current[1],
                ((zoom - 1) * e.currentTarget.clientHeight) / 2,
              ),
            ]);
          }
        }}
      >
        {active !== "After" && picture(before, beforeLabel, true)}
        {after && active !== "Before" && picture(after, afterLabel, false)}
        {active === "Compare" && (
          <>
            <div
              style={{ left: split + "%" }}
              className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow ring-1 ring-black/25"
            >
              <span className="absolute top-1/2 -translate-x-1/2 rounded-full bg-ember p-3 text-on-ember">
                ↔
              </span>
            </div>
            <input
              type="range"
              aria-label="Compare original and result"
              data-testid="compare"
              className="absolute inset-0 size-full touch-none cursor-ew-resize opacity-0"
              style={
                zoom > 1
                  ? {
                      clipPath:
                        "inset(0 calc(" +
                        (100 - split) +
                        "% - 24px) 0 calc(" +
                        split +
                        "% - 24px))",
                    }
                  : undefined
              }
              value={split}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => divide(+e.target.value)}
            />
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 py-2">
        <span>Zoom {Math.round(zoom * 100)}%</span>
        <input
          className="min-w-16 flex-1 accent-ember"
          aria-label="Zoom"
          type="range"
          min={1}
          max={5}
          step={0.1}
          value={zoom}
          onChange={(e) => {
            scale(+e.target.value);
            setPan([0, 0]);
          }}
        />
        <button type="button" onClick={fit}>
          Fit
        </button>
        <button
          type="button"
          onClick={() => {
            fit();
            divide(50);
            choose(start);
          }}
        >
          Reset
        </button>
      </div>
      <p className="text-muted">
        {dims[before]} {after && dims[after] ? " → " + dims[after] : ""} {info}
      </p>
    </div>
  );
}
