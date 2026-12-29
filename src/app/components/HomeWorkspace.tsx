"use client";
import { download } from "@/lib/download";

import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { onNewWorkspace } from "@/lib/sidebar";
import { isImageFormat, type DetectedFile } from "@/core/contracts/file";
import type { OperationId } from "@/core/contracts/operation";
import { detectBlob } from "@/core/detect/detect";
import { opsForFiles, docOp } from "@/core/docs/ops";
import { countLabel, formatBytes, LIMITS } from "@/core/limits";
import type { ParamValues } from "@/core/registry/defaults";
import { rememberTool } from "@/lib/toolHistory";
import { registry } from "@/core/registry/registry";
import type { Outcome, WorkflowEvent } from "@/lib/assistant";
import { COLORS } from "@/core/language/lexicon";
import { lex } from "@/core/language/tokens";
import type { Context } from "@/core/language/interpret";
import {
  archiveVersion,
  originalUpload,
  RESULT_HISTORY_LIMIT,
  restoreVersion,
  WorkspaceBytes,
  type Memory,
  type Version,
} from "./workspaceHistory";
import { started, type Job } from "@/core/lifecycle";
import type { Plan } from "@/core/plan";
import type { Artifact } from "@/core/workflow";
import { WorkflowFailure } from "@/lib/workflowFailure";
import { detectDoc } from "@/lib/detectDoc";
import { ingestFiles, setIngestHandler } from "@/lib/ingest";
import { toolForDocOp, toolForOperation } from "../catalog";
import type { DocItem } from "./DocWorkbench";
import type { InlineWorkspace } from "./Workbench";
import { FilePreview } from "./FilePreview";
import { CommandBar, type Ready } from "./CommandBar";
import type { MentionDraft } from "./mentionDraft";
import { warmPages } from "@/lib/warm";
import { JobCard } from "./JobCard";
import { ToolIcon } from "./ToolIcon";
import { Attachments } from "./Attachments";

const promptExamples = [
  "Make this PDF smaller than 1 MB",
  "Combine these PDFs",
  "Resize this to 800 px wide",
  "Remove the background",
  "Convert this PDF to PNG",
];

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
  /** Slides or sheets. `pages` is for PDFs only. */
  count?: number;
  /** Stays the same while edits replace the file. `id` changes with every version. */
  artifact?: string;
  aliases?: readonly string[];
  group?: string;
  made?: boolean;
  /** Original input shared by all one-to-one results of this artifact. */
  upload?: Entry;
};
export type Selection = {
  items: readonly Entry[];
  ids: string[];
  /** The person chose these files, so the others are left out on purpose. */
  manual?: boolean;
};
const blank: Memory = { focus: [], placed: [] };
let sequence = 0;
/** Orders edits across workspaces, so undo always takes back the latest one. */
export const nextStamp = () => ++sequence;
const entries = (files: File[]): Entry[] =>
  files.map((file) => {
    const id = "home-" + ++sequence;
    return { file, id, artifact: id };
  });
export const artifactId = (item: Entry) => item.artifact ?? item.id;
export const describe = (item: Entry, color?: string): Artifact => ({
  id: artifactId(item),
  name: item.file.name,
  kind: item.kind!,
  bytes: item.file.size,
  ...(item.aliases ? { aliases: item.aliases } : {}),
  ...((item.pages ?? item.count) ? { pages: item.pages ?? item.count } : {}),
  ...(item.pixel ? { width: item.pixel.width, height: item.pixel.height } : {}),
  ...(color ? { color } : {}),
  ...(item.group ? { group: item.group } : {}),
  ...(item.made ? { made: true } : {}),
});
const usable = (item: Entry) => !!item.kind && !!item.bytes && !item.error;
/** An edited version of a workspace file that a live workspace holds. */
export interface Edited {
  readonly artifact: string;
  readonly file: File;
}
const empty: Selection = { items: [], ids: [] };
const priority = [
  "pdf-merge",
  "pptx-merge",
  "compress-target",
  "resize",
  "convert-webp",
  "image-background",
  "image-crop",
  "images-to-pdf",
  "convert-jpeg",
  "image-remove-metadata",
  "pdf-compress",
  "pdf-edit",
  "pdf-to-word",
  "pdf-organize",
  "pdf-extract-pages",
  "pdf-split",
  "pdf-protect",
  "pdf-ocr",
  "pptx-compress",
  "pptx-to-pdf",
  "pptx-extract-images",
];
/** Suggestions shown before "More", which has to hide at least three to be worth a press. */
const FEW = 5;
const HIDDEN = 3;
const rank = (id: string) =>
  priority.includes(id) ? priority.indexOf(id) : id === "zip-create" ? 100 : 90;
