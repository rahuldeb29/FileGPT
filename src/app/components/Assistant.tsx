"use client";
import { useState, useEffect, useRef } from "react";
import { HomeWorkspace, inspect, type Entry } from "./HomeWorkspace";
import { CommandBar } from "./CommandBar";
import { storeWorkflows, useSavedWorkflows } from "./WorkflowPicker";
import { ProcessingStatus } from "./ProcessingStatus";
import { ImageStage } from "./ImageStage";
import { DocumentOrganizer } from "./organizer/DocumentOrganizer";
import { setIngestHandler } from "@/lib/ingest";
import { Attachments } from "./Attachments";
import { formatBytes } from "@/core/limits";
import { execute } from "@/lib/assistant";
import { DocumentPreview } from "./DocumentPreview";
function useAttachments(files: File[], enabled: boolean) {
  const [items, load] = useState<Entry[]>([]);
  useEffect(() => {
    if (!enabled || !files.length) return;
    let live = true;
    void Promise.all(
      files.map((file, i) => inspect({ file, id: String(i) })),
    ).then((entries) => {
      if (live) load(entries);
    });
    return () => {
      live = false;
    };
  }, [files, enabled]);
  return files.map((file, i) =>
    items[i]?.file === file ? items[i] : { id: String(i), file },
  );
}
function Download({ file }: { file: File }) {
  const [url, set] = useState("");
  useEffect(() => {
    const u = URL.createObjectURL(file);
    const frame = requestAnimationFrame(() => set(u));
    return () => {
      URL.revokeObjectURL(u);
      cancelAnimationFrame(frame);
    };
  }, [file]);
  return (
    <a
      className="inline-block rounded-lg bg-ember px-4 py-2 text-sm text-white"
      href={url}
      data-testid="assistant-download"
      download={file.name}
    >
      Download {file.name} · {formatBytes(file.size)}
    </a>
  );
}
export function Assistant({
  initial = [],
  prompt = "",
  leave,
}: {
  initial?: File[];
  prompt?: string;
  leave?: () => void;
}) {
  const [history, setHistory] = useState<File[][]>([initial]),
    [at, go] = useState(0),
    [command, set] = useState(prompt),
    [recent, record] = useState<string[]>([]);
  const saved = useSavedWorkflows();
  const files = history[at];
  const picker = useRef<HTMLInputElement>(null);
  const [job, working] = useState<AbortController>();
  const [activity, updateActivity] = useState("");
  const [excluded, omit] = useState<File[]>([]);
  useEffect(() => () => job?.abort(), [job]);
  const replace = (next: File[]) => {
    job?.abort();
    setHistory([...history.slice(0, at), next]);
  };
  const composition =
    files.length > 1 &&
    files.some((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name)) &&
    files.some(
      (f) => /^image\//.test(f.type) || /\.(?:jpe?g|png|webp)$/i.test(f.name),
    );
  const [summary, describe] = useState("");
  const [sessions, archive] = useState<{ files: File[]; commands: string[] }[]>(
    [],
  );
  const [sessionId, switchSession] = useState(0);
  useEffect(
    () =>
      composition
        ? undefined
        : setIngestHandler((added) => {
            job?.abort();
            setHistory((h) => [...h.slice(0, at), [...h[at], ...added]]);
          }),
    [at, composition, job],
  );
  const reset = () => {
    job?.abort();
    omit([]);
    if (files.length)
      archive((previous) =>
        [{ files, commands: recent }, ...previous].slice(0, 4),
      );
    switchSession((n) => n + 1);
    record([]);
    setHistory([[]]);
    go(0);
    set("");
  };
  const push = (next: File[]) => {
    const h = [...history.slice(0, at + 1), next].slice(-12);
    setHistory(h);
    go(h.length - 1);
    set("");
  };
  const saveCommand = (t: string) => {
    const next = [t, ...saved.filter((v) => v !== t)].slice(0, 12);
    storeWorkflows(next);
  };
  const remember = (t: string) =>
    record((r) => [t, ...r.filter((v) => v !== t)].slice(0, 6));
  const kind =
    files.length && files.every((f) => /\.pptx$/i.test(f.name))
      ? "pptx"
      : files.length && files.every((f) => /\.pdf$/i.test(f.name))
        ? "pdf"
        : null;
  const images =
    files.length > 0 &&
    files.every((f) => /\.(jpg|jpeg|png|webp)$/i.test(f.name));
  const organizer = kind && at === 0;
  const items = useAttachments(files, !organizer && !composition);
  const selectedFiles = files.filter((file) => !excluded.includes(file));
  const sidebar = (
    <aside className="min-w-0 space-y-3 rounded-2xl border border-line bg-surface p-4 text-sm">
      <div className="flex justify-between font-semibold">
        Workspace{" "}
        <button className="text-ember" onClick={leave ?? reset}>
          {leave ? "Back" : "Start over"}
        </button>
      </div>
      <details open={!!sessions.length}>
        <summary className="cursor-pointer font-medium">
          Recent sessions
        </summary>
        <p className="mt-1 text-xs text-muted">
          Files and commands kept until you leave this workspace.
        </p>
        {sessions.map((s, i) => (
          <button
            className="mt-2 block w-full truncate text-left text-xs text-muted"
            key={i}
            onClick={() => {
              archive(
                [
                  ...(files.length ? [{ files, commands: recent }] : []),
                  ...sessions.filter((v) => v !== s),
                ].slice(0, 4),
              );
              switchSession((n) => n + 1);
              setHistory([s.files]);
              go(0);
              record(s.commands);
              set("");
            }}
          >
            {s.files.length} · {s.files[0].name}
          </button>
        ))}
      </details>
      {(
        [
          ["Recent commands", recent],
          ["Saved workflows", saved],
        ] as const
      ).map(([title, list]) => (
        <details key={title} open={!!list.length}>
          <summary className="cursor-pointer font-medium">{title}</summary>
          {list.length ? (
            list.map((t) => (
              <button
                className="mt-2 block text-left text-xs text-muted"
                key={t}
                onClick={() => set(t)}
              >
                {t}
              </button>
            ))
          ) : (
            <p className="text-xs text-muted">No commands yet</p>
          )}
        </details>
      ))}
    </aside>
  );
  if (composition)
    return (
      <>
        <HomeWorkspace
          initialFiles={files}
          initialCommand={command}
          saveCommand={saveCommand}
          reset={leave ?? reset}
          key={sessionId}
        />
        <details className="mt-4">
          <summary>Workflows and recent sessions</summary>
          {sidebar}
        </details>
      </>
    );
  return (
    <div className="min-w-0">
      <section key={sessionId} className="min-w-0">
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          data-testid="file-input"
          onChange={(e) => {
            const added = Array.from(e.currentTarget.files ?? []);
            if (added.length) replace([...files, ...added]);
            e.currentTarget.value = "";
          }}
        />
        {kind && at === 0 ? (
          <DocumentOrganizer
            sidebar={sidebar}
            key={kind}
            kind={kind}
            files={items}
            toolName="Assistant"
            suffix="merged"
            command={command}
            saveCommand={saveCommand}
            recordCommand={remember}
            onLeave={leave ?? reset}
            onStartOver={reset}
            onUseResults={push}
          />
        ) : (
          <>
            <CommandBar
              emptyDropzone={!files.length}
              add={() => picker.current?.click()}
              stop={
                job
                  ? () => {
                      job.abort();
                      working(undefined);
                    }
                  : undefined
              }
              files={selectedFiles.map((f) => f.name)}
              attachments={
                files.length > 0 && (
                  <Attachments
                    selection={{
                      items,
                      ids: items
                        .filter((entry) => !excluded.includes(entry.file))
                        .map((entry) => entry.id),
                    }}
                    startOver={leave ?? reset}
                    remove={(id) =>
                      replace(files.filter((_, i) => String(i) !== id))
                    }
                    change={(selection) => {
                      omit(
                        selection.items
                          .filter((item) => !selection.ids.includes(item.id))
                          .map((item) => item.file),
                      );
                      if (selection.items !== items)
                        replace(selection.items.map((item) => item.file));
                    }}
                  />
                )
              }
              draft={[command, set]}
              save={saveCommand}
              suggestions={
                !files.length
                  ? []
                  : images
                    ? [
                        "Convert all images to WebP",
                        "Compress each image below 50 KB",
                        "Remove the backgrounds from all images",
                      ]
                    : [
                        ...(selectedFiles.length > 1 &&
                        selectedFiles.every(
                          (file) =>
                            /\.(docx|xlsx)$/i.test(file.name) &&
                            file.name.split(".").pop()?.toLowerCase() ===
                              selectedFiles[0].name
                                .split(".")
                                .pop()
                                ?.toLowerCase(),
                        )
                          ? ["Merge these files"]
                          : []),
                        "Create a ZIP",
                      ]
              }
              run={async (plan, t) => {
                if (!files.length) {
                  set(t);
                  throw Error("Attach files to run this plan.");
                }
                if (plan.length === 1 && plan[0].op === "undo")
                  return go(Math.max(0, at - 1));
                if (plan.length === 1 && plan[0].op === "redo")
                  return go(Math.min(history.length - 1, at + 1));
                if (!selectedFiles.length)
                  throw Error("Select at least one attachment.");
                const ref = plan.some(
                  (p) => p.op === "place" || p.op === "scope",
                )
                  ? null
                  : t.match(
                      /@([^\s]+)|\b(first|second|last) (?:file|presentation|pdf)\b/i,
                    );
                const selected = ref
                  ? ref[1]
                    ? selectedFiles.filter(
                        (f) => f.name.toLowerCase() === ref[1].toLowerCase(),
                      )
                    : selectedFiles
                        .slice(
                          ref[2].toLowerCase() === "last"
                            ? -1
                            : ref[2].toLowerCase() === "second"
                              ? 1
                              : 0,
                        )
                        .slice(0, 1)
                  : selectedFiles;
                if (ref && selected.length !== 1)
                  throw Error("Specify one attached file.");
                const controller = new AbortController();
                updateActivity("Preparing your files…");
                working(controller);
                let output: File[];
                try {
                  output = await execute(
                    selected,
                    plan,
                    controller.signal,
                    (event) => {
                      if (controller.signal.aborted) return;
                      if (event.type === "progress")
                        updateActivity(event.message);
                      if (event.type === "step")
                        updateActivity(
                          "Processing step " + (event.index + 1) + "…",
                        );
                    },
                  );
                  if (controller.signal.aborted) return;
                } finally {
                  working((current) =>
                    current === controller ? undefined : current,
                  );
                }
                describe(
                  plan.map((p) => p.op).join(" → ") +
                    " · " +
                    selected.length +
                    " input(s) → " +
                    output.length +
                    " output(s) · " +
                    formatBytes(output.reduce((sum, f) => sum + f.size, 0)),
                );
                push(output);
                remember(t);
              }}
            />
            {job && <ProcessingStatus label={activity} />}
            {!!files.length && (
              <div className="flex flex-wrap gap-3 text-sm">
                {at > 0 && summary && <span role="status">{summary}</span>}
                <button
                  disabled={!at || !!job}
                  className="disabled:opacity-40"
                  onClick={() => go(at - 1)}
                >
                  Undo
                </button>
                <button
                  disabled={at === history.length - 1 || !!job}
                  className="disabled:opacity-40"
                  onClick={() => go(at + 1)}
                >
                  Redo
                </button>
                {at > 0 &&
                  files.map((file, i) => <Download key={i} file={file} />)}
              </div>
            )}
            {!!files.length && images && <ImageStage items={items} />}
            {!!files.length && !images && (
              <DocumentPreview key={at} items={items} />
            )}
          </>
        )}
      </section>
      {!organizer && (
        <details className="mt-5">
          <summary>Workflows and recent sessions</summary>
          {sidebar}
        </details>
      )}
    </div>
  );
}
