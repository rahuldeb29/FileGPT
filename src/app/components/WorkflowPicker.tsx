import { useMemo, useRef, useSyncExternalStore } from "react";
import { CrossIcon } from "./icons";
import { ToolIcon } from "./ToolIcon";

const storageKey = "forge.commands";

function subscribe(update: () => void) {
  // The storage event is sent to other tabs only.
  window.addEventListener("storage", update);
  window.addEventListener("forge-commands", update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener("forge-commands", update);
  };
}

function snapshot() {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

export function useSavedWorkflows(): string[] {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  return useMemo(() => {
    try {
      const entries: unknown = JSON.parse(raw ?? "[]");
      return Array.isArray(entries)
        ? entries.filter(
            (entry) => typeof entry === "string" && entry.length <= 500,
          )
        : [];
    } catch {
      return [];
    }
  }, [raw]);
}

export function storeWorkflows(commands: string[]) {
  localStorage.setItem(storageKey, JSON.stringify(commands));
  window.dispatchEvent(new Event("forge-commands"));
}

const templates = [
  [
    "Merge and compress",
    "Merge these PDFs and compress the result below 500 KB.",
    "pdf",
    "merge",
  ],
  [
    "Prepare web images",
    "Convert all images to WebP and resize them to 1080 pixels.",
    "images",
    "image",
  ],
  [
    "Remove photo metadata",
    "Remove metadata and create a ZIP.",
    "archives",
    "zip",
  ],
] as const;

export function WorkflowPicker({
  hasDraft,
  insert,
}: {
  hasDraft: boolean;
  insert: (text: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const saved = useSavedWorkflows();
  function choose(text: string) {
    dialog.current?.close();
    insert(text);
  }
  return (
    <dialog
      ref={dialog}
      data-workflows
      aria-label="Workflows"
      className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-4 text-ink shadow-lift"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">Workflows</h2>
        <button
          type="button"
          className="forge-icon"
          aria-label="Close workflows"
          onClick={() => dialog.current?.close()}
        >
          <CrossIcon size={18} />
        </button>
      </div>
      <p className="mb-3 text-sm text-muted">
        {hasDraft
          ? "Choosing a workflow replaces your current prompt."
          : "Choose a starting point and edit the prompt before you run it."}
      </p>
      {templates.map(([title, text, category, glyph]) => (
        <button
          key={title}
          type="button"
          className="flex w-full items-center gap-3 rounded-xl p-3 text-left text-sm hover:bg-paper"
          onClick={() => choose(text)}
        >
          <ToolIcon tool={{ category, glyph }} />
          <span>
            <strong className="block font-semibold">{title}</strong>
            <span className="text-muted">{text}</span>
          </span>
        </button>
      ))}
      {saved.length > 0 && (
        <div className="mt-2 border-t border-line pt-3 text-sm">
          <h3 className="mb-1 font-semibold">Saved on this device</h3>
          {saved.map((text) => (
            <button
              type="button"
              key={text}
              className="block w-full rounded-lg p-3 text-left wrap-anywhere hover:bg-paper"
              onClick={() => choose(text)}
            >
              {text}
            </button>
          ))}
        </div>
      )}
    </dialog>
  );
}
