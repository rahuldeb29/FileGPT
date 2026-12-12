"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { filesFromTransfer, ingestFiles } from "@/lib/ingest";
import { LockIcon } from "./icons";

interface UniversalDropzoneProps {
  busy?: boolean;
  title?: string;
  hint?: string;
}

/** Original illustration: two fanned documents with an upload arrow. */
function DropArt({ active }: { active: boolean }) {
  return (
    <svg
      width="112"
      height="88"
      viewBox="0 0 112 88"
      fill="none"
      aria-hidden
      className="transition-transform duration-200 group-hover:-translate-y-1"
    >
      <g transform="rotate(-9 40 46)">
        <rect
          x="18"
          y="14"
          width="44"
          height="58"
          rx="6"
          className="fill-paper-deep stroke-line-strong"
          strokeWidth="1.5"
        />
        <path
          d="M27 32h26M27 40h26M27 48h16"
          className="stroke-line-strong"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </g>
      <g transform="rotate(8 70 44)">
        <rect
          x="48"
          y="12"
          width="44"
          height="58"
          rx="6"
          className="fill-surface stroke-line-strong"
          strokeWidth="1.5"
        />
        <rect
          x="56"
          y="22"
          width="28"
          height="20"
          rx="3"
          className="fill-cat-images/20"
        />
        <path
          d="m57 40 8-8 6 6 4-4 8 6"
          className="stroke-cat-images"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M57 50h26M57 57h18"
          className="stroke-line-strong"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </g>
      <circle
        cx="56"
        cy="66"
        r="17"
        className={active ? "fill-ember-hover" : "fill-ember"}
      />
      <path
        d="M56 74V58m0 0-6 6m6-6 6 6"
        stroke="white"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * The universal drop zone: drop, choose or paste one or more files. Detection decides which
 * tools apply. Page-wide drop and paste are handled by the Workbench.
 */
export function UniversalDropzone({
  busy = false,
  title = "Drop your files here",
  hint = "We'll detect the file type and find the right tools for you.",
}: UniversalDropzoneProps) {
  const inputId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  // The page-wide drop handler (GlobalFileDrop, capture phase) normally imports first; the
  // same native event is ignored the second time, so a drop never imports twice. No
  // stopPropagation: that is what used to keep the global overlay up after a drop here.
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    ingestFiles(filesFromTransfer(e.dataTransfer), "drop", e.nativeEvent);
  };

  return (
    <div
      onDragOver={(e) => {
        if (!Array.from(e.dataTransfer.types).includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) inputRef.current?.click();
      }}
      data-testid="dropzone"
      aria-busy={busy || undefined}
      className={[
        "group relative flex flex-col items-center justify-center gap-5 rounded-2xl border-2 border-dashed px-5 py-10 text-center transition-colors duration-150 sm:py-12",
        over
          ? "border-ember bg-ember-soft"
          : "border-line-strong bg-surface hover:border-ember/60",
      ].join(" ")}
    >
      <DropArt active={over} />

      <div className="max-w-lg space-y-2">
        <h2 className="text-2xl font-bold tracking-tight text-ink sm:text-[28px]">
          {busy
            ? "Reading your file…"
            : over
              ? "Release to add your files"
              : title}
        </h2>
        <p id={hintId} className="text-base text-muted">
          {hint}
        </p>
      </div>

      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          aria-describedby={hintId}
          data-testid="select-files"
          className="inline-flex h-14 min-w-56 items-center justify-center rounded-xl bg-ember px-8 text-lg font-semibold text-white shadow-card transition-colors hover:bg-ember-hover disabled:opacity-60"
        >
          Select files
        </button>
        <p className="text-sm text-muted">
          or drop files here
          <span className="hidden sm:inline">
            {" "}
            · paste with{" "}
            <kbd className="rounded border border-line-strong bg-paper px-1.5 py-px font-mono text-xs text-ink-soft">
              Ctrl
            </kbd>{" "}
            <kbd className="rounded border border-line-strong bg-paper px-1.5 py-px font-mono text-xs text-ink-soft">
              V
            </kbd>
          </span>
        </p>
      </div>

      <div className="flex flex-col items-center gap-2 text-sm text-muted">
        <p className="flex flex-wrap items-center justify-center gap-1.5">
          <span>Works today with</span>
          {["JPG", "PNG", "WebP"].map((f) => (
            <span
              key={f}
              className="rounded-md bg-cat-images/10 px-1.5 py-0.5 font-mono text-xs font-semibold text-cat-images dark:bg-cat-images/25 dark:text-ink"
            >
              {f}
            </span>
          ))}
          <span className="whitespace-nowrap">· up to 50 MB</span>
        </p>
        <p>
          <LockIcon
            size={15}
            className="mr-1.5 inline -translate-y-px text-ok"
          />
          Processed on your device. Nothing is uploaded.
        </p>
      </div>

      <label htmlFor={inputId} className="sr-only">
        Select files
      </label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        multiple
        tabIndex={-1}
        className="sr-only"
        data-testid="file-input"
        onChange={(e) => {
          ingestFiles(Array.from(e.currentTarget.files ?? []), "picker");
          e.currentTarget.value = "";
        }}
      />
    </div>
  );
}
