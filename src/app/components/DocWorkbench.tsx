"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { zipSync } from "fflate";
import type { JobError } from "@/core/contracts/job";
import { isJobError } from "@/core/contracts/job";
import { KIND_INFO, sniffUniversal, type UKind } from "@/core/docs/kinds";
import {
  docDefaults,
  docOp,
  opAcceptsFiles,
  opsForFiles,
  type DocOp,
} from "@/core/docs/ops";
import { LIMITS, formatBytes } from "@/core/limits";
import { compactParams, type ParamValues } from "@/core/registry/defaults";
import type { ValidatedResult } from "@/engines/types";
import { zipLevel } from "@/engines/ooxml";
import { detectDoc } from "@/lib/detectDoc";
import { runDocJob, type DocJob } from "@/lib/docClient";
import { toolForDocOp } from "../catalog";
import {
  AlertIcon,
  CheckIcon,
  CrossIcon,
  DownloadIcon,
  FileIcon,
  PlusIcon,
} from "./icons";
import { COMPRESSIBLE, DocCompressPanel } from "./DocCompressPanel";
import { DocumentOrganizer } from "./organizer/DocumentOrganizer";
import { ParamsForm } from "./ParamsForm";
import { PdfPasswords } from "./PdfPasswords";
import { MediaPair, MediaPreview } from "./MediaPreview";
import { ImageStage } from "./ImageStage";
import { CropPanel } from "./CropPanel";
import dynamic from "next/dynamic";
const WordPair = dynamic(() => import("./PdfPair").then((m) => m.WordPair), {
  ssr: false,
});
const PdfPair = dynamic(() => import("./PdfPair").then((m) => m.PdfPair), {
  ssr: false,
});
const DocumentPreview = dynamic(
  () => import("./DocumentPreview").then((m) => m.DocumentPreview),
  { ssr: false },
);
const PdfEditor = dynamic(() => import("./PdfEditor"), { ssr: false });
import type { InlineWorkspace } from "./Workbench";
import { ToolIcon } from "./ToolIcon";
import { ProcessingStatus } from "./ProcessingStatus";
import { SizeComparison } from "./SizeComparison";

export interface DocItem {
  readonly id: string;
  readonly file: File;
  readonly kind?: UKind;
  readonly label?: string;
  readonly bytes?: Uint8Array;
  readonly error?: string;
}

type Phase =
  | { s: "setup" }
  | { s: "running"; fraction: number; message: string }
  | { s: "done"; result: ValidatedResult; urls: string[] }
  | { s: "failed"; error: JobError };

function useOutputPreview(phase: Phase, op: DocOp | undefined) {
  const previewOp = op?.id,
    runtime = op?.runtime;
  return useMemo(() => {
    if (
      phase.s !== "done" ||
      !previewOp ||
      runtime === "media" ||
      runtime === "segmentation" ||
      [
        "pdf-to-word",
        "pdf-protect",
        "pdf-compress",
        "pdf-watermark",
        "pdf-page-numbers",
        "image-rotate",
        "image-crop",
      ].includes(previewOp)
    )
      return [];
    return phase.result.outputs.slice(0, 30).flatMap((o, i) => {
      try {
        const kind = sniffUniversal(o.bytes, o.name);
        if (kind === "unknown") return [];
        return [
          {
            id: phase.urls[i],
            kind,
            bytes: o.bytes,
            file: new File([o.bytes as BlobPart], o.name, { type: o.mime }),
          },
        ];
      } catch {
        return [];
      }
    });
  }, [phase, previewOp, runtime]);
}

const pending = new Set<string>();
let resultSeq = 0;

/**
 * Workspace for document, archive and data operations. Files on the left (reorderable when
 * order matters), contextual operations and settings on the right, then validated results
 * with individual and ZIP downloads. Processing happens in the document worker, or for PDF.js
 * rendering on this page; nothing is uploaded.
 */
