"use client";
import { useState, useEffect } from "react";
import { HomeWorkspace } from "./HomeWorkspace";
import { CommandBar } from "./CommandBar";
import { ImageStage } from "./ImageStage";
import { DocumentOrganizer } from "./organizer/DocumentOrganizer";
import { setIngestHandler } from "@/lib/ingest";
import { UniversalDropzone } from "./UniversalDropzone";
import { formatBytes } from "@/core/limits";
import { execute } from "@/lib/assistant";
import { DocumentPreview } from "./DocumentPreview";
import { detectDoc } from "@/lib/detectDoc";
import type { DocItem } from "./DocWorkbench";
function Results({ files }: { files: File[] }) {
  const [items, load] = useState<DocItem[]>([]);
  useEffect(() => {
    let live = true;
    void Promise.all(
      files.map(async (file, i) => {
        const d = await detectDoc(file);
        return {
          file,
          id: String(i),
          ...(d.ok ? { kind: d.kind, bytes: d.bytes } : {}),
        };
      }),
    ).then((v) => {
      if (live) load(v);
    });
    return () => {
      live = false;
    };
  }, [files]);
  return <DocumentPreview items={items} />;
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
    [recent, record] = useState<string[]>([]),
    [saved, save] = useState<string[]>([]);
  const files = history[at];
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
  useEffect(() => {
    try {
      const list = JSON.parse(localStorage.getItem("forge.commands") || "[]");
      if (Array.isArray(list))
        queueMicrotask(() => save(list.filter((v) => typeof v === "string")));
    } catch {}
  }, []);
  useEffect(
    () =>
      composition
        ? undefined
        : setIngestHandler((added) => {
            setHistory((h) => [...h.slice(0, at), [...h[at], ...added]]);
          }),
    [at, composition],
  );
  const reset = () => {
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
    save(next);
    localStorage.setItem("forge.commands", JSON.stringify(next));
  };
  const remember = (t: string) =>
    record((r) => [t, ...r.filter((v) => v !== t)].slice(0, 6));
  const kind =
    files.length && files.every((f) => /\.pptx$/i.test(f.name))
      ? "pptx"
      : files.length && files.every((f) => /\.pdf$/i.test(f.name))
        ? "pdf"
        : null;
  const images = files.every((f) => /\.(jpg|jpeg|png|webp)$/i.test(f.name));
  const items = files.map((file, n) => ({ file, id: String(n) }));
  const organizer = kind && at === 0;
  const sidebar = (
    <aside className="min-w-0 space-y-3 rounded-2xl border border-line bg-surface p-4 text-sm">
      <div className="flex justify-between font-semibold">
        {organizer ? "Workspace" : "Files"}{" "}
        <button className="text-ember" onClick={leave ?? reset}>
          {leave ? "Back" : "Start over"}
        </button>
      </div>
      {!organizer && (
        <>
          {files.map((f, n) => (
            <p className="truncate" key={n}>
              {f.name}
            </p>
          ))}
          <label className="block cursor-pointer rounded-lg border border-line p-2 text-center">
            + Add files
            <input
              type="file"
              multiple
              className="sr-only"
              onChange={(e) => {
                const list = Array.from(e.target.files ?? []);
                if (list.length)
                  setHistory([...history.slice(0, at), [...files, ...list]]);
                e.target.value = "";
              }}
            />
          </label>
        </>
      )}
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
    <div
      className={
        organizer
          ? "min-w-0"
          : "grid min-w-0 gap-4 lg:grid-cols-[210px_minmax(0,1fr)]"
      }
    >
      {!organizer && sidebar}
      <section key={sessionId} className="min-w-0">
        {!files.length && <UniversalDropzone busy={false} />}
        {!organizer && (
          <div className="flex flex-wrap gap-2">
            {files.map((f, i) => (
              <span
                className="max-w-full truncate rounded-full border border-line bg-surface px-3 py-1 text-xs"
                key={i}
              >
                {f.name}
              </span>
            ))}
          </div>
        )}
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
              files={files.map((f) => f.name)}
              key={command}
              initial={command}
              save={saveCommand}
              suggestions={
                images
                  ? [
                      "Convert all images to WebP",
                      "Compress each image below 50 KB",
                      "Remove the backgrounds from all images",
                    ]
                  : ["Merge these files", "Remove metadata and create a ZIP"]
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
                const ref = plan.some(
                  (p) => p.op === "place" || p.op === "scope",
                )
                  ? null
                  : t.match(
                      /@([^\s]+)|\b(first|second|last) (?:file|presentation|pdf)\b/i,
                    );
                const selected = ref
                  ? ref[1]
                    ? files.filter(
                        (f) => f.name.toLowerCase() === ref[1].toLowerCase(),
                      )
                    : files
                        .slice(
                          ref[2].toLowerCase() === "last"
                            ? -1
                            : ref[2].toLowerCase() === "second"
                              ? 1
                              : 0,
                        )
                        .slice(0, 1)
                  : files;
                if (ref && selected.length !== 1)
                  throw Error("Specify one attached file.");
                const output = await execute(selected, plan);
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
            {!!files.length && (
              <div className="flex flex-wrap gap-3 text-sm">
                {at > 0 && summary && <span role="status">{summary}</span>}
                <button
                  disabled={!at}
                  className="disabled:opacity-40"
                  onClick={() => go(at - 1)}
                >
                  Undo
                </button>
                <button
                  disabled={at === history.length - 1}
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
            {!!files.length && !images && <Results key={at} files={files} />}
          </>
        )}
      </section>
    </div>
  );
}
