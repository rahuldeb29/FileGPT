"use client";
import { useRef, useEffect, useState } from "react";
import { Modal } from "./organizer/Modal";
import dynamic from "next/dynamic";
const OfficeThumb = dynamic(() =>
  import("./DocumentPreview").then((m) => m.OfficeThumb),
);
const PdfPreview = dynamic(() =>
  import("./PdfCanvas").then((m) => m.PdfFileCanvas),
);
const Slide = dynamic(() => import("./DocumentPreview").then((m) => m.Pages));
const Preview = dynamic(() =>
  import("./DocumentPreview").then((m) => m.DocumentPreview),
);
import { countLabel, formatBytes } from "@/core/limits";
import { CrossIcon } from "./icons";
import type { Entry, Selection } from "./HomeWorkspace";

function Thumb({ item }: { item: Entry }) {
  const slot = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = slot.current;
    if (!node) return;
    // Limit concurrent PDF and Office rendering to the visible strip plus a buffer.
    const observer = new IntersectionObserver(
      ([entry]) => {
        setVisible(entry.isIntersecting);
      },
      { root: node.closest("ul"), rootMargin: "0px 520px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <span ref={slot} className="thumb-slot" aria-hidden>
      {visible && item.bytes ? (
        <FileThumbnail item={item} />
      ) : (
        <span className="format-icon">
          {item.kind?.toUpperCase() ?? (item.error ? "!" : "…")}
        </span>
      )}
    </span>
  );
}

// Request only the pixels needed by the attachment strip. Keep the original
// File untouched for full previews, jobs and undo.
async function thumbnail(
  file: File,
  width: number,
  height: number,
  signal: AbortSignal,
) {
  const side = Math.min(160, Math.ceil(56 * devicePixelRatio));
  if (Math.max(width, height) <= side) return file;
  const bitmap = await createImageBitmap(file, {
    ...(width >= height ? { resizeWidth: side } : { resizeHeight: side }),
    resizeQuality: "high",
  });
  try {
    signal.throwIfAborted();
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    try {
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
      return await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((blob) =>
          blob ? resolve(blob) : reject(Error("Thumbnail unavailable")),
        ),
      );
    } finally {
      canvas.width = canvas.height = 0;
    }
  } finally {
    bitmap.close();
  }
}

