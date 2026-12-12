"use client";
/* eslint-disable @next/next/no-img-element */
import { useState, useEffect } from "react";
import { CompareSlider } from "./CompareSlider";
import { openPdf, renderPage, type OpenPdf } from "@/lib/pdfRender";
import { formatBytes } from "@/core/limits";
async function render(reader: OpenPdf, n: number, width: number) {
  const page = await reader.doc.getPage(n + 1),
    v = page.getViewport({ scale: 1 });
  const canvas = await renderPage(
    reader.doc,
    n,
    Math.min(width / v.width, Math.sqrt(5500000 / (v.width * v.height))),
  );
  const blob = await new Promise<Blob>((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(Error()))),
  );
  canvas.width = 1;
  return blob;
}
function Tile({ doc, n }: { doc: OpenPdf; n: number }) {
  const [el, attach] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!el) return;
    let url = "",
      live = true;
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) {
        io.disconnect();
        void render(doc, n, 110)
          .then((b) => {
            if (live) el.src = url = URL.createObjectURL(b);
          })
          .catch(() => {});
      }
    });
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
      URL.revokeObjectURL(url);
    };
  }, [el, doc, n]);
  return (
    <img
      ref={attach}
      alt={"Page " + (n + 1)}
      className="h-16 w-12 object-contain"
    />
  );
}
export function PdfPair({
  before,
  after,
  initial = 0,
}: {
  before: Uint8Array;
  after: Uint8Array;
  initial?: number;
}) {
  const [docs, set] = useState<OpenPdf[]>(),
    [n, select] = useState(initial),
    [error, fail] = useState(false);
  const [images, show] = useState<{
    a: string;
    b: string;
    page: number;
    text: string;
    equal: boolean;
  }>();
  useEffect(() => {
    let live = true;
    const all: OpenPdf[] = [];
    void (async () => {
      for (const bytes of [before, after]) {
        const reader = await openPdf(bytes);
        if (!live) {
          reader.close();
          return;
        }
        all.push(reader);
      }
      set(all);
    })().catch(() => {
      if (live) fail(true);
    });
    return () => {
      live = false;
      all.forEach((d) => d.close());
    };
  }, [before, after]);
  useEffect(() => {
    if (!docs) return;
    let live = true;
    const urls: string[] = [];
    void Promise.all(
      docs.map(async (reader) => {
        const p = await reader.doc.getPage(n + 1),
          v = p.getViewport({ scale: 1 });
        const text = (await p.getTextContent()).items
          .map((t) => ("str" in t ? t.str : ""))
          .join("")
          .trim();
        const blob = await render(reader, n, 1200);
        if (!live) return;
        const url = URL.createObjectURL(blob);
        urls.push(url);
        return { url, text, size: v.width + "x" + v.height };
      }),
    )
      .then(([a, b]) => {
        if (a && b && live)
          show({
            a: a.url,
            b: b.url,
            page: n,
            equal: a.size === b.size,
            text: a.text
              ? a.text === b.text
                ? "Extracted page text matches"
                : "Page text changed"
              : "No original text detected",
          });
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [docs, n]);
  if (error)
    return <p>Comparison unavailable. You can still download the result.</p>;
  return (
    <div data-testid="pdf-comparison" className="min-w-0">
      {docs && (
        <>
          <div className="flex gap-2 overflow-auto py-2">
            {Array.from(
              { length: Math.min(...docs.map((d) => d.doc.numPages)) },
              (_, i) => (
                <button
                  type="button"
                  className={
                    "shrink-0 rounded border p-1 text-xs " +
                    (i === n ? "border-ember" : "border-line")
                  }
                  key={i}
                  onClick={() => select(i)}
                >
                  <Tile doc={docs[0]} n={i} />
                  {i + 1}
                </button>
              ),
            )}
          </div>
          <p className="text-xs">
            {formatBytes(before.length)} → {formatBytes(after.length)} ·{" "}
            {docs[0].doc.numPages} → {docs[1].doc.numPages} pages
          </p>
        </>
      )}
      {images?.page === n ? (
        <CompareSlider
          before={images.a}
          after={images.b}
          beforeLabel="Source page"
          afterLabel="Result page"
          allowOverlay={images.equal}
          info={images.text}
        />
      ) : (
        <p>Rendering both pages…</p>
      )}
    </div>
  );
}
