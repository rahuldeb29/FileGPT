"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { FileKind } from "@/core/contracts/file";
import type { OperationId } from "@/core/contracts/operation";
import { detectBlob } from "@/core/detect/detect";
import { sniffKind } from "@/core/detect/signatures";
import { extensionFor } from "@/core/naming";
import {
  compactParams,
  initialParams,
  type ParamValues,
} from "@/core/registry/defaults";
import { registry } from "@/core/registry/registry";
import { ingestFiles, setIngestHandler } from "@/lib/ingest";
import Link from "next/link";
import { AVAILABLE_TOOLS, categoryForFile, categoryLabel } from "../catalog";
import { useImageEstimate } from "../hooks/useImageEstimate";
import { useWorkbench } from "../hooks/useWorkbench";
import {
  CompressPreview,
  ImageCompressControls,
  compressInput,
} from "./CompressionWorkspace";
import { CompareSlider } from "./CompareSlider";
import { DocWorkbench, type DocItem } from "./DocWorkbench";
import {
  ConfigurationPanel,
  type CompressPreset,
  type SizeUnit,
} from "./ConfigurationPanel";
import { DownloadResult } from "./DownloadResult";
import { FilePreview } from "./FilePreview";
import { FileQueue, type QueueItem } from "./FileQueue";
import { AlertIcon, PlusIcon } from "./icons";
import { OperationSelector } from "./OperationSelector";
import { ProcessingProgress } from "./ProcessingProgress";
import { UniversalDropzone } from "./UniversalDropzone";
import { Assistant } from "./Assistant";
import { CommandBar } from "./CommandBar";

