"use client";
import { useRef, useEffect } from "react";
import { formatBytes } from "@/core/limits";
import { CrossIcon } from "./icons";
import type { Entry, Selection } from "./HomeWorkspace";

function Thumb({ item }: { item: Entry }) {
  const slot = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = slot.current;
    if (!node || !item.bytes) return;
    let live = true;
    if (item.pixel) {
      const img = new Image();
      img.alt = "";
      img.src = URL.createObjectURL(item.file);
      node.replaceChildren(img);
      return () => URL.revokeObjectURL(img.src);
    }
    if (item.pages)
      void import("@/lib/pdfRender")
        .then(async ({ openPdf, renderPage }) => {
          if (!live) return;
          const pdf = await openPdf(item.bytes!);
          try {
            if (live) {
              const page = await pdf.doc.getPage(1);
              const canvas = await renderPage(
                pdf.doc,
                0,
                90 / page.getViewport({ scale: 1 }).width,
              );
              if (live) node.replaceChildren(canvas);
            }
          } finally {
            pdf.close();
          }
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [item]);
  return (
    <span
      data-source={item.id}
      className="grid shrink-0 place-items-center"
      ref={slot}
    />
  );
}
export function Attachments({
  selection: { items, ids },
  change,
  remove,
}: {
  selection: Selection;
  change: (selection: Selection) => void;
  remove: (id: string) => void;
}) {
  function reorder(id: string, to: number) {
    const list = [...items],
      from = list.findIndex((x) => x.id === id);
    if (from < 0 || from === to || to < 0 || to >= items.length) return;
    list.splice(to, 0, ...list.splice(from, 1));
    change({ items: list, ids });
  }
  return (
    <div data-testid="file-queue">
      <ul data-testid="doc-files" className="forge-files">
        {items.map((i, index) => (
          <li
            key={i.id}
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
            {items.length > 1 && (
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
            <Thumb item={i} />
            <button
              className="min-w-0 flex-1 py-2 text-left text-sm"
              onClick={() => change({ items, ids: [i.id] })}
            >
              <span className="block truncate font-medium" title={i.file.name}>
                {i.file.name}
              </span>
              <span
                className={i.error ? "text-xs text-bad" : "text-xs text-muted"}
                data-testid="doc-file-kind"
              >
                {i.error ?? i.label ?? "Checking…"} · {formatBytes(i.file.size)}
                {i.pages ? " · " + i.pages + " pages" : ""}
              </span>
            </button>
            {items.length > 1 && (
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
      {items.length > 1 && ids.length !== items.length && (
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
