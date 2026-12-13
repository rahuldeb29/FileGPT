"use client";

import { useId, useRef } from "react";
import { ingestFiles } from "@/lib/ingest";
import { LockIcon } from "./icons";

interface UniversalDropzoneProps {
  busy?: boolean;
  title?: string;
  hint?: string;
}

/** Original illustration: two fanned documents with an upload arrow. */
function DropArt() {
  return (
    <svg
      width="80"
      height="62"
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
      <circle cx="56" cy="66" r="17" className="fill-ember" />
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
  return (
    <div
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("button,input,label") && !busy)
          inputRef.current?.click();
      }}
      data-testid="dropzone"
      aria-busy={busy || undefined}
      className={[
        "group relative flex cursor-pointer flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-line-strong bg-surface px-4 py-7 text-center transition-colors hover:border-ember sm:py-9",
      ].join(" ")}
    >
      <DropArt />

      <div className="max-w-lg space-y-2">
        <h2 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
          {busy ? "Reading files..." : title}
        </h2>
        <p id={hintId} className="text-sm text-muted">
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
          className="inline-flex h-12 min-w-44 items-center justify-center rounded-lg bg-ember px-7 text-base font-semibold text-white transition-colors hover:bg-ember-hover disabled:opacity-60"
        >
          Select files
        </button>
      </div>
      <div className="text-xs text-muted">
        <p>
          <LockIcon
            size={15}
            className="mr-1.5 inline -translate-y-px text-ok"
          />
          Processed on this device. Paste files with Ctrl or Cmd + V.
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
