"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { CloseIcon } from "./icons";

/** Native modal dialog: focus trap, Escape and the top layer come from the browser. */
export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
  testid,
}: {
  title: string;
  onClose(): void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  testid?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    opener.current = document.activeElement;
    if (!d.open) d.showModal();
    return () => {
      const o = opener.current as HTMLElement | null;
      if (o?.isConnected) o.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      data-testid={testid}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={`m-auto flex max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-2xl border border-line bg-surface p-0 text-ink shadow-lift backdrop:bg-ink/40 open:animate-fade ${wide ? "max-w-5xl" : "max-w-md"}`}
    >
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <h2 className="min-w-0 truncate text-base font-semibold">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-paper hover:text-ink"
        >
          <CloseIcon />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        {children}
      </div>
      {footer && (
        <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3 sm:px-5">
          {footer}
        </div>
      )}
    </dialog>
  );
}

export const btnPrimary =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-ember px-4 text-sm font-semibold text-on-ember hover:bg-ember-hover disabled:cursor-not-allowed disabled:opacity-50";
export const btnSecondary =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-line-strong px-4 text-sm font-medium text-ink-soft hover:border-ink/40 hover:text-ink disabled:opacity-50";