export function DocWorkbench({
  items,
  inline,
  command,
  onItems,
  initialOp,
  onAddFiles,
  onStartOver,
}: {
  inline?: InlineWorkspace;
  command?: string;
  items: readonly DocItem[];
  onItems(update: (items: readonly DocItem[]) => readonly DocItem[]): void;
  initialOp?: string | undefined;
  onAddFiles(): void;
  onStartOver(): void;
}) {
  const [chosen, setChosen] = useState<string | null>(initialOp ?? null);
  const [values, setValues] = useState<{ op: string; v: ParamValues }>({
    op: "",
    v: {},
  });
  const [phase, setPhase] = useState<Phase>({ s: "setup" });
  const [cancelled, setCancelled] = useState(false);
  const [fieldError, setFieldError] = useState<{
    field?: string | undefined;
    message: string;
  } | null>(null);
  /** The user left the visual organizer for the plain tool list. */
  const [organizerOff, setOrganizerOff] = useState(false);
  const job = useRef<DocJob | null>(null);
  const urls = useRef<string[]>([]);

  // Detect new files by content.
  useEffect(() => {
    for (const it of items) {
      if (it.kind || it.error || pending.has(it.id)) continue;
      pending.add(it.id);
      void detectDoc(it.file).then((d) => {
        pending.delete(it.id);
        onItems((list) =>
          list.map((x) =>
            x.id !== it.id
              ? x
              : d.ok
                ? { ...x, kind: d.kind, label: d.label, bytes: d.bytes }
                : { ...x, error: d.message },
          ),
        );
      });
    }
  }, [items, onItems]);

  useEffect(
    () => () => {
      urls.current.forEach((u) => URL.revokeObjectURL(u));
      job.current?.cancel();
      job.current = null;
    },
    [],
  );

  const ready = items.filter((i) => i.kind && i.bytes);
  const detecting = items.some((i) => !i.kind && !i.error);
  const kinds = ready.map((i) => i.kind!);
  const totalBytes = ready.reduce((s, i) => s + i.file.size, 0);
  // Composition requires the page canvas and placement review provided by HomeWorkspace.
  const offered = kinds.length
    ? opsForFiles(kinds).filter((o) => o.id !== "pdf-compose")
    : [];

  // The active operation: the one asked for (tool page or picked), else the first that fits.
  const op: DocOp | undefined =
    (chosen ? docOp(chosen) : undefined) ?? offered[0];
  const fits = op ? opAcceptsFiles(op, kinds) : false;
  const formValues =
    op && values.op === op.id
      ? values.v
      : op
        ? (inline?.settings.get(op.id) ?? docDefaults(op))
        : {};
  const settings = inline?.settings;
  useEffect(() => {
    if (values.op) settings?.set(values.op, values.v);
  }, [values, settings]);
  const outputPreview = useOutputPreview(phase, op);
  const busy = phase.s === "running";
  const hint = op && !detecting ? requirement(op, kinds) : null;

  const move = (id: string, delta: number) =>
    onItems((list) => {
      const i = list.findIndex((x) => x.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= list.length) return list;
      const next = [...list];
      const [moved] = next.splice(i, 1);
      next.splice(j, 0, moved!);
      return next;
    });
  const remove = (id: string) => {
    if (items.length === 1) return onStartOver();
    onItems((list) => list.filter((x) => x.id !== id));
  };

  const clearUrls = () => {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    urls.current = [];
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!op || !fits || busy) return;
    if (totalBytes > LIMITS.maxDocTotalBytes) {
      setFieldError({
        message: `These files add up to ${formatBytes(totalBytes)}. The limit for one operation is ${formatBytes(LIMITS.maxDocTotalBytes)}.`,
      });
      return;
    }
    const params: Record<string, unknown> = compactParams(formValues);
    if (
      op.runtime === "segmentation" &&
      e?.currentTarget instanceof HTMLFormElement
    ) {
      const bg = new FormData(e.currentTarget).get("backdrop");
      if (bg instanceof File && bg.size) params.backdrop = bg;
    }
    if (
      op.id === "audio-convert" &&
      ["wav", "flac"].includes(String(params.format))
    )
      delete params.targetKB;
    if (op.id === "pdf-protect" || op.id === "pdf-unlock") {
      if (!(e?.currentTarget instanceof HTMLFormElement)) return;
      const data = new FormData(e.currentTarget);
      params.password = data.get("password");
      if (op.id === "pdf-protect") {
        params.confirm = data.get("confirm");
        if (data.get("owner")) params.owner = data.get("owner");
        for (const key of ["print", "copy", "modify"])
          params[key] = data.has(key);
      }
    }
    const parsed = op.params.safeParse(params);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setFieldError({
        field: issue?.path[0]?.toString(),
        message: issue?.message ?? "Check your settings.",
      });
      return;
    }
    setFieldError(null);
    clearUrls();
    setCancelled(false);
    setPhase({
      s: "running",
      fraction: 0,
      message:
        op.intent === "compress"
          ? "Preparing compression…"
          : "Preparing your files…",
    });
    const inputs = ready.map((i) => ({
      name: i.file.name,
      bytes: i.bytes!,
      kind: i.kind!,
    }));
    const j = runDocJob(op.id, inputs, params, (fraction, message) =>
      setPhase((p) =>
        p.s === "running" ? { s: "running", fraction, message } : p,
      ),
    );
    job.current = j;
    j.promise.then(
      (result) => {
        if (job.current !== j) return;
        const made = result.outputs.map((o) =>
          URL.createObjectURL(
            new Blob([o.bytes as BlobPart], { type: o.mime }),
          ),
        );
        urls.current = made;
        inline?.result(
          result.outputs.map(
            (o) =>
              new File(
                [o.bytes as BlobPart],
                o.name.split("/").pop() ?? o.name,
                { type: o.mime },
              ),
          ),
        );
        setPhase({ s: "done", result, urls: made });
      },
      (err: unknown) => {
        if (job.current !== j) return;
        const error = (err as { error?: unknown }).error;
        const je: JobError = isJobError(error)
          ? error
          : {
              code: "INTERNAL",
              message:
                err instanceof Error ? err.message : "Something went wrong.",
            };
        if (je.code === "CANCELLED") {
          setCancelled(true);
          return setPhase({ s: "setup" });
        }
        if (je.code === "INVALID_PARAMS") {
          setFieldError({
            field: je.details?.field as string | undefined,
            message: je.message,
          });
          return setPhase({ s: "setup" });
        }
        setPhase({ s: "failed", error: je });
      },
    );
  };

  const backToSettings = () => {
    clearUrls();
    setPhase({ s: "setup" });
  };

  /** Chain: the results become the new selection. */
  const useResults = () => {
    if (phase.s !== "done") return;
    const stamp = ++resultSeq;
    const next: DocItem[] = phase.result.outputs.map((o, n) => ({
      id: `r${stamp}-${n}`,
      file: new File([o.bytes as BlobPart], o.name.split("/").pop() ?? o.name, {
        type: o.mime,
      }),
    }));
    clearUrls();
    setChosen(null);
    setPhase({ s: "setup" });
    if (inline) return inline.use(next.map((i) => i.file));
    onItems(() => next);
  };

  const pick = (id: string) => {
    if (busy) return;
    if (phase.s !== "setup") backToSettings();
    setChosen(id);
    setOrganizerOff(false);
    setFieldError(null);
  };

  // Merge PDF, Organize PDF and Merge PowerPoint open the visual page/slide organizer, once
  // that tool is the one asked for (its tool page, or picked from the list), not merely the
  // first suggestion for dropped files.
  const organizerKind =
    op?.editor === "organizer" &&
    chosen === op.id &&
    !organizerOff &&
    !detecting &&
    ready.length > 0 &&
    ready.every((i) => op.accepts.includes(i.kind!))
      ? op.accepts.includes("pdf")
        ? ("pdf" as const)
        : ("pptx" as const)
      : null;
  if (op?.editor === "text" && chosen === op.id && fits && !detecting)
    return (
      <PdfEditor
        key={ready[0].id}
        bytes={ready[0].bytes!}
        name={ready[0].file.name}
        onContinue={inline?.use}
        leave={inline?.back ?? (() => setChosen(null))}
        ocr={() => (inline?.pick ?? pick)("pdf-ocr")}
      />
    );
  if (op && organizerKind)
    return (
      <DocumentOrganizer
        key={`${op.id}:${ready[0]!.id}`}
        command={command ?? ""}
        autoCommand={!!command}
        kind={organizerKind}
        files={ready.map((i) => ({ id: i.id, file: i.file, bytes: i.bytes }))}
        toolName={toolForDocOp(op.id)?.name ?? op.name}
        suffix={op.id === "pdf-organize" ? "organized" : "merged"}
        onStartOver={onStartOver}
        onLeave={inline?.back ?? (() => setOrganizerOff(true))}
        onUseResults={(files) => {
          if (inline) return inline.use(files);
          const stamp = ++resultSeq;
          setOrganizerOff(false);
          setChosen(null);
          setPhase({ s: "setup" });
          onItems(() =>
            files.map((file, n) => ({ id: `r${stamp}-${n}`, file })),
          );
        }}
      />
    );

  return (
    <div
      className="grid animate-fade items-start gap-3 lg:grid-cols-[minmax(0,1fr)_400px]"
      data-testid="doc-workbench"
    >
      <div className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-surface p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <p className="text-sm font-semibold text-ink">
            Your files{" "}
            <span className="font-normal text-muted">
              · {items.length} ·{" "}
              {formatBytes(items.reduce((s, i) => s + i.file.size, 0))}
            </span>
          </p>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={onAddFiles}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-line-strong px-3 text-sm font-medium text-ink-soft transition-colors hover:border-ink/40 hover:text-ink disabled:opacity-50"
            >
              <PlusIcon size={16} /> Add files
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onStartOver}
              className="inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium text-muted transition-colors hover:bg-paper hover:text-ink disabled:opacity-50"
            >
              Start over
            </button>
          </div>
        </div>

        {op?.ordered && items.length > 1 && (
          <p className="px-1 text-xs text-muted">
            Drag files, or use the arrows, to set the order.
          </p>
        )}
        {op?.id === "image-crop" && fits && !busy && phase.s !== "done" && (
          <CropPanel
            key={ready[0].id}
            file={ready[0].file}
            values={formValues}
            change={(v) => {
              setValues({ op: op.id, v });
              setFieldError(null);
            }}
          />
        )}
        {op?.runtime === "media" &&
          fits &&
          (phase.s === "done" ? (
            <MediaPair
              original={ready[0].file}
              result={phase.result.outputs[0]}
              video={op.category === "video"}
            />
          ) : (
            <MediaPreview
              rate={
                formValues.targetKB ||
                ["wav", "flac"].includes(String(formValues.format))
                  ? 0
                  : Number(formValues.bitrate ?? 0)
              }
              key={ready[0].id}
              file={ready[0].file}
              video={op.category === "video"}
            />
          ))}
        {(op?.runtime === "segmentation" ||
          (phase.s === "done" &&
            ["image-crop", "image-rotate"].includes(op?.id ?? ""))) &&
          items.length > 0 && (
            <ImageStage
              items={items}
              after={phase.s === "done" ? phase.urls : undefined}
              replace={(id, file) =>
                onItems((list) =>
                  list.map((i) =>
                    i.id === id ? { file, id: "r" + ++resultSeq } : i,
                  ),
                )
              }
              disabled={busy || phase.s === "done"}
            />
          )}
        {op?.id === "pdf-to-word" &&
        ready.length === 1 &&
        ready[0].kind === "pdf" ? (
          <WordPair
            key={ready[0].id}
            before={ready[0].bytes!}
            after={
              phase.s === "done" ? phase.result.outputs[0].bytes : undefined
            }
            pages={String(formValues.pages ?? "")}
          />
        ) : phase.s === "done" &&
          ready.length === 1 &&
          ready[0].kind === "pdf" &&
          phase.result.outputs[0].mime === "application/pdf" &&
          ["pdf-compress", "pdf-watermark", "pdf-page-numbers"].includes(
            op?.id ?? "",
          ) ? (
          <PdfPair
            before={ready[0].bytes!}
            after={phase.result.outputs[0].bytes}
          />
        ) : (
          ready.length > 0 &&
          op?.runtime !== "segmentation" &&
          op?.runtime !== "media" &&
          op?.id !== "image-crop" &&
          !(op?.id === "image-rotate" && phase.s === "done") &&
          op?.id !== "pdf-unlock" && (
            <DocumentPreview items={ready} fitPdf={op?.id === "pdf-compress"} />
          )
        )}
        {outputPreview.length > 0 && (
          <section data-testid="processed-preview" className="min-w-0">
            <h3 className="my-2 text-sm font-semibold">Output preview</h3>
            <DocumentPreview items={outputPreview} />
          </section>
        )}
        <FileList
          items={items}
          ordered={Boolean(op?.ordered)}
          disabled={busy || phase.s === "done"}
          onMove={move}
          onRemove={remove}
        />
      </div>

      <div className="document-controls min-w-0 rounded-2xl border border-line bg-surface p-4 sm:p-5 lg:sticky lg:top-20">
        {phase.s === "done" && op ? (
          <ResultPanel
            op={op}
            result={phase.result}
            urls={phase.urls}
            onAdjust={() => {
              inline?.clearResult();
              backToSettings();
            }}
            onUseResults={useResults}
            onNew={onStartOver}
          />
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-3">
            {!inline && (
              <details
                // Folded only for a tool the user asked for, not for a suggested one.
                open={!op || !fits || chosen !== op.id}
                className="border-b border-line pb-2"
              >
                <summary className="cursor-pointer py-1 text-sm font-medium text-ink-soft">
                  Change tool
                </summary>
                <OpPicker
                  offered={offered}
                  active={op}
                  disabled={busy}
                  detecting={detecting && ready.length === 0}
                  onPick={pick}
                />
              </details>
            )}

            {op && (
              <>
                <div className="flex items-start gap-3">
                  <ToolIcon tool={toolForDocOp(op.id)} size="sm" />
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{op.name}</p>
                    {op.intent !== "compress" && (
                      <p className="text-sm leading-relaxed text-muted">
                        {op.lead}
                      </p>
                    )}
                  </div>
                </div>
                {hint && (
                  <p
                    role="status"
                    data-testid="doc-hint"
                    className="rounded-lg bg-paper px-3 py-2.5 text-sm text-ink-soft"
                  >
                    {hint}
                  </p>
                )}
                {cancelled && phase.s === "setup" && (
                  <p role="status" className="text-sm text-muted">
                    Cancelled. Your original files are unchanged.
                  </p>
                )}
                {phase.s === "failed" && (
                  <div
                    role="alert"
                    data-testid="job-error"
                    data-code={phase.error.code}
                    className="flex gap-2.5 rounded-lg bg-bad-soft p-3 text-sm leading-relaxed text-bad"
                  >
                    <AlertIcon size={18} className="mt-0.5 shrink-0" />
                    <p>
                      {phase.error.message} Your original files are unchanged.
                    </p>
                  </div>
                )}
                {fieldError && (
                  <p
                    role="alert"
                    data-testid="form-error"
                    className="flex gap-2 rounded-lg bg-bad-soft px-3 py-2.5 text-sm text-bad"
                  >
                    <AlertIcon size={18} className="mt-px shrink-0" />
                    {fieldError.message}
                  </p>
                )}
                {phase.s === "running" ? (
                  <DocProgress
                    fraction={phase.fraction}
                    message={phase.message}
                    onCancel={() => job.current?.cancel()}
                  />
                ) : (
                  <>
                    {op.id === "pdf-protect" || op.id === "pdf-unlock" ? (
                      <PdfPasswords
                        key={op.id + ready[0]?.id}
                        encrypt={op.id === "pdf-protect"}
                      />
                    ) : op.intent === "compress" &&
                      ready.length === 1 &&
                      fits &&
                      COMPRESSIBLE.includes(ready[0]!.kind!) ? (
                      <DocCompressPanel
                        key={ready[0]!.id}
                        kind={
                          ready[0]!.kind as "pdf" | "pptx" | "docx" | "xlsx"
                        }
                        file={ready[0]!.file}
                        bytes={ready[0]!.bytes!}
                        values={formValues}
                        errorField={fieldError?.field}
                        onChange={(patch) => {
                          setValues({
                            op: op.id,
                            v: { ...formValues, ...patch },
                          });
                          setFieldError(null);
                        }}
                      />
                    ) : (
                      op.fields.length > 0 && (
                        <ParamsForm
                          single
                          fields={op.fields}
                          values={formValues}
                          errorField={fieldError?.field}
                          onChange={(name, value) => {
                            setValues({
                              op: op.id,
                              v: { ...formValues, [name]: value },
                            });
                            setFieldError(null);
                          }}
                        />
                      )
                    )}
                    {op.runtime === "segmentation" && (
                      <label className="text-sm">
                        Custom backdrop (overrides color)
                        <input
                          className="block w-full py-2 file:mr-2 file:rounded-lg file:bg-paper file:p-2"
                          type="file"
                          name="backdrop"
                          accept="image/png,image/jpeg,image/webp"
                        />
                      </label>
                    )}
                    {/* Solid footer: the button stays in reach without covering the form. */}
                    <div className="sticky bottom-0 z-10 -mx-4 border-t border-line bg-surface px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:-mx-5 sm:px-5">
                      <button
                        type="submit"
                        data-testid="run"
                        disabled={
                          !fits ||
                          detecting ||
                          (op.id === "image-crop" && !formValues.width)
                        }
                        className="h-12 w-full rounded-xl bg-ember text-base font-semibold text-on-ember transition-colors hover:bg-ember-hover disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {phase.s === "failed" ? "Try again" : op.name}
                      </button>
                    </div>
                    <p className="text-center text-xs text-muted">
                      Processed on this device. Your original files are not
                      changed.
                    </p>
                  </>
                )}
              </>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

function requirement(op: DocOp, kinds: readonly UKind[]): string | null {
  const accepted = op.accepts.length
    ? [...new Set(op.accepts.map((k) => KIND_INFO[k].label))].join(", ")
    : "files";
  const wrong = op.accepts.length
    ? kinds.filter((k) => !op.accepts.includes(k))
    : [];
  if (wrong.length) {
    const labels = [...new Set(wrong.map((k) => KIND_INFO[k].label))].join(
      ", ",
    );
    return `${op.name} works with ${accepted}. Remove the ${labels} file${wrong.length === 1 ? "" : "s"} to continue.`;
  }
  if (kinds.length < op.minFiles)
    return `${op.name} needs at least ${op.minFiles} ${accepted === "files" ? "files" : `${accepted} files`}. Add ${op.minFiles - kinds.length} more.`;
  if (kinds.length > op.maxFiles)
    return `${op.name} takes ${op.maxFiles === 1 ? "one file" : `up to ${op.maxFiles} files`} at a time. Remove ${kinds.length - op.maxFiles}.`;
  return null;
}

function FileList({
  items,
  ordered,
  disabled,
  onMove,
  onRemove,
}: {
  items: readonly DocItem[];
  ordered: boolean;
  disabled: boolean;
  onMove(id: string, delta: number): void;
  onRemove(id: string): void;
}) {
  const [drag, setDrag] = useState<string | null>(null);
  return (
    <ol
      className="flex flex-col gap-1.5"
      aria-label="Selected files"
      data-testid="doc-files"
    >
      {items.map((it, i) => (
        <li
          key={it.id}
          draggable={ordered && !disabled}
          onDragStart={(e) => {
            setDrag(it.id);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("application/x-filegpt-item", it.id);
          }}
          onDragOver={(e) => {
            if (drag && drag !== it.id) e.preventDefault();
          }}
          onDrop={(e) => {
            if (!drag) return;
            e.preventDefault();
            e.stopPropagation();
            onMove(drag, i - items.findIndex((x) => x.id === drag));
            setDrag(null);
          }}
          onDragEnd={() => setDrag(null)}
          className={[
            "flex items-center gap-2.5 rounded-xl border px-2.5 py-2",
            drag === it.id ? "border-ember opacity-60" : "border-line",
            ordered && !disabled ? "cursor-grab" : "",
          ].join(" ")}
        >
          {ordered && (
            <span className="w-5 shrink-0 text-center font-mono text-xs text-muted tabular-nums">
              {i + 1}
            </span>
          )}
          <FileIcon
            size={20}
            className={`shrink-0 ${it.error ? "text-bad" : "text-muted"}`}
          />
          <span className="min-w-0 flex-1">
            <span
              className="block truncate text-sm font-medium text-ink"
              title={it.file.name}
            >
              {it.file.name}
            </span>
            <span
              className={`block text-xs ${it.error ? "text-bad" : "text-muted"}`}
              data-testid="doc-file-kind"
            >
              {it.error ?? it.label ?? "Checking…"} ·{" "}
              {formatBytes(it.file.size)}
            </span>
          </span>
          {ordered && (
            <span className="flex shrink-0 gap-0.5">
              <IconButton
                label={`Move ${it.file.name} up`}
                disabled={disabled || i === 0}
                onClick={() => onMove(it.id, -1)}
              >
                <path d="m6 14 6-6 6 6" />
              </IconButton>
              <IconButton
                label={`Move ${it.file.name} down`}
                disabled={disabled || i === items.length - 1}
                onClick={() => onMove(it.id, 1)}
              >
                <path d="m6 10 6 6 6-6" />
              </IconButton>
            </span>
          )}
          <button
            type="button"
            onClick={() => onRemove(it.id)}
            disabled={disabled}
            aria-label={`Remove ${it.file.name}`}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-paper hover:text-ink disabled:opacity-50"
          >
            <CrossIcon size={14} />
          </button>
        </li>
      ))}
    </ol>
  );
}

export function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick(): void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-paper hover:text-ink disabled:opacity-30"
    >
      <svg
        width={16}
        height={16}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        {children}
      </svg>
    </button>
  );
}

function OpPicker({
  offered,
  active,
  disabled,
  detecting,
  onPick,
}: {
  offered: readonly DocOp[];
  active: DocOp | undefined;
  disabled: boolean;
  detecting: boolean;
  onPick(id: string): void;
}) {
  const [all, setAll] = useState(false);
  if (detecting)
    return <p className="text-sm text-muted">Checking your files…</p>;
  const list =
    active && !offered.some((o) => o.id === active.id)
      ? [active, ...offered]
      : offered;
  const shown = all ? list : list.slice(0, 8);
  if (list.length === 0) {
    return (
      <p
        role="status"
        className="rounded-lg bg-paper px-3 py-2.5 text-sm text-ink-soft"
        data-testid="no-ops"
      >
        No tool works with this combination of files yet. Remove some files, or
        pick a tool from the list on this page.
      </p>
    );
  }
  return (
    <div>
      <p className="mb-2 text-sm font-semibold text-ink" id="doc-ops-label">
        What do you want to do?
      </p>
      <div
        role="group"
        aria-labelledby="doc-ops-label"
        className="grid gap-1.5 sm:grid-cols-2"
      >
        {shown.map((o) => {
          const selected = o.id === active?.id;
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={selected}
              disabled={disabled}
              data-testid={`tool-${o.id}`}
              onClick={() => onPick(o.id)}
              className={[
                "flex min-w-0 items-center gap-2 rounded-xl border px-2 py-2 text-left text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                selected
                  ? "border-ember bg-ember-soft text-ink"
                  : "border-line text-ink-soft hover:border-line-strong hover:text-ink",
              ].join(" ")}
            >
              <ToolIcon tool={toolForDocOp(o.id)} size="sm" />
              <span className="min-w-0 truncate">{o.name}</span>
            </button>
          );
        })}
      </div>
      {list.length > 8 && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="mt-2 text-sm font-medium text-ember-text hover:underline"
        >
          {all ? "Show fewer" : `Show all ${list.length} tools for these files`}
        </button>
      )}
    </div>
  );
}