const action =
  "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium hover:border-line-strong disabled:opacity-40";
export async function inspect(item: Entry): Promise<Entry> {
  if (/\.pdf$/i.test(item.file.name)) warmPages();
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
    if (d.kind === "pptx" || d.kind === "xlsx") {
      const { countPages } = await import("@/lib/measure");
      return { ...base, count: await countPages(d.kind, d.bytes) };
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
/** The compression that overshot never gets a tick, even though it produced a file. */
function missedStep(steps: Job["steps"]): Job["steps"] {
  const open = steps.findIndex((s) => !s.done);
  const at = (open < 0 ? steps.length : open) - 1;
  return steps.map((s, i) =>
    i === Math.max(at, 0) ? { ...s, done: false, missed: true } : s,
  );
}

export function HomeWorkspace({
  initialFiles,
  initialCommand,
  saveCommand,
  recordCommand,
  reset,
  made = false,
  fallbackUndo,
  instruction,
}: {
  initialFiles?: File[];
  initialCommand?: string;
  saveCommand?: (text: string) => void;
  recordCommand?: (text: string) => void;
  reset?: () => void;
  /** The initial files are results of an earlier step, so they can be downloaded at once. */
  made?: boolean;
  /** The instruction field, when something outside this workspace fills it in too. */
  instruction?: [string, React.Dispatch<React.SetStateAction<string>>];
  /** Where undo goes once this workspace has nothing left to undo. */
  fallbackUndo?: () => void;
} = {}) {
  const [selection, select] = useState<Selection>(() => {
    const items = entries(initialFiles ?? []).map((i) => ({ ...i, made }));
    return { items, ids: items.map((i) => i.id) };
  });
  const [memory, know] = useState<Memory>(blank);
  const [job, track] = useState<Job>();
  const [colors, paint] = useState<ReadonlyMap<File, string | undefined>>(
    () => new Map(),
  );
  const [past, history] = useState<Version[]>([]);
  const [future, redo] = useState<Version[]>([]);
  const [tool, open] = useState("");
  const [allActions, showAll] = useState(false);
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
  const observe = (id: number) => (e: WorkflowEvent) => {
    if (id !== generation.current) return;
    track((now) => {
      if (!now) return now;
      if (e.type === "started")
        return {
          ...now,
          phase: "preparing",
          steps: e.labels.map((label) => ({ label, done: false })),
        };
      if (e.type === "step")
        return { ...now, phase: "processing", detail: undefined };
      if (e.type === "progress")
        return { ...now, phase: "processing", detail: e.message };
      if (e.type === "validating")
        return { ...now, phase: "validating", detail: undefined };
      return {
        ...now,
        steps: now.steps.map((s, i) => ({ ...s, done: i < e.through })),
      };
    });
  };
  const cancel = useCallback(() => {
    if (request.current)
      track((now) => now && { ...now, phase: "cancelled", detail: undefined });
    generation.current++;
    request.current?.abort();
    request.current = null;
    working(false);
  }, []);
  useEffect(
    () => () => {
      generation.current++;
      request.current?.abort();
    },
    [],
  );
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
  const scroll = () =>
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
    scroll();
  }, []);
  const add = useCallback(
    (files: File[]) => {
      cancel();
      remember([]);
      const next = entries(files);
      select((s) => ({
        items: [...s.items, ...next],
        ids: [...s.ids, ...next.map((i) => i.id)],
        manual: s.manual,
      }));
      track(undefined);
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
      const pool = new WorkspaceBytes();
      for (const entry of items) pool.share(entry);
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
        completed.push(pool.share(entry));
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
  const local = useState(initialCommand ?? "");
  const draft = instruction ?? local;
  // Keep identity bindings across switches between the standard and live composers.
  const references = useState<MentionDraft>({ text: "", mentions: [] });
  const startOver = () => {
    references[1]({ text: "", mentions: [] });
    draft[1]("");
    cancel();
    reset?.();
    select(empty);
    history([]);
    redo([]);
    know(blank);
    track(undefined);
    remember([]);
    retain([]);
    record([]);
    store([]);
    cache.current.clear();
    back();
  };
  const fresh = useRef<HTMLDialogElement>(null);
  const startNew = useEffectEvent(() => {
    if (items.length) fresh.current?.showModal();
    else startOver();
  });
  useEffect(() => onNewWorkspace(() => startNew()), []);
  const change = (s: Selection) => {
    cancel();
    select(s);
    back();
  };
  const travel = async (undo: boolean) => {
    const stack = undo ? past : future;
    const target = stack.at(-1);
    if (!target && undo && fallbackUndo) return fallbackUndo();
    if (!target)
      throw Error(undo ? "Nothing to undo yet." : "Nothing to redo yet.");
    cancel();
    const id = generation.current;
    let last;
    try {
      last = await restoreVersion(
        target,
        [...items, ...(memory.base ?? [])],
        () => id !== generation.current,
      );
    } catch {
      if (id === generation.current)
        report("Couldn’t restore that result. Your files are unchanged.");
      return;
    }
    if (!last || id !== generation.current) return;
    const current = archiveVersion({
      selection,
      memory,
      label: last.label,
      stamp: last.stamp,
    });
    (undo ? history : redo)(stack.slice(0, -1));
    (undo ? redo : history)((h) => [...h, current]);
    know(last.memory);
    change(last.selection);
    track(undefined);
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
    const chosen = choices.find((c) => c.id === id);
    if (chosen) rememberTool(chosen.tool.slug);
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
    scroll();
  }
  const continueWith = (files: File[], next?: OperationId, replaced = ids) => {
    if (!files.length) return;
    const previous = archiveVersion({
      selection,
      memory,
      label: tool || "Assistant",
      stamp: nextStamp(),
    });
    history((h) => [...h, previous].slice(-RESULT_HISTORY_LIMIT));
    redo([]);
    const before = items.filter((i) => replaced.includes(i.id));
    const made = entries(files).map((entry) => {
      // One file in, one file out: it is a new version of the same file.
      const same =
        files.length === 1 && before.length === 1 ? before[0] : undefined;
      return {
        ...entry,
        made: true,
        ...(same
          ? {
              artifact: artifactId(same),
              upload: originalUpload(same),
              aliases: [...(same.aliases ?? []), same.file.name],
            }
          : {}),
      };
    });
    know({ focus: made.map(artifactId), placed: [] });
    track(undefined);
    change({
      items: [...items.filter((i) => !replaced.includes(i.id)), ...made],
      ids: made.map((i) => i.id),
    });
    remember([]);
    if (next) pick(next, made);
  };
  /* ---------------------------------------------------------- instructions */

  const workspace = items.filter(usable);
  // Keep generated-only entries marked as made for the language resolver.
  const originals = workspace.map((item) => originalUpload(item) ?? item);
  const contextWith = (seen: ReadonlyMap<File, string | undefined>) => ({
    files: workspace.map((i) => describe(i, seen.get(i.file))),
    originals: originals.map((i) => describe(i, seen.get(i.file))),
    focus: memory.focus.length ? memory.focus : ready.map(artifactId),
    placed: memory.placed,
    last: memory.last && {
      ...memory.last,
      revisable:
        !!memory.base && memory.left === workspace.map((i) => i.id).join(),
    },
    unticked: selection.manual
      ? workspace.filter((i) => !ids.includes(i.id)).map(artifactId)
      : [],
  });
  const context: Context = contextWith(colors);
  const painting = useRef(new Map<File, Promise<string | undefined>>());
  const typed = draft[0];
  const colourful =
    !!typed &&
    workspace.some((i) => i.pixel && !colors.has(i.file)) &&
    lex(typed, context.files).words.some((w) => COLORS.includes(w));
  /** Picture colours are measured the first time an instruction mentions one. */
  const settle = async (text: string): Promise<Context> => {
    if (!lex(text, context.files).words.some((w) => COLORS.includes(w)))
      return context;
    const seen = new Map(colors);
    const { measureColor } = await import("@/lib/measure");
    for (const { file, pixel } of workspace) {
      if (!pixel || seen.has(file)) continue;
      let work = painting.current.get(file);
      if (!work) painting.current.set(file, (work = measureColor(file)));
      seen.set(file, await work);
    }
    paint(seen);
    return contextWith(seen);
  };
  const settling = useRef(settle);
  useEffect(() => {
    settling.current = settle;
  });
  useEffect(() => {
    if (colourful) void settling.current(typed);
  }, [colourful, typed]);

  /** Puts finished files into the workspace. Everything the plan didn't touch stays as it was. */
  function adopt(
    outcome: Outcome,
    label: string,
    reading?: Ready,
    start: Entry[] = workspace,
    edited = false,
  ) {
    const changed = outcome.items.filter((i) => i.changed);
    const kept = new Map(start.map((i) => [artifactId(i), i]));
    const next = outcome.items.flatMap((result): Entry[] => {
      const old = kept.get(result.artifact.id);
      if (!result.changed) return old ? [old] : [];
      const { id, aliases, group } = result.artifact;
      return [
        {
          id: "home-" + ++sequence,
          file: result.file,
          artifact: id,
          upload: originalUpload(old),
          made: true,
          ...(aliases ? { aliases } : {}),
          ...(group ? { group } : {}),
        },
      ];
    });
    const fresh = next.filter((i) => !start.includes(i));
    if (!fresh.length) return;
    const previous = archiveVersion({
      selection,
      memory,
      label,
      stamp: nextStamp(),
    });
    history((h) => [...h, previous].slice(-RESULT_HISTORY_LIMIT));
    redo([]);
    const kinds = new Map(
      outcome.items.map((i) => [i.artifact.id, i.artifact.kind]),
    );
    const before = new Set(ready.map(artifactId));
    const stay = next.filter(
      (i) => before.has(artifactId(i)) || fresh.includes(i),
    );
    const kind = (i: Entry) => kinds.get(artifactId(i))!;
    // A PDF with its pictures stays together as one editing workspace.
    const together =
      mixed &&
      stay.length > 1 &&
      stay.filter((i) => kind(i) === "pdf").length === 1 &&
      stay.every((i) => kind(i) === "pdf" || isImageFormat(kind(i)));
    const focus = changed.map((i) => i.artifact.id);
    know({
      focus,
      placed: (reading?.next.placed ?? []).map((p) => ({ ...p, baked: true })),
      last: reading?.next.last,
      // Edits made on the canvas aren't in these files, so such a request can't be planned again.
      ...(edited ? {} : { base: start, left: next.map((i) => i.id).join() }),
    });
    select({
      items: [...next, ...items.filter((i) => !usable(i))],
      ids: (together ? stay : fresh).map((i) => i.id),
    });
    remember([]);
    store((h) => [fresh.map((i) => i.file), ...h].slice(0, 8));
    back();
  }

  /** Runs a validated plan on the current files, with the same states for every request. */
  async function perform(
    plan: Plan,
    text: string,
    reading?: Ready,
    edited?: Edited,
  ) {
    // A correction replaces the last change instead of adding to it.
    let start =
      reading?.sourceVersion === "original"
        ? originals
        : reading?.over
          ? memory.base
          : workspace;
    if (!start) throw Error("Undo the last change first, then try again.");
    if (reading?.sourceVersion) {
      // Reading an older version of one attachment must never roll back its neighbours.
      const targets = new Set(plan.flatMap((step) => step.on ?? []));
      const latest = new Map(workspace.map((item) => [artifactId(item), item]));
      start = start.map((item) =>
        targets.size && !targets.has(artifactId(item))
          ? (latest.get(artifactId(item)) ?? item)
          : item,
      );
    }
    const id = ++generation.current;
    const controller = new AbortController();
    request.current = controller;
    working(true);
    track(started(text));
    try {
      const { runPlan } = await import("@/lib/assistant");
      const outcome = await runPlan(
        start.map((i) => ({
          artifact: describe(i),
          file: edited?.artifact === artifactId(i) ? edited.file : i.file,
        })),
        plan,
        controller.signal,
        observe(id),
      );
      if (generation.current !== id) return;
      adopt(outcome, text, reading, start, !!edited);
      track(
        (now) =>
          now && {
            ...now,
            phase: "completed",
            detail: undefined,
            notes: outcome.notes,
          },
      );
    } catch (e) {
      if (controller.signal.aborted)
        throw Error("Processing cancelled. Your files are unchanged.");
      if (generation.current === id)
        track(
          (now) =>
            now && {
              ...now,
              phase:
                e instanceof WorkflowFailure && e.missed
                  ? "attention"
                  : "failed",
              detail: undefined,
              steps:
                e instanceof WorkflowFailure && e.missed
                  ? missedStep(now.steps)
                  : now.steps,
            },
        );
      throw e;
    } finally {
      if (generation.current === id) {
        request.current = null;
        working(false);
      }
    }
  }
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
        // Still reaches the link, so the menu or dialog it sits in can close. A prevented click
        // does not navigate.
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
  const downloads =
    (past.length > 0 || made) && show
      ? mixed
        ? ready.filter((i) => i.made && !i.pages)
        : ready
      : [];
  const offers = choices.filter((c) => c.id !== "pdf-compose");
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
            const on = ready.map(artifactId);
            try {
              await perform(
                [
                  { op: "pdf", on },
                  { op: "merge", on },
                ],
                "Combine as PDF",
              );
            } catch (e) {
              report(e instanceof Error ? e.message : "Cannot combine files.");
            }
          }}
        >
          <ToolIcon size="sm" tool={{ category: "pdf", glyph: "merge" }} />
          {running ? "Processing..." : "Combine as PDF"}
        </button>
      )}
      {offers
        .slice(0, allActions || offers.length < FEW + HIDDEN ? undefined : FEW)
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
      {offers.length >= FEW + HIDDEN && (
        <button
          type="button"
          data-more
          data-testid="more-actions"
          aria-expanded={allActions}
          onClick={() => showAll(!allActions)}
        >
          {allActions ? "Show fewer" : `${offers.length - FEW} more`}
        </button>
      )}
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
            <div className="flex flex-wrap items-center gap-2">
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
          promptExamples={!items.length ? promptExamples : undefined}
          attachments={
            show ? (
              <Attachments
                selection={selection}
                change={(s) => {
                  remember([]);
                  know({ ...memory, focus: [] });
                  change({ ...s, manual: s.ids.length !== s.items.length });
                }}
                startOver={startOver}
                remove={remove}
              />
            ) : undefined
          }
          initial={initialCommand}
          save={saveCommand}
          entries={ready}
          pictures={workspace.filter((i) => i.pixel)}
          lastStamp={past.at(-1)?.stamp ?? 0}
          context={context}
          settle={settle}
          accept={(outcome) => adopt(outcome, "Last completed step")}
          onUseResult={(file: File) => {
            store((h) => [[file], ...h].slice(0, 8));
            continueWith(
              [file],
              undefined,
              ready.filter((i) => i.pages).map((i) => i.id),
            );
          }}
          references={references}
          add={inline.add}
          stop={running ? cancel : undefined}
          key={mixed ? "mixed:" + key : "command:" + tool}
          disabled={(!!items.length && !available) || running}
          suggestions={
            allPixels && ready.length > 1
              ? ["Convert all images to WebP", "Convert all images to JPG"]
              : []
          }
          run={async (
            plan: Plan,
            text: string,
            reading?: Ready,
            edited?: Edited,
          ) => {
            if (!available) throw Error("Add files before running a command.");
            if (plan.length === 1 && ["undo", "redo"].includes(plan[0].op))
              return travel(plan[0].op === "undo");
            record((h) => [text, ...h.filter((t) => t !== text)].slice(0, 8));
            recordCommand?.(text);
            await perform(plan, text, reading, edited);
          }}
        />
      )}
      {!tool && (job || downloads.length > 0) && (
        <JobCard
          job={job}
          results={downloads.map((i) => ({
            id: i.id,
            file: i.file,
            count: countLabel(i),
            before: (memory.base ?? past.at(-1)?.selection.items)?.find(
              (o) =>
                artifactId(o) === artifactId(i) &&
                // Sizes compare only between versions of the same sort of file.
                (o.kind === i.kind || (o.pixel && i.pixel)),
            )?.file.size,
          }))}
          actions={
            downloads.length > 1 && (
              <button
                type="button"
                className="mac-btn min-h-10 px-3"
                onClick={() => {
                  perform(
                    [{ op: "zip", on: downloads.map(artifactId) }],
                    "Put these files in a ZIP",
                  ).catch((e) =>
                    report(
                      e instanceof Error ? e.message : "Cannot create the ZIP.",
                    ),
                  );
                }}
              >
                Put them in one ZIP
              </button>
            )
          }
        />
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
      {recent.length > 0 && !job && (
        <p className="text-xs text-muted">Last request · {recent[0]}</p>
      )}
      {message && <p role="alert">{message}</p>}
      <dialog
        ref={fresh}
        aria-label="New workspace"
        className="panel m-auto w-[min(25rem,calc(100vw-2rem))]"
      >
        <div className="panel-title">
          <h2>Start a new workspace?</h2>
        </div>
        <div className="help">
          <p>
            The files and results here will be cleared. Download what you want
            to keep first.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="mac-btn h-10 px-4"
              onClick={() => fresh.current?.close()}
            >
              Keep working
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                fresh.current?.close();
                startOver();
              }}
            >
              Start new
            </button>
          </div>
        </div>
      </dialog>
    </section>
  );
}
