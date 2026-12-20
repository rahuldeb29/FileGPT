"use client";
import { useState, useEffect, useRef } from "react";
import { HomeWorkspace } from "./HomeWorkspace";
import { CommandBar } from "./CommandBar";
import { storeWorkflows, useSavedWorkflows } from "./WorkflowPicker";
import { DocumentOrganizer } from "./organizer/DocumentOrganizer";
import { setIngestHandler } from "@/lib/ingest";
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
  const replace = (next: File[]) => setHistory([...history.slice(0, at), next]);
  const [sessions, archive] = useState<{ files: File[]; commands: string[] }[]>(
    [],
  );
  const [sessionId, switchSession] = useState(0);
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
  const organizer = kind && at === 0;
  const items = files.map((file, i) => ({ id: String(i), file }));
  // Files dropped on the empty page or the organizer join this workspace. Afterwards the file
  // workspace takes them in itself.
  const gathering = !files.length || !!organizer;
  useEffect(
    () =>
      gathering
        ? setIngestHandler((added) =>
            setHistory((h) => [...h.slice(0, at), [...h[at], ...added]]),
          )
        : undefined,
    [at, gathering],
  );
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
  const loose = !!files.length && !organizer;
  if (loose)
    return (
      <>
        <HomeWorkspace
          key={sessionId + ":" + at}
          initialFiles={files}
          instruction={[command, set]}
          made={at > 0}
          fallbackUndo={at > 0 ? () => go(at - 1) : undefined}
          saveCommand={saveCommand}
          recordCommand={remember}
          reset={leave ?? reset}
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
        {organizer ? (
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
          <CommandBar
            emptyDropzone
            add={() => picker.current?.click()}
            draft={[command, set]}
            save={saveCommand}
            run={() => {
              throw Error("Attach files to run this instruction.");
            }}
          />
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
