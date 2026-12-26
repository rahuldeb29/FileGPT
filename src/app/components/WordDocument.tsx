"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// Untrusted Word styles belong in their own document. No scripts, external
// resources, navigation links or HTML parts are needed for a local preview.
const blank = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; font-src data: blob:; style-src 'unsafe-inline'; base-uri 'none'"><style>body{margin:0;background:#eeede9}.docx-wrapper{padding:10px!important;background:none!important}section.docx{box-shadow:none!important;margin-bottom:10px!important}a{pointer-events:none}</style><body></body>`;
export function WordDocument({
  bytes,
  fallback,
}: {
  bytes: Uint8Array;
  fallback: ReactNode;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [state, set] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    const host = frame.current!;
    let live = true;
    const observer = new ResizeObserver(fit);
    function fit() {
      const body = host.contentDocument?.body;
      const sheet = body?.querySelector<HTMLElement>("section.docx");
      if (body && sheet && sheet.offsetWidth)
        body.style.zoom = String(
          Math.min(1, host.clientWidth / (sheet.offsetWidth + 22)),
        );
    }
    async function render() {
      const body = host.contentDocument?.body;
      if (!body) return;
      try {
        const { checkZipBounds } = await import("@/engines/archive");
        checkZipBounds(bytes);
        const [{ renderAsync }, { markPageFields, numberPages }] =
          await Promise.all([
            import("docx-preview"),
            import("@/lib/wordPreview"),
          ]);
        if (!live) return;
        await renderAsync(
          markPageFields(bytes).slice().buffer,
          body,
          undefined,
          {
            useBase64URL: true,
            renderAltChunks: false,
            experimental: false,
          },
        );
        if (!live) return;
        if (!body.querySelector("section.docx")) throw Error();
        numberPages(body);
        body.querySelectorAll("a").forEach((a) => a.removeAttribute("href"));
        fit();
        observer.observe(host);
        set("ready");
      } catch {
        if (live) set("failed");
      }
    }
    host.onload = render;
    host.srcdoc = blank;
    return () => {
      live = false;
      observer.disconnect();
      host.onload = null;
    };
  }, [bytes]);
  if (state === "failed")
    return (
      <>
        <p className="text-xs text-muted">Layout preview unavailable.</p>
        {fallback}
      </>
    );
  return (
    <div className="min-w-0">
      <p className="mb-2 text-xs text-muted" role="status">
        {state === "loading"
          ? "Rendering Word document…"
          : "Word preview · pagination and fonts may differ"}
      </p>
      <iframe
        title="Word document preview"
        className="mx-auto h-[48vh] w-full max-w-3xl rounded-lg border border-line"
        ref={frame}
        sandbox="allow-same-origin"
      />
    </div>
  );
}
