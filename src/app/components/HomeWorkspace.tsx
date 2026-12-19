"use client";
import { download } from "@/lib/download";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { isImageFormat, type DetectedFile } from "@/core/contracts/file";
import type { OperationId } from "@/core/contracts/operation";
import { detectBlob } from "@/core/detect/detect";
import { opsForFiles, docOp } from "@/core/docs/ops";
import { formatBytes, LIMITS } from "@/core/limits";
import type { ParamValues } from "@/core/registry/defaults";
import { registry } from "@/core/registry/registry";
import type { WorkflowEvent } from "@/lib/assistant";
import { detectDoc } from "@/lib/detectDoc";
import { ingestFiles, setIngestHandler } from "@/lib/ingest";
import { toolForDocOp, toolForOperation } from "../catalog";
import type { DocItem } from "./DocWorkbench";
import type { InlineWorkspace } from "./Workbench";
import { FilePreview } from "./FilePreview";
import { CommandBar } from "./CommandBar";
import { ToolIcon } from "./ToolIcon";
import { ProcessingStatus } from "./ProcessingStatus";
import { Attachments } from "./Attachments";

const loading = () => (
  <p role="status" className="p-4 text-sm text-muted">
    Opening workspace…
  </p>
);
const LiveWorkspace = dynamic(
  () => import("./LiveWorkspace").then((m) => m.LiveWorkspace),
  { loading },
);
const SinglePdf = dynamic(
  () => import("./PdfCanvas").then((m) => m.PdfFileCanvas),
  { loading },
);
const ImageTool = dynamic(
  () => import("./Workbench").then((m) => m.Workbench),
  { loading },
);
const DocumentTool = dynamic(
  () => import("./DocWorkbench").then((m) => m.DocWorkbench),
  { loading },
);
const Preview = dynamic(
  () => import("./DocumentPreview").then((m) => m.DocumentPreview),
  { loading },
);

export type Entry = DocItem & {
  pages?: number;
  pixel?: DetectedFile;
  locked?: boolean;
};
export type Selection = { items: readonly Entry[]; ids: string[] };
type Version = { selection: Selection; label: string };
let sequence = 0;
const entries = (files: File[]): Entry[] =>
  files.map((file) => ({ file, id: "home-" + ++sequence }));
const empty: Selection = { items: [], ids: [] };
const priority = [
  "pdf-merge",
  "pptx-merge",
  "compress-target",
  "convert-webp",
  "convert-jpeg",
  "resize",
  "image-crop",
  "image-background",
  "images-to-pdf",
  "image-remove-metadata",
  "pdf-compress",
  "pdf-edit",
  "pdf-to-word",
  "pdf-organize",
  "pdf-split",
  "pdf-extract-pages",
  "pdf-protect",
  "pdf-ocr",
  "pptx-compress",
  "pptx-to-pdf",
  "pptx-extract-images",
];
const rank = (id: string) =>
  priority.includes(id) ? priority.indexOf(id) : id === "zip-create" ? 100 : 90;
const action =
  "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium hover:border-line-strong disabled:opacity-40";