let seq = 0;
const nextId = () => `f${++seq}`;
const UNSAFE = /[<>:"/\\|?*\u0000-\u001f]/g;
const PIXEL_KINDS: readonly FileKind[] = ["jpeg", "png", "webp"];

/** JPG, PNG and WebP go to the pixel workspace; everything else to the document workspace. */
async function allPixelImages(files: readonly File[]): Promise<boolean> {
  const kinds = await Promise.all(
    files.map(async (f) =>
      sniffKind(new Uint8Array(await f.slice(0, 64).arrayBuffer())),
    ),
  );
  return kinds.every((k) => PIXEL_KINDS.includes(k));
}

export type InlineWorkspace = {
  settings: Map<string, ParamValues>;
  startOver(): void;
  add(): void;
  back(): void;
  pick(id: string): void;
  result(files: File[]): void;
  clearResult(): void;
  use(files: File[], next?: OperationId): void;
};

interface WorkbenchProps {
  inline?: InlineWorkspace & { file: File };
  /** Operation chosen on the homepage or by a direct tool URL. */
  initialOp?: OperationId;
  /** Preselected document operation (PDF, Office, archive and data tool pages). */
  initialDocOp?: string;
  dropTitle?: string;
  dropHint?: string;
}

/**
 * The file workspace. Idle: the universal drop zone. With files: preview on the left,
 * contextual actions and settings on the right, then a validated result to download.
 */
export function Workbench({
  initialOp,
  inline,
  initialDocOp,
  dropTitle,
  dropHint,
}: WorkbenchProps) {
  const { state, selectFile, run, cancel, backToSettings, reset } =
    useWorkbench();
  const [chosen, setChosen] = useState<OperationId | null>(null);
  const [command, setCommand] = useState("");
  const [form, setForm] = useState<{ key: string; values: ParamValues }>({
    key: "",
    values: {},
  });
  const [preset, setPreset] = useState<{ key: string; value: CompressPreset }>({
    key: "",
    value: "balanced",
  });
  const [stem, setStem] = useState<{ key: string; value: string }>({
    key: "",
    value: "",
  });
  const [unit, setUnit] = useState<SizeUnit>("KB");
  const [formError, setFormError] = useState<{
    field: string | undefined;
    message: string;
  } | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [docItems, setDocItems] = useState<readonly DocItem[] | null>(null);
  const [docStartOp, setDocStartOp] = useState<string | undefined>(
    initialDocOp,
  );
  const addInputRef = useRef<HTMLInputElement>(null);

  const busy = state.status === "processing" || state.status === "detecting";
  const live = useRef({ busy, idle: state.status === "idle", doc: false });
  useEffect(() => {
    live.current = {
      busy,
      idle: state.status === "idle",
      doc: docItems !== null,
    };
  }, [busy, state.status, docItems]);

  const toDocItems = (files: readonly File[]): DocItem[] =>
    files.map((file) => ({ id: nextId(), file }));
  const onDocItems = useCallback(
    (update: (items: readonly DocItem[]) => readonly DocItem[]) =>
      setDocItems((list) => (list ? update(list) : list)),
    [],
  );

  const addFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0 || live.current.busy) return;
      if (live.current.doc) {
        setDocItems((list) => [...(list ?? []), ...toDocItems(files)]);
        return;
      }
      // Tool pages for document operations, and non-image drops on the home page, open the
      // document workspace. Image tool pages keep the pixel workspace (and its clear rejection).
      if (
        live.current.idle &&
        !initialOp &&
        (initialDocOp || !(await allPixelImages(files)))
      ) {
        live.current.doc = true;
        setDocItems(toDocItems(files));
        return;
      }
      const items: QueueItem[] = files.map((file) => ({ id: nextId(), file }));
      const replace = live.current.idle;
      setQueue((q) => (replace ? items : [...q, ...items]));
      for (const it of items) {
        void detectBlob(it.file).then((r) =>
          setQueue((q) =>
            q.map((x) =>
              x.id === it.id
                ? {
                    ...x,
                    info: r.ok
                      ? { ok: true, label: r.file.label }
                      : {
                          ok: false,
                          label:
                            r.error.code === "CORRUPT_FILE"
                              ? "Damaged file"
                              : "Not supported yet",
                        },
                  }
                : x,
            ),
          ),
        );
      }
      if (replace) {
        setActiveId(items[0]!.id);
        void selectFile(items[0]!.file);
      }
    },
    [selectFile, initialOp, initialDocOp],
  );

  const source = inline?.file;
  useEffect(() => {
    if (source) void selectFile(source);
  }, [selectFile, source]);

  // Every import path (page-wide drop, drop zone, picker, "Add files", paste) arrives here.
  useEffect(
    () =>
      command || source
        ? undefined
        : setIngestHandler((files) => void addFiles(files)),
    [addFiles, command, source],
  );

  const detected = "detected" in state ? state.detected : null;
  const opId: OperationId =
    chosen ??
    initialOp ??
    (detected?.format === "webp" ? "compress-target" : "convert-webp");
  const op = registry.get(opId)!;
  const fileKey = detected
    ? `${activeId}|${detected.name}|${detected.size}`
    : "";
  const formKey = `${opId}|${fileKey}`;
  const values =
    form.key === formKey
      ? form.values
      : detected
        ? (inline?.settings.get(opId) ?? initialParams(op, detected))
        : {};
  const presetValue = preset.key === formKey ? preset.value : "balanced";

  // Image compression: live estimates from trial encodes, while settings are being chosen.
  const compressing =
    opId === "compress-target" &&
    (state.status === "ready" || state.status === "failed");
  const compressOutput = detected
    ? values.format && values.format !== "same"
      ? (values.format as typeof detected.format)
      : detected.format
    : null;
  const estimate = useImageEstimate(
    compressing && "file" in state ? state.file : null,
    compressing && detected ? detected.format : null,
    compressing && compressOutput
      ? compressInput(values, compressOutput)
      : null,
  );
  const stemValue = stem.key === fileKey ? stem.value : "";

  const resetAll = () => {
    if (inline) return inline.startOver();
    reset();
    setDocItems(null);
    setDocStartOp(initialDocOp);
    live.current.doc = false;
    setQueue([]);
    setActiveId(null);
    setChosen(null);
    setFormError(null);
  };

  const selectItem = (id: string) => {
    const it = queue.find((q) => q.id === id);
    if (!it || busy) return;
    setActiveId(id);
    setFormError(null);
    void selectFile(it.file);
  };

  const removeItem = (id: string) => {
    const rest = queue.filter((q) => q.id !== id);
    if (rest.length === 0) return resetAll();
    setQueue(rest);
    if (id === activeId) {
      setActiveId(rest[0]!.id);
      void selectFile(rest[0]!.file);
    }
  };

  const pickOp = (id: OperationId) => {
    if (state.status === "done" || state.status === "failed") backToSettings();
    setChosen(id);
    setFormError(null);
  };

  const onPatch = (patch: ParamValues) => {
    inline?.settings.set(opId, { ...values, ...patch });
    setForm({ key: formKey, values: { ...values, ...patch } });
    setFormError(null);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const params = compactParams(values);
    const parsed = op.params.safeParse(params);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setFormError({
        field: issue?.path[0]?.toString(),
        message: issue?.message ?? "Check your settings.",
      });
      return;
    }
    void run(opId, params);
  };

  const downloadName =
    state.status === "done"
      ? stemValue.trim()
        ? `${stemValue.replace(UNSAFE, "_").trim().slice(0, 120)}.${extensionFor(state.result.format)}`
        : state.result.filename
      : "";

  const remember = inline?.result;
  useEffect(() => {
    if (remember && state.status === "done") {
      remember([
        new File([state.result.bytes], downloadName, {
          type: state.result.mime,
        }),
      ]);
    }
  }, [state, remember, downloadName]);

  const continueWith = (next?: OperationId) => {
    if (state.status !== "done") return;
    const file = new File([state.result.bytes], downloadName, {
      type: state.result.mime,
    });
    if (inline) return inline.use([file], next);
    const item: QueueItem = {
      id: nextId(),
      file,
      info: { ok: true, label: state.result.format.toUpperCase() },
    };
    setQueue((q) => [...q, item]);
    setActiveId(item.id);
    if (next) setChosen(next);
    setFormError(null);
    void selectFile(file);
  };

  const queueBar =
    queue.length > 1 ? (
      <FileQueue
        items={queue}
        activeId={activeId}
        disabled={busy}
        onSelect={selectItem}
        onRemove={removeItem}
        onAdd={() => addInputRef.current?.click()}
      />
    ) : null;

  if (command)
    return (
      <Assistant
        prompt={command}
        initial={(docItems ?? queue).map((i) => i.file)}
        leave={() => setCommand("")}
      />
    );
  return (
    <section
      id={inline ? undefined : "workbench"}
      aria-label="File workspace"
      className="scroll-mt-24"
    >
      <input
        ref={addInputRef}
        type="file"
        multiple
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onChange={(e) => {
          ingestFiles(Array.from(e.currentTarget.files ?? []), "add");
          e.currentTarget.value = "";
        }}
      />

      {!inline && (docItems || queue.length > 0) && (
        <div className="workspace-command">
          <CommandBar run={(_, t) => setCommand(t)} />
        </div>
      )}
      {docItems ? (
        <DocWorkbench
          items={docItems}
          onItems={onDocItems}
          initialOp={docStartOp}
          onAddFiles={() => addInputRef.current?.click()}
          onStartOver={resetAll}
        />
      ) : state.status === "idle" || state.status === "detecting" ? (
        <div className="flex flex-col gap-3">
          {queueBar}
          {state.status === "idle" && state.rejection && (
            <UnsupportedNotice
              name={state.rejectedName ?? "This file"}
              code={state.rejection.code}
              message={state.rejection.message}
              kind={state.rejection.details?.kind as FileKind | undefined}
            />
          )}
          {inline ? (
            <p role="status">Reading image...</p>
          ) : (
            <UniversalDropzone
              busy={state.status === "detecting"}
              {...(dropTitle ? { title: dropTitle } : {})}
              {...(dropHint ? { hint: dropHint } : {})}
            />
          )}
          {!inline && !queue.length && (
            <CommandBar run={(_, t) => setCommand(t)} />
          )}
        </div>
      ) : (
        <div className="flex animate-fade flex-col gap-3">
          {queueBar}
          <div className="image-workbench grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_400px]">
            <div className="min-w-0 rounded-2xl border border-line bg-surface p-3 sm:p-4">
              {state.status === "done" ? (
                <div className="flex flex-col gap-2">
                  <CompareSlider
                    info={
                      state.file.size.toLocaleString() +
                      " bytes to " +
                      state.result.bytes.byteLength.toLocaleString() +
                      " bytes (" +
                      Math.abs(
                        (1 - state.result.bytes.byteLength / state.file.size) *
                          100,
                      ).toFixed(1) +
                      "% " +
                      (state.result.bytes.byteLength <= state.file.size
                        ? "reduction"
                        : "increase") +
                      ")"
                    }
                    before={state.previewUrl}
                    after={state.resultUrl}
                    beforeLabel={`Original: ${state.detected.name}`}
                    afterLabel={`Result: ${downloadName}`}
                  />
                  <p className="text-center text-xs text-muted">
                    Drag the handle, or use the arrow keys, to compare the
                    original with the result.
                  </p>
                </div>
              ) : (
                <>
                  <FilePreview
                    detected={state.detected}
                    previewUrl={state.previewUrl}
                    actions={
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={
                            inline?.add ?? (() => addInputRef.current?.click())
                          }
                          className="inline-flex h-9 items-center gap-1 rounded-lg border border-line-strong px-3 text-sm font-medium text-ink-soft transition-colors hover:border-ink/40 hover:text-ink disabled:opacity-50"
                        >
                          <PlusIcon size={16} /> Add files
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={resetAll}
                          className="inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium text-muted transition-colors hover:bg-paper hover:text-ink disabled:opacity-50"
                        >
                          Start over
                        </button>
                      </div>
                    }
                  />
                  {compressing && compressOutput && (
                    <CompressPreview
                      estimate={estimate}
                      output={compressOutput}
                    />
                  )}
                </>
              )}
            </div>

            <div className="min-w-0 rounded-2xl border border-line bg-surface p-4 sm:p-5 lg:sticky lg:top-20">
              {state.status === "done" ? (
                <DownloadResult
                  result={state.result}
                  url={state.resultUrl}
                  downloadName={downloadName}
                  operation={opId}
                  onAdjust={() => {
                    inline?.clearResult();
                    backToSettings();
                  }}
                  onContinue={continueWith}
                  onNew={resetAll}
                />
              ) : (
                <form
                  onSubmit={submit}
                  noValidate
                  className="flex flex-col gap-5"
                >
                  {!inline && (
                    <details className="disclosure" open={!compressing}>
                      <summary className="text-sm font-medium">
                        Change tool
                      </summary>
                      <OperationSelector
                        format={state.detected.format}
                        active={opId}
                        disabled={state.status === "processing"}
                        onPick={pickOp}
                        onDocOp={(id) => {
                          const files = queue.length
                            ? queue.map((q) => q.file)
                            : [];
                          reset();
                          setQueue([]);
                          setActiveId(null);
                          setDocStartOp(id);
                          live.current.doc = true;
                          setDocItems(toDocItems(files));
                        }}
                      />
                    </details>
                  )}
                  {!inline && <hr className="border-line" />}

                  {state.status === "ready" && state.notice && (
                    <p
                      role="status"
                      data-testid="notice"
                      className="rounded-lg bg-paper px-3 py-2.5 text-sm text-ink-soft"
                    >
                      {state.notice}
                    </p>
                  )}
                  {state.status === "failed" && (
                    <div
                      role="alert"
                      data-testid="job-error"
                      data-code={state.error.code}
                      className="flex gap-2.5 rounded-lg bg-bad-soft p-3 text-sm leading-relaxed text-bad"
                    >
                      <AlertIcon size={18} className="mt-0.5 shrink-0" />
                      <p>{state.error.message}</p>
                    </div>
                  )}
                  {formError && (
                    <p
                      role="alert"
                      data-testid="form-error"
                      className="flex gap-2 rounded-lg bg-bad-soft px-3 py-2.5 text-sm text-bad"
                    >
                      <AlertIcon size={18} className="mt-px shrink-0" />
                      {formError.message}
                    </p>
                  )}

                  {state.status === "processing" ? (
                    <div className="flex flex-col gap-4">
                      <p className="truncate text-lg font-bold tracking-tight text-ink">
                        Working on {state.detected.name}…
                      </p>
                      <ProcessingProgress
                        stage={state.progress.stage}
                        message={state.progress.message}
                        onCancel={cancel}
                      />
                    </div>
                  ) : (
                    <ConfigurationPanel
                      op={op}
                      detected={state.detected}
                      values={values}
                      onPatch={onPatch}
                      errorField={formError?.field}
                      disabled={false}
                      preset={presetValue}
                      onPreset={(p) => setPreset({ key: formKey, value: p })}
                      unit={unit}
                      onUnit={setUnit}
                      fileStem={stemValue}
                      onFileStem={(v) => setStem({ key: fileKey, value: v })}
                      compressControls={
                        compressOutput ? (
                          <ImageCompressControls
                            detected={state.detected}
                            values={values}
                            onPatch={onPatch}
                            output={compressOutput}
                            estimate={estimate}
                            unit={unit}
                            onUnit={setUnit}
                            errorField={formError?.field}
                          />
                        ) : undefined
                      }
                    />
                  )}
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function UnsupportedNotice({
  name,
  code,
  message,
  kind,
}: {
  name: string;
  code: string;
  message: string;
  kind: FileKind | undefined;
}) {
  const cat =
    code === "UNSUPPORTED_FORMAT" ? categoryForFile(kind, name) : null;
  const tools = cat
    ? AVAILABLE_TOOLS.filter((t) => t.category === cat).slice(0, 6)
    : [];
  return (
    <div
      role="alert"
      data-testid="rejection"
      data-code={code}
      className="rounded-2xl border border-bad/25 bg-bad-soft p-4 text-sm"
    >
      <p className="flex gap-2 font-semibold text-bad">
        <AlertIcon size={18} className="mt-px shrink-0" />
        <span className="min-w-0 break-all">{name}</span>
      </p>
      <p className="mt-1 pl-[26px] leading-relaxed text-ink-soft">{message}</p>
      {cat && tools.length > 0 && (
        <p className="mt-2 pl-[26px] leading-relaxed text-ink-soft">
          This tool works with JPG, PNG and WebP images. For{" "}
          {categoryLabel(cat)} files, try{" "}
          {tools.map((t, i) => (
            <span key={t.slug}>
              {i > 0 && ", "}
              <Link
                href={`/tools/${t.slug}`}
                className="font-medium text-ember-text underline-offset-4 hover:underline"
              >
                {t.name}
              </Link>
            </span>
          ))}
          .
        </p>
      )}
    </div>
  );
}