export function DocProgress({
  fraction,
  message,
  onCancel,
}: {
  fraction: number;
  message: string;
  onCancel(): void;
}) {
  // Stage checkpoints and search attempts are not percentages of a job.
  const count = /(?:page|image|file|slide|frame) (\d+) of (\d+)/i.exec(message);
  const measured =
    count && +count[2] > 0 ? Number(count[1]) / Number(count[2]) : undefined;
  return (
    <ProcessingStatus
      label={message || "Preparing your files…"}
      onCancel={onCancel}
      fraction={
        measured !== undefined && Math.abs(measured - fraction) < 0.001
          ? measured
          : undefined
      }
    />
  );
}

export function ResultPanel({
  op,
  result,
  urls,
  onAdjust,
  onUseResults,
  onNew,
  adjustLabel = "Change settings",
}: {
  op: DocOp;
  result: ValidatedResult;
  urls: readonly string[];
  onAdjust(): void;
  onUseResults(): void;
  onNew(): void;
  adjustLabel?: string;
}) {
  const many = result.outputs.length > 1;
  const passed = result.validation.checks.filter((c) => c.passed).length;
  const zipAll = () => {
    const files: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
    for (const o of result.outputs)
      files[o.name] = [o.bytes, { level: zipLevel(o.name, o.bytes) }];
    const url = URL.createObjectURL(
      new Blob([zipSync(files) as BlobPart], { type: "application/zip" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `filegpt-${op.slug}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };
  const ratio = result.inputBytes ? result.outputBytes / result.inputBytes : 1;
  const showSize =
    op.intent === "compress" || op.intent === "merge" || op.runtime === "media";
  const noSavings = op.intent === "compress" && ratio >= 1;
  const missed = result.facts?.["Target met"] === "No";
  const compression = op.intent === "compress";
  const target = Number(result.facts?.["Target bytes"]) || undefined;

  return (
    <div
      className="flex flex-col gap-3"
      data-testid="result"
      aria-live="polite"
    >
      <div>
        <p
          className={
            "inline-flex items-center gap-2 text-sm font-semibold " +
            (noSavings || missed ? "text-warn" : "text-ok")
          }
        >
          {noSavings || missed ? (
            <AlertIcon size={18} />
          ) : (
            <span className="flex size-6 items-center justify-center rounded-full bg-ok-soft">
              <CheckIcon size={15} />
            </span>
          )}
          {noSavings
            ? ratio === 1 && op.id === "pdf-compress"
              ? "Original unchanged. "
              : ratio === 1
                ? "No size reduction. "
                : "Larger than the original. "
            : !missed
              ? "Done. "
              : ""}
          {missed
            ? "Target size missed"
            : many
              ? `${result.outputs.length} files are ready.`
              : "Your file is ready."}
        </p>
        <p className="mt-1 text-xs text-muted" data-testid="result-checks">
          {passed}/{result.validation.checks.length} output checks passed ·{" "}
          {(result.durationMs / 1000).toFixed(1)} s
        </p>
      </div>

      {op.runtime === "media" &&
        (op.category === "video" ? (
          <video controls src={urls[0]} className="w-full" />
        ) : (
          <audio controls className="w-full" src={urls[0]} />
        ))}
      {compression && (
        <SizeComparison
          original={result.inputBytes}
          output={result.outputBytes}
          target={target}
          onRetry={onAdjust}
        />
      )}
      {((showSize && !compression) || result.facts) && (
        <details open={!compression} className="text-sm">
          <summary className="py-2 font-medium text-ink-soft">
            Output details
          </summary>
          <dl
            className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-line bg-paper p-4 text-sm"
            data-testid="result-facts"
          >
            {showSize && !compression && (
              <>
                <dt className="text-muted">Before</dt>
                <dd className="text-right font-semibold text-ink-soft tabular-nums">
                  {formatBytes(result.inputBytes)}
                </dd>
                <dt className="text-muted">After</dt>
                <dd
                  className="text-right font-semibold text-ink tabular-nums"
                  data-testid="result-size"
                >
                  {formatBytes(result.outputBytes)}
                  {op.runtime === "media" && (
                    <span
                      className={`ml-1.5 text-xs ${ratio < 1 ? "text-ok" : "text-muted"}`}
                    >
                      {ratio < 1
                        ? `−${Math.round((1 - ratio) * 1000) / 10}%`
                        : "no smaller"}
                    </span>
                  )}
                </dd>
              </>
            )}
            {Object.entries(result.facts ?? {}).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted">{k}</dt>
                <dd className="wrap-anywhere text-right text-ink tabular-nums">
                  {v}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}

      <ul
        className="flex max-h-72 flex-col gap-1.5 overflow-y-auto"
        data-testid="result-files"
      >
        {result.outputs.map((o, i) => (
          <li
            key={o.name}
            className="flex items-center gap-2 rounded-xl border border-line px-2.5 py-2"
          >
            <FileIcon size={18} className="shrink-0 text-muted" />
            <span className="min-w-0 flex-1">
              <span
                className="block truncate text-sm font-medium text-ink"
                title={o.name}
              >
                {o.name}
              </span>
              <span className="block text-xs text-muted">
                {formatBytes(o.bytes.length)}
              </span>
            </span>
            <a
              href={urls[i]}
              download={o.name.split("/").pop()}
              data-testid="download"
              aria-label={`Download ${o.name}`}
              className={
                many
                  ? "inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-line-strong text-ink-soft hover:border-ink/40 hover:text-ink"
                  : "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-ember px-4 text-sm font-semibold text-on-ember hover:bg-ember-hover"
              }
            >
              <DownloadIcon size={16} />
              {!many &&
                (op.id === "pdf-to-word"
                  ? "Download Word Document"
                  : "Download")}
            </a>
          </li>
        ))}
      </ul>
      {many && (
        <button
          type="button"
          onClick={zipAll}
          data-testid="download-all"
          className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-ember text-base font-semibold text-on-ember shadow-card hover:bg-ember-hover"
        >
          <DownloadIcon size={18} /> Download all as ZIP
        </button>
      )}

      {result.notes.length > 0 && (
        <ul
          className="flex list-disc flex-col gap-1 pl-5 text-sm leading-relaxed text-ink-soft"
          data-testid="result-notes"
        >
          {result.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2 border-t border-line pt-4">
        <button
          type="button"
          onClick={onAdjust}
          data-testid="result-adjust"
          className="h-10 rounded-lg border border-line-strong px-3 text-sm font-medium text-ink-soft hover:border-ink/40 hover:text-ink"
        >
          {adjustLabel}
        </button>
        <button
          type="button"
          onClick={onUseResults}
          data-testid="use-results"
          className="h-10 rounded-lg border border-line-strong px-3 text-sm font-medium text-ink-soft hover:border-ink/40 hover:text-ink"
        >
          Use {many ? "these files" : "this file"} in another tool
        </button>
        <button
          type="button"
          onClick={onNew}
          className="h-10 rounded-lg px-3 text-sm font-medium text-muted hover:bg-paper hover:text-ink"
        >
          Process other files
        </button>
      </div>
    </div>
  );
}