export async function inspect(item: Entry): Promise<Entry> {
  try {
    const d = await detectDoc(item.file);
    if (!d.ok) return { ...item, error: d.message };
    const base = { ...item, kind: d.kind, label: d.label, bytes: d.bytes };
    if (isImageFormat(d.kind)) {
      const pixel = await detectBlob(item.file, item.file.name);
      return pixel.ok
        ? { ...base, pixel: pixel.file }
        : {
            ...item,
            error:
              pixel.error.code === "CORRUPT_FILE"
                ? "Damaged file"
                : pixel.error.message,
          };
    }
    if (d.kind === "pdf") {
      // Check the trailer, including cross-reference streams, rather than the extension.
      const { PDFDocument } = await import("pdf-lib");
      const pdf = await PDFDocument.load(d.bytes, {
        ignoreEncryption: true,
        updateMetadata: false,
      });
      if (!pdf.isEncrypted && !pdf.getPageCount()) throw Error();
      return {
        ...base,
        pages: pdf.isEncrypted ? undefined : pdf.getPageCount(),
        locked: pdf.isEncrypted,
      };
    }
    return base;
  } catch {
    return {
      ...item,
      error: "Couldn’t read this file. Check the original and try again.",
    };
  }
}
function Picture({ item }: { item: Entry }) {
  const [url, set] = useState("");
  useEffect(() => {
    const u = URL.createObjectURL(item.file);
    const frame = requestAnimationFrame(() => set(u));
    return () => {
      cancelAnimationFrame(frame);
      URL.revokeObjectURL(u);
    };
  }, [item.file]);
  return url && item.pixel ? (
    <FilePreview previewUrl={url} detected={item.pixel} />
  ) : (
    loading()
  );
}
export function HomeWorkspace({
  initialFiles,
  initialCommand,
  saveCommand,
  reset,
}: {
  initialFiles?: File[];
  initialCommand?: string;
  saveCommand?: (text: string) => void;
  reset?: () => void;
} = {}) {
  const [selection, select] = useState<Selection>(() => {
    const items = entries(initialFiles ?? []);
    return { items, ids: items.map((i) => i.id) };
  });
  const [past, history] = useState<Version[]>([]);
  const [future, redo] = useState<Version[]>([]);
  const [tool, open] = useState("");
  const [drafts, retain] = useState<
    { key: string; id: string; items: Entry[] }[]
  >([]);
  const [pending, remember] = useState<File[]>([]);
  const [command, prompt] = useState("");
  const [running, working] = useState(false);
  const [recent, record] = useState<string[]>([]);
  const [message, report] = useState("");
  const [results, store] = useState<File[][]>([]);
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const request = useRef<AbortController | null>(null);
  const [activity, setActivity] = useState("");
  function observe(id: number) {
    let count = 0;
    setActivity("");
    return (e: WorkflowEvent) => {
      if (id !== generation.current) return;
      if (e.type === "started") count = e.stages.length;
      if (e.type === "step" || e.type === "progress") {
        const label =
          e.type === "progress"
            ? e.message
            : e.op.replace(/([A-Z])/g, " $1").toLowerCase();
        setActivity("Step " + (e.index + 1) + " of " + count + " · " + label);
      }
    };
  }
  const cancel = useCallback(() => {
    setActivity("");
    generation.current++;
    request.current?.abort();
    request.current = null;
    working(false);
  }, []);
  useEffect(() => () => request.current?.abort(), []);
  const cache = useRef(new Map<string, Map<string, ParamValues>>());
  const [settings, configure] = useState(() => new Map<string, ParamValues>());
  const { items, ids } = selection;
  const selected = items.filter((i) => ids.includes(i.id));
  const ready = selected.filter((i) => i.kind && i.bytes);
  const first = ready[0];
  const checking = selected.some((i) => !i.kind && !i.error);
  const key = selected.map((i) => i.id).join(",");
  const locked = ready.some((i) => i.locked);
  const allPixels = ready.length > 0 && ready.every((i) => i.pixel);
  const docs = opsForFiles(ready.map((i) => i.kind!)).filter(
    (o) =>
      (o.id === "zip-create" ||
        (locked ? o.id === "pdf-unlock" : o.id !== "pdf-unlock")) &&
      (o.runtime !== "media" ||
        ready.every((i) => i.file.size <= 100 * 1024 * 1024)),
  );
  const pixel =
    first?.pixel && ready.length === 1
      ? registry.forFormat(first.pixel.format)
      : [];
  const choices = [
    ...pixel.map((o) => ({ id: o.id, tool: toolForOperation(o.id) })),
    ...docs.map((o) => ({ id: o.id, tool: toolForDocOp(o.id) })),
  ].sort((a, b) => rank(a.id) - rank(b.id));
  const capture = useCallback((files: File[]) => {
    remember(files);
    store((h) => [files, ...h].slice(0, 8));
  }, []);
  const focus = () =>
    requestAnimationFrame(() => {
      const workbench = document.getElementById("workbench");
      if (workbench?.closest(".home-studio"))
        window.scrollTo({ top: 0, behavior: "instant" });
      else workbench?.scrollIntoView({ block: "start", behavior: "instant" });
    });
  const back = useCallback(() => {
    open("");
    prompt("");
    report("");
    focus();
  }, []);
  const add = useCallback(
    (files: File[]) => {
      cancel();
      remember([]);
      const next = entries(files);
      select((s) => ({
        items: [...s.items, ...next],
        ids: [...s.ids, ...next.map((i) => i.id)],
      }));
      redo([]);
      back();
    },
    [back, cancel],
  );
  useEffect(() => setIngestHandler(add), [add]);
  useEffect(() => {
    const todo = items.filter((i) => !i.error && !i.kind);
    if (!todo.length) return;
    let live = true;
    void (async () => {
      const completed: Entry[] = [];
      let total = items.reduce((sum, i) => sum + (i.bytes?.length ?? 0), 0);
      for (const item of todo) {
        if (!live) return;
        const entry =
          total + item.file.size > LIMITS.maxDocTotalBytes
            ? {
                ...item,
                error:
                  "Workspace size limit reached. Remove a file and try again.",
              }
            : await inspect(item);
        total += entry.bytes?.length ?? 0;
        completed.push(entry);
      }
      if (live)
        select((s) => ({
          ...s,
          items: s.items.map((i) => completed.find((j) => j.id === i.id) ?? i),
        }));
    })();
    return () => {
      live = false;
    };
  }, [items]);
  const draft = useState(initialCommand ?? "");
  const startOver = () => {
    draft[1]("");
    cancel();
    reset?.();
    select(empty);
    history([]);
    redo([]);
    remember([]);
    retain([]);
    record([]);
    store([]);
    cache.current.clear();
    back();
  };
  const change = (s: Selection) => {
    cancel();
    select(s);
    back();
  };
  const travel = (undo: boolean) => {
    const stack = undo ? past : future;
    const last = stack.at(-1);
    if (!last)
      throw Error(undo ? "Nothing to undo yet." : "Nothing to redo yet.");
    (undo ? history : redo)(stack.slice(0, -1));
    (undo ? redo : history)((h) => [...h, { selection, label: last.label }]);
    change(last.selection);
    remember([]);
  };
  function pick(id: string, group = ready) {
    if (id === "pdf-compose") {
      document
        .querySelector<HTMLTextAreaElement>("[data-testid=command]")
        ?.focus();
      return;
    }
    cancel();
    const session = group.map((i) => i.id).join(",");
    let map = cache.current.get(session);
    if (!map) {
      map = new Map();
      cache.current.set(session, map);
    }
    configure(map);
    if (docOp(id)?.editor) {
      const tag = session + ":" + id;
      retain((prev) =>
        prev.some((d) => d.key === tag)
          ? prev
          : [...prev, { key: tag, id, items: group }],
      );
    }
    remember([]);
    report("");
    open(id);
    focus();
  }
  const continueWith = (files: File[], next?: OperationId, replaced = ids) => {
    if (!files.length) return;
    history((h) =>
      [...h, { selection, label: tool || "Assistant" }].slice(-12),
    );
    redo([]);
    const made = entries(files);
    change({
      items: [...items.filter((i) => !replaced.includes(i.id)), ...made],
      ids: made.map((i) => i.id),
    });
    remember([]);
    if (next) pick(next, made);
  };
  const inline: InlineWorkspace = {
    settings,
    startOver,
    back,
    pick,
    result: capture,
    clearResult: () => remember([]),
    use: continueWith,
    add: () => input.current?.click(),
  };
  const operation = registry.get(tool);
  const show = !tool && items.length > 0;
  const available = !!first && !checking && ready.length === selected.length;
  const active = choices.find((c) => c.id === tool);
  const mixed = show && available && docs.some((o) => o.id === "pdf-compose");
  const Composer = mixed ? LiveWorkspace : CommandBar;
  const organizer = docOp(tool)?.editor === "organizer";
  const combine =
    available &&
    !locked &&
    ready.length > 1 &&
    ready.length <= 50 &&
    new Set(ready.map((i) => i.kind)).size > 1 &&
    !docs.some((o) => o.id === "images-to-pdf") &&
    ready.every(
      (i) =>
        i.kind === "pdf" ||
        opsForFiles([i.kind!]).some(
          (o) => o.id === "images-to-pdf" || o.id === i.kind + "-to-pdf",
        ),
    );
  useEffect(() => {
    if (!items.length) return;
    const handle = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        event.button !== 0
      )
        return;
      const a = (event.target as Element)?.closest<HTMLAnchorElement>(
        "a[href^='/tools/']",
      );
      if (!a) return;
      const match = choices.find((c) => a.pathname === "/tools/" + c.tool.slug);
      if (match && available) {
        a.closest("dialog")?.close();
        event.preventDefault();
        event.stopPropagation();
        pick(match.id);
      }
    };
    document.addEventListener("click", handle, true);
    return () => document.removeEventListener("click", handle, true);
  });
  const remove = (id: string) => {
    if (items.length === 1) {
      startOver();
      draft[1](draft[0]);
      return;
    }
    remember([]);
    const rest = items.filter((i) => i.id !== id);
    const keep = ids.filter((i) => i !== id);
    retain((prev) => prev.filter((d) => !d.items.some((i) => i.id === id)));
    change({ items: rest, ids: keep.length ? keep : [rest[0].id] });
  };
  const actions = !items.length ? (
    <>
      {[
        ["pdf-compress", "Compress a PDF", "Compress this PDF"],
        ["pdf-merge", "Merge PDFs", "Merge these PDFs"],
        ["images-to-pdf", "Images to PDF", "Convert these images to PDF"],
      ].map(([id, label, instruction]) => (
        <button
          type="button"
          key={id}
          onClick={() => {
            draft[1](instruction);
            document
              .querySelector<HTMLTextAreaElement>(
                "#workbench [data-testid=command]",
              )
              ?.focus();
          }}
        >
          <ToolIcon
            tool={
              id === "images-to-pdf"
                ? { category: "images", glyph: "image" }
                : toolForDocOp(id)
            }
            size="sm"
          />
          {label}
        </button>
      ))}
    </>
  ) : show && available ? (
    <>
      {combine && (
        <button
          type="button"
          className={action}
          data-testid="combine-pdf"
          disabled={running}
          onClick={async () => {
            const id = ++generation.current;
            const controller = new AbortController();
            request.current = controller;
            working(true);
            const notify = observe(id);
            try {
              const { execute } = await import("@/lib/assistant");
              const out = await execute(
                ready.map((i) => i.file),
                [{ op: "pdf" }, { op: "merge" }],
                controller.signal,
                notify,
              );
              if (generation.current === id) {
                capture(out);
                continueWith(out);
              }
            } catch (e) {
              if (id === generation.current)
                report(
                  e instanceof Error ? e.message : "Cannot combine files.",
                );
            } finally {
              if (generation.current === id) working(false);
            }
          }}
        >
          <ToolIcon size="sm" tool={{ category: "pdf", glyph: "merge" }} />
          {running ? "Processing..." : "Combine as PDF"}
        </button>
      )}
      {choices
        .filter((c) => c.id !== "pdf-compose")
        .map(({ id, tool: t }) => (
          <button
            type="button"
            key={id}
            data-testid={"tool-" + id}
            onClick={() => pick(id)}
            className="flex min-h-14 min-w-0 items-center gap-2 rounded-lg border border-line bg-surface px-2 py-2 text-left text-sm font-medium transition hover:border-ember hover:text-ember-text sm:px-3"
          >
            <ToolIcon tool={t} size="sm" />
            {id === "convert-" + first.kind
              ? "Re-encode " + first.label
              : id === "pptx-merge" && ready.length === 1
                ? "Organize & extract slides"
                : id.startsWith("convert-") && first.pixel
                  ? t.name.replace("Convert", first.pixel.label)
                  : t.name}
          </button>
        ))}
    </>
  ) : null;
  return (
    <section
      id="workbench"
      className="min-w-0 scroll-mt-3 space-y-4"
      aria-label="File workspace"
      data-mixed={mixed}
      data-loaded={!!items.length}
      data-active-tool={tool}
    >
      <input
        type="file"
        hidden
        multiple
        ref={input}
        data-testid="add-input"
        onChange={(e) => {
          ingestFiles(Array.from(e.target.files ?? []), "add");
          e.target.value = "";
        }}
      />
      {!items.length && (
        <input
          type="file"
          multiple
          hidden
          data-testid="file-input"
          onChange={(e) => {
            ingestFiles(Array.from(e.currentTarget.files ?? []), "picker");
            e.currentTarget.value = "";
          }}
        />
      )}
      {!!items.length &&
        (!show || !!past.length || !!future.length || !!results.length) && (
          <div className="file-bar flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {tool && (
                <button
                  type="button"
                  className={action}
                  onClick={() => {
                    cancel();
                    back();
                  }}
                >
                  ← All actions
                </button>
              )}
              <h2 className="text-lg font-semibold tracking-tight">
                {tool === "pptx-merge" && ready.length === 1
                  ? "Organize & extract slides"
                  : (active?.tool.name ?? "Your files")}
              </h2>
              <span className="text-sm text-muted">
                {ids.length} of {items.length} selected ·{" "}
                {formatBytes(selected.reduce((s, i) => s + i.file.size, 0))}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {!!past.length && (
                <button
                  type="button"
                  className={action}
                  onClick={() => travel(true)}
                >
                  Undo result
                </button>
              )}
              {!!future.length && (
                <button
                  type="button"
                  className={action}
                  onClick={() => travel(false)}
                >
                  Redo result
                </button>
              )}
              {show && results.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium">
                    Previous results ({results.length})
                  </summary>
                  {results.map((group, n) => (
                    <div className="flex flex-wrap gap-2 py-1" key={n}>
                      <button
                        className={action}
                        onClick={() => continueWith(group)}
                      >
                        Use {group.length}{" "}
                        {group.length === 1 ? "file" : "files"}
                      </button>
                      {group.map((f, index) => (
                        <button
                          key={index}
                          className={action + " max-w-full break-all"}
                          onClick={() => download(f)}
                        >
                          {f.name} ({formatBytes(f.size)})
                        </button>
                      ))}
                    </div>
                  ))}
                </details>
              )}
            </div>
          </div>
        )}
      {show && (
        <>
          {past.length > 0 &&
            !mixed &&
            ready.map((i) => (
              <button
                key={i.id}
                className="mx-auto flex min-h-11 max-w-full items-center gap-2 rounded-xl bg-ember px-5 py-2 text-sm font-semibold text-white hover:bg-ember-hover"
                data-testid="assistant-download"
                onClick={() => download(i.file)}
              >
                <span className="truncate">Download {i.file.name}</span>
                <span className="shrink-0 font-normal">
                  {formatBytes(i.file.size)}
                </span>
              </button>
            ))}
          {pending.length > 0 && (
            <button
              type="button"
              className={action}
              onClick={() => continueWith(pending)}
            >
              Continue with {pending[0].name}
              {pending.length > 1
                ? " and " + (pending.length - 1) + " more"
                : ""}
            </button>
          )}
        </>
      )}
      {operation && first && (
        <ImageTool
          key={"pixel:" + key + ":" + tool}
          initialOp={operation.id}
          inline={{ ...inline, file: first.file }}
        />
      )}
      {tool && !operation && !docOp(tool)?.editor && available && (
        <DocumentTool
          key={"doc:" + key + ":" + tool}
          items={ready}
          inline={inline}
          initialOp={tool}
          onAddFiles={inline.add}
          onStartOver={startOver}
          onItems={(update) => {
            const next = update(ready);
            select({
              items: [...items.filter((i) => !ids.includes(i.id)), ...next],
              ids: next.map((i) => i.id),
            });
            if (!next.length) back();
          }}
        />
      )}
      {drafts.map((d) => (
        <div key={d.key} hidden={d.key !== key + ":" + tool}>
          <DocumentTool
            items={d.items}
            initialOp={d.id}
            inline={inline}
            onItems={() => {}}
            onStartOver={startOver}
            onAddFiles={inline.add}
            command={d.key === key + ":" + tool ? command : ""}
          />
        </div>
      ))}
      {!organizer && (
        <Composer
          actions={actions}
          draft={draft}
          emptyDropzone={!items.length}
          attachments={
            show ? (
              <Attachments
                selection={selection}
                change={(s) => {
                  remember([]);
                  change(s);
                }}
                startOver={startOver}
                remove={remove}
              />
            ) : undefined
          }
          initial={initialCommand}
          save={saveCommand}
          entries={ready}
          onUseResult={(file: File) => {
            capture([file]);
            continueWith([file]);
          }}
          files={ready.map((i) => i.file.name)}
          add={inline.add}
          stop={running ? cancel : undefined}
          key={mixed ? "mixed:" + key : "command:" + tool}
          disabled={(!!items.length && !available) || running}
          suggestions={
            allPixels && ready.length > 1
              ? ["Convert all images to WebP", "Convert all images to JPG"]
              : []
          }
          run={async (plan, text) => {
            if (!available) throw Error("Add files before running a command.");
            if (plan.length === 1 && ["undo", "redo"].includes(plan[0].op))
              return travel(plan[0].op === "undo");
            record((h) => [text, ...h.filter((t) => t !== text)].slice(0, 8));
            if (
              plan.some((p) =>
                [
                  "move",
                  "remove",
                  "trim",
                  "blank",
                  "keep",
                  "swap",
                  "copy",
                  "alternate",
                  "reverse",
                ].includes(p.op),
              )
            ) {
              const id = first.kind === "pptx" ? "pptx-merge" : "pdf-organize";
              if (!docs.some((o) => o.id === id))
                throw Error("Select PDFs or presentations to rearrange.");
              prompt(text);
              pick(id);
              return;
            }
            const id = ++generation.current;
            const controller = new AbortController();
            request.current = controller;
            working(true);
            const notify = observe(id);
            try {
              const { execute } = await import("@/lib/assistant");
              const { selectionFor } = await import("@/core/workflow");
              const scope = plan[0].op === "scope";
              const chosen = scope
                ? selectionFor(
                    ready.map((i) => ({ name: i.file.name, kind: i.kind! })),
                    plan,
                  ).map((i) => ready[i].id)
                : ids;
              const output = await execute(
                !scope && tool && pending.length
                  ? pending
                  : ready.map((i) => i.file),
                plan,
                controller.signal,
                notify,
              );
              if (generation.current === id) {
                capture(output);
                continueWith(output, undefined, chosen);
              }
            } catch (e) {
              if (controller.signal.aborted)
                throw Error("Processing cancelled. Your files are unchanged.");
              throw e;
            } finally {
              if (generation.current === id) working(false);
            }
          }}
        />
      )}
      {running && (
        <ProcessingStatus label={activity || "Preparing your files…"} />
      )}
      {show && !mixed && (
        <div
          data-single="true"
          className="home-files grid min-w-0 gap-4 rounded-xl border border-line bg-surface p-3 sm:p-4 lg:grid-cols-[minmax(0,1fr)_minmax(290px,32%)]"
        >
          <div
            className="min-w-0 self-center"
            data-testid={first?.pages ? "document-preview" : "source-preview"}
          >
            {first?.pixel ? (
              <Picture key={first.id} item={first} />
            ) : first?.pages && first.bytes ? (
              <SinglePdf
                key={first.id}
                id={first.id}
                bytes={first.bytes}
                count={first.pages}
              />
            ) : first?.locked ? (
              <p className="p-6 text-sm">
                Encrypted PDF. Unlock with the authorized password to preview
                it.
              </p>
            ) : first ? (
              <Preview key={first.id} items={[first]} />
            ) : (
              <p className="p-6 text-sm text-muted" role="status">
                {checking
                  ? "Identifying files…"
                  : "Select a readable file to preview it."}
              </p>
            )}
          </div>
        </div>
      )}
      {show && selected.some((item) => item.error) && (
        <div
          className="rounded-xl bg-bad-soft p-4 text-sm text-bad"
          role="alert"
        >
          {selected
            .filter((item) => item.error)
            .map((item) => (
              <p key={item.id} className="wrap-anywhere">
                <strong>{item.file.name}</strong> · {item.error}
              </p>
            ))}
          <p className="mt-1">
            Remove the affected files or deselect them to continue. Your
            originals are unchanged.
          </p>
        </div>
      )}
      {show &&
        !available &&
        !checking &&
        !selected.some((item) => item.error) && (
          <p role="status" className="text-sm text-muted">
            Select supported files to see compatible actions.
          </p>
        )}
      {recent.length > 0 && (
        <p className="text-xs text-muted">Last request · {recent[0]}</p>
      )}
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
