"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  DragTracker,
  filesFromTransfer,
  hasIngestHandler,
  ingestFiles,
} from "@/lib/ingest";
import { UploadIcon } from "./icons";

/** No `dragover` for this long means the drag ended somewhere we weren't told about. */
const WATCHDOG_MS = 900;

/**
 * Page-wide file drop and paste, mounted once in the root layout.
 *
 * Listeners run in the capture phase on `window`, so a component that stops propagation
 * (a drop zone, a sortable list) can't keep the overlay up or swallow the import. Only drags
 * from outside the page show the overlay: drags that start here (slides, pages, file rows,
 * images) fire `dragstart` first and are ignored. The overlay is dismissed on drop, on
 * leaving the window, on `dragend`, and by a watchdog when `dragover` stops arriving.
 */
export function GlobalFileDrop() {
  const [visible, setVisible] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const nav = useRef({ router, pathname });
  useEffect(() => {
    nav.current = { router, pathname };
  }, [router, pathname]);

  useEffect(() => {
    const tracker = new DragTracker();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let shown = false;

    const hide = () => {
      clearTimeout(timer);
      if (shown) {
        shown = false;
        setVisible(false);
      }
    };
    const show = () => {
      clearTimeout(timer);
      timer = setTimeout(hide, WATCHDOG_MS);
      if (!shown) {
        shown = true;
        setVisible(true);
      }
    };
    const external = (e: DragEvent) =>
      tracker.isExternalFileDrag(e.dataTransfer?.types);

    const onStart = () => {
      tracker.start();
      hide();
    };
    const onEnd = () => {
      tracker.end();
      hide();
    };
    const onEnterOrOver = (e: DragEvent) => {
      if (!external(e)) return;
      // Without this the browser would open the file in place of the page.
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      show();
    };
    const onLeave = (e: DragEvent) => {
      if (!external(e)) return;
      const outside =
        e.relatedTarget === null &&
        (e.clientX <= 0 ||
          e.clientY <= 0 ||
          e.clientX >= window.innerWidth ||
          e.clientY >= window.innerHeight);
      if (outside) hide();
    };
    const onDrop = (e: DragEvent) => {
      const types = Array.from(e.dataTransfer?.types ?? []);
      hide();
      if (!types.includes("Files")) {
        tracker.end();
        return;
      }
      // Never let the browser navigate to a dropped file, internal or not.
      e.preventDefault();
      const isExternal = external(e);
      tracker.end();
      if (!isExternal) return;
      try {
        const files = filesFromTransfer(e.dataTransfer);
        const hadTarget = hasIngestHandler();
        if (
          ingestFiles(files, "drop", e) &&
          !hadTarget &&
          nav.current.pathname !== "/"
        )
          nav.current.router.push("/#workbench");
      } catch (err) {
        console.error("FileGPT: could not read the dropped files", err);
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select, [contenteditable]"))
        return;
      const files = Array.from(e.clipboardData?.files ?? []);
      if (!files.length) return;
      e.preventDefault();
      const hadTarget = hasIngestHandler();
      if (
        ingestFiles(files, "paste", e) &&
        !hadTarget &&
        nav.current.pathname !== "/"
      )
        nav.current.router.push("/#workbench");
      document
        .getElementById("workbench")
        ?.scrollIntoView({ block: "nearest" });
    };

    const opts = { capture: true } as const;
    window.addEventListener("dragstart", onStart, opts);
    window.addEventListener("dragend", onEnd, opts);
    window.addEventListener("dragenter", onEnterOrOver, opts);
    window.addEventListener("dragover", onEnterOrOver, opts);
    window.addEventListener("dragleave", onLeave, opts);
    window.addEventListener("drop", onDrop, opts);
    window.addEventListener("paste", onPaste);
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onEnd();
    };
    window.addEventListener("keydown", escape, opts);
    window.addEventListener("blur", onEnd);
    // Lets tests (and anything else) know page-wide drop is live after hydration.
    document.documentElement.dataset.dropReady = "true";
    return () => {
      delete document.documentElement.dataset.dropReady;
      clearTimeout(timer);
      window.removeEventListener("dragstart", onStart, opts);
      window.removeEventListener("dragend", onEnd, opts);
      window.removeEventListener("dragenter", onEnterOrOver, opts);
      window.removeEventListener("dragover", onEnterOrOver, opts);
      window.removeEventListener("dragleave", onLeave, opts);
      window.removeEventListener("drop", onDrop, opts);
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("keydown", escape, opts);
      window.removeEventListener("blur", onEnd);
    };
  }, []);

  if (!visible) return null;
  return (
    <div
      aria-hidden
      data-testid="global-drop-overlay"
      className="pointer-events-none fixed inset-3 z-[60] flex items-center justify-center rounded-3xl border-2 border-dashed border-ember bg-surface/90 backdrop-blur-sm"
    >
      <div className="flex flex-col items-center gap-4 px-6 text-center">
        <span className="flex size-16 items-center justify-center rounded-2xl bg-ember text-white">
          <UploadIcon size={28} />
        </span>
        <p className="text-3xl font-bold tracking-tight text-ink">
          Drop to open in FileGPT
        </p>
        <p className="text-sm text-muted">Your files stay on this device.</p>
      </div>
    </div>
  );
}
