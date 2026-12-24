"use client";

import { useId, useRef } from "react";
import { ingestFiles } from "@/lib/ingest";

interface UniversalDropzoneProps {
  busy?: boolean;
  title?: string;
  hint?: string;
  onChoose?: () => void;
}

/** Sheets in the file-type papers. They open further while files are dragged over the page. */
const SHEETS = ["excel", "images", "pdf", "word", "powerpoint"] as const;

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
      className="forge-drop"
    >
      <span className="file-fan" aria-hidden>
        {SHEETS.map((category, i) => (
          <span
            key={category}
            style={
              {
                "--i": i - 2,
                "--type": `var(--color-cat-${category})`,
              } as React.CSSProperties
            }
          />
        ))}
      </span>
      <h2>{busy ? "Reading files…" : title}</h2>
      <p id={hintId} className={onChoose ? "sr-only" : "drop-hint"}>
        {hint}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={choose}
        aria-describedby={hintId}
        data-testid="select-files"
        className="btn-primary"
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

      <p className="drop-private">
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
