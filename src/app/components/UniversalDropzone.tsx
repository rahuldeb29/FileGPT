"use client";

import Image from "next/image";
import { useId, useRef } from "react";
import { ingestFiles } from "@/lib/ingest";

interface UniversalDropzoneProps {
  busy?: boolean;
  title?: string;
  hint?: string;
  onChoose?: () => void;
}

/**
 * The universal drop zone: drop, choose or paste one or more files. Detection decides which
 * tools apply. Page-wide drop and paste are handled by the Workbench.
 */
export function UniversalDropzone({
  busy = false,
  onChoose,
  title = "Drag and drop your files here",
  hint = "We'll detect the file type and find the right tools for you.",
}: UniversalDropzoneProps) {
  const inputId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const choose = onChoose ?? (() => inputRef.current?.click());
  return (
    <div
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("button,input,label") && !busy)
          choose();
      }}
      data-testid="dropzone"
      aria-busy={busy || undefined}
      className={[
        "forge-drop group relative flex cursor-pointer flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-line-strong bg-surface px-4 py-7 text-center transition-colors hover:border-ember sm:py-9",
      ].join(" ")}
    >
      <Image
        className="file-fan"
        draggable={false}
        src="/filegpt-files.webp"
        width={180}
        height={90}
        alt=""
        loading="eager"
      />
      <h2 className="font-semibold tracking-tight">
        {busy ? "Reading files…" : title}
      </h2>
      <p id={hintId} className={onChoose ? "sr-only" : "text-sm text-muted"}>
        {hint}
      </p>
      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={choose}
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
          Choose files
        </button>
      </div>

      <p className="inline-flex items-center gap-1.5 text-muted">
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden
        >
          <rect x="5" y="10" width="14" height="11" rx="2.5" />
          <path d="M8 10V7a4 4 0 0 1 8 0v3" />
        </svg>
        Files stay on your device
      </p>
      {!onChoose && (
        <>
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
        </>
      )}
    </div>
  );
}