function FileThumbnail({ item }: { item: Entry }) {
  const [failed, setFailed] = useState(false);
  const slot = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = slot.current;
    if (!node || !item.bytes) return;
    const controller = new AbortController();
    let live = true;
    if (item.pixel) {
      const img = new Image();
      img.alt = "";
      img.decoding = "async";
      img.onerror = () => {
        if (live) setFailed(true);
      };
      void thumbnail(
        item.file,
        item.pixel.width,
        item.pixel.height,
        controller.signal,
      ).then(
        (blob) => {
          if (!live) return;
          img.src = URL.createObjectURL(blob);
          node.replaceChildren(img);
        },
        () => {
          if (live) setFailed(true);
        },
      );
      return () => {
        live = false;
        controller.abort();
        if (img.src) URL.revokeObjectURL(img.src);
      };
    }
    if (item.pages)
      void import("@/lib/pdfRender")
        .then(async ({ sharePdf, renderPage }) => {
          if (!live) return;
          const pdf = await sharePdf(item.bytes!);
          try {
            if (live) {
              const page = await pdf.doc.getPage(1);
              const dims = page.getViewport({ scale: 1 });
              const canvas = await renderPage(
                pdf.doc,
                0,
                144 / Math.max(dims.width, dims.height),
                undefined,
                controller.signal,
              );
              if (live) node.replaceChildren(canvas);
            }
          } finally {
            pdf.close();
          }
        })
        .catch(() => {
          if (live) setFailed(true);
        });
    return () => {
      live = false;
      controller.abort();
    };
  }, [item]);
  if (failed)
    return (
      <span className="format-icon" title="Thumbnail unavailable">
        {item.kind?.toUpperCase()}
      </span>
    );
  if (item.kind === "pptx" && item.bytes)
    return (
      <span className="slide-thumb shrink-0">
        <Slide kind="pptx" file={item.file} bytes={item.bytes} thumbnail />
      </span>
    );
  return (
    <span
      data-source={item.artifact ?? item.id}
      className="grid shrink-0 place-items-center"
      ref={slot}
    >
      {item.bytes && (item.kind === "docx" || item.kind === "xlsx") ? (
        <OfficeThumb kind={item.kind} file={item.file} bytes={item.bytes} />
      ) : (
        item.kind && (
          <span className="format-icon">{item.kind.toUpperCase()}</span>
        )
      )}
    </span>
  );
}
export function Attachments({
  selection: { items, ids },
  change,
  remove,
  startOver,
}: {
  selection: Selection;
  change: (selection: Selection) => void;
  startOver: () => void;
  remove: (id: string) => void;
}) {
  const [advanced, manage] = useState(ids.length !== items.length);
  const [preview, inspect] = useState<Entry>();
  const counts = new Map<string, number>();
  for (const { file } of items)
    counts.set(file.name, (counts.get(file.name) ?? 0) + 1);
  function reorder(id: string, to: number) {
    const list = [...items],
      from = list.findIndex((x) => x.id === id);
    if (from < 0 || from === to || to < 0 || to >= items.length) return;
    list.splice(to, 0, ...list.splice(from, 1));
    change({ items: list, ids });
  }
  return (
    <div data-testid="file-queue" data-advanced={advanced}>
      <ul data-testid="doc-files" className="forge-files">
        {items.map((i, index) => (
          <li
            key={i.id}
            data-kind={i.kind}
            data-included={ids.includes(i.id)}
            draggable
            onDragStart={(e) =>
              e.dataTransfer.setData("application/x-forge-id", i.id)
            }
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("application/x-forge-id"))
                e.preventDefault();
            }}
            onDrop={(e) =>
              reorder(e.dataTransfer.getData("application/x-forge-id"), index)
            }
            className={
              "flex items-center gap-1.5 border px-2 " +
              (ids.includes(i.id) ? "border-line-strong" : "border-line")
            }
          >
            {advanced && items.length > 1 && (
              <input
                type="checkbox"
                className="size-3.5 shrink-0"
                aria-label={"Include " + i.file.name}
                checked={ids.includes(i.id)}
                onChange={() =>
                  change({
                    items,
                    ids: ids.includes(i.id)
                      ? ids.filter((id) => id !== i.id)
                      : [...ids, i.id],
                  })
                }
              />
            )}

            <button
              className="shrink-0 py-2"
              title={"Preview " + i.file.name}
              aria-label={"Preview " + i.file.name}
              disabled={!i.bytes}
              onClick={() => inspect(i)}
            >
              <Thumb
                key={
                  i.file.name + ":" + i.file.size + ":" + i.file.lastModified
                }
                item={i}
              />
            </button>
            <button
              className="min-w-0 flex-1 py-2 text-left text-sm"
              disabled={!i.bytes}
              title={
                (items.length === 1 ? "Preview " : "Select only ") + i.file.name
              }
              onClick={() => {
                if (items.length === 1) inspect(i);
                else {
                  manage(true);
                  change({ items, ids: [i.id] });
                }
              }}
            >
              <span className="block min-w-0">
                <span
                  className="block truncate font-medium"
                  title={i.file.name}
                >
                  {i.file.name}
                  {counts.get(i.file.name)! > 1 && (
                    <span className="text-muted"> · {index + 1}</span>
                  )}
                </span>
                <span
                  className={
                    i.error
                      ? "block truncate text-xs text-bad"
                      : "block truncate text-xs text-muted"
                  }
                  data-testid="doc-file-kind"
                >
                  {[i.error ?? i.label ?? "Checking…", countLabel(i)]
                    .filter(Boolean)
                    .join(" · ")}{" "}
                  · {formatBytes(i.file.size)}
                </span>
              </span>
            </button>
            {advanced && items.length > 1 && (
              <div className="reorder flex flex-col">
                <button
                  aria-label={"Move earlier " + i.file.name}
                  disabled={!index}
                  className="w-6 disabled:opacity-20"
                  onClick={() => reorder(i.id, index - 1)}
                >
                  ‹
                </button>
                <button
                  aria-label={"Move later " + i.file.name}
                  disabled={index === items.length - 1}
                  className="w-6 disabled:opacity-20"
                  onClick={() => reorder(i.id, index + 1)}
                >
                  ›
                </button>
              </div>
            )}
            <button
              className="grid size-8 place-items-center text-muted hover:text-bad"
              aria-label={"Remove " + i.file.name}
              onClick={() => remove(i.id)}
            >
              <CrossIcon size={16} />
            </button>
          </li>
        ))}
      </ul>
      <div className="file-controls">
        <button
          title="File selection"
          aria-label="File selection"
          className="attachment-options"
          aria-expanded={advanced}
          onClick={() => manage(!advanced)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="5" cy="12" r="1.6" />
            <circle cx="12" cy="12" r="1.6" />
            <circle cx="19" cy="12" r="1.6" />
          </svg>
        </button>
      </div>
      {advanced && (
        <div className="flex gap-3 text-xs items-center">
          <span>
            {ids.length} of {items.length} selected
          </span>
          <button className="ml-auto py-2" onClick={startOver}>
            Start over
          </button>
        </div>
      )}
      {preview && (
        <Modal
          title={preview.file.name}
          wide
          onClose={() => inspect(undefined)}
        >
          {preview.pages && preview.bytes ? (
            <PdfPreview
              id={preview.id}
              bytes={preview.bytes}
              count={preview.pages}
            />
          ) : (
            <Preview items={[preview]} />
          )}
        </Modal>
      )}
      {advanced && items.length > 1 && ids.length !== items.length && (
        <button
          className="min-h-10 text-sm text-ember-text"
          onClick={() =>
            change({
              items,
              ids: items.filter((i) => !i.error).map((i) => i.id),
            })
          }
        >
          Select all
        </button>
      )}
    </div>
  );
}
