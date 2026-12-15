"use client";

import { useId, useRef } from "react";
import { ingestFiles } from "@/lib/ingest";

interface UniversalDropzoneProps {
  busy?: boolean;
  title?: string;
  hint?: string;
}

/**
 * The universal drop zone: drop, choose or paste one or more files. Detection decides which
 * tools apply. Page-wide drop and paste are handled by the Workbench.
 */
export function UniversalDropzone({
  busy = false,
  title = "Drag and drop your files here",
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
        "forge-drop group relative flex cursor-pointer flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-line-strong bg-surface px-4 py-7 text-center transition-colors hover:border-ember sm:py-9",
      ].join(" ")}
    >
      <svg
        className="forge-wave"
        viewBox="0 0 1200 230"
        preserveAspectRatio="none"
        aria-hidden
      >
        <path d="M0 128 Q75 54 211 131 T527 206 T911 189 T1200 82 V230 H0Z" />
        <path d="M825 230Q985 207 1062 134T1200 82V230Z" />
      </svg>
      <span className="forge-cloud">
        <svg
          width="42"
          height="42"
          viewBox="0 0 32 32"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M10 24H7a6 6 0 0 1 0-12 9 9 0 0 1 18 0 6 6 0 0 1 0 12h-3M16 28V14m-5 5 5-5 5 5" />
        </svg>
      </span>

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
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M2 5h7l2 3h11v12H2z" />
          </svg>{" "}
          Choose Files
        </button>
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
