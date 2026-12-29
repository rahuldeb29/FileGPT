"use client";
import { Pointer } from "../Pointer";
import { useOrderMotion } from "./useOrderMotion";
import { CommandBar } from "../CommandBar";
import { organize } from "@/core/organizer/arrange";
import { rearranges, type Plan } from "@/core/plan";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import {
  closestCenter,
  defaultDropAnimationSideEffects,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
  type DropAnimation,
} from "@dnd-kit/core";
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { isJobError, type JobError } from "@/core/contracts/job";
import { LIMITS, formatBytes } from "@/core/limits";
import {
  addSource,
  dropPosition,
  duplicateItems,
  inOrder,
  insertItems,
  itemsForSource,
  moveItems,
  newId,
  removeItems,
  removeSource,
  replaceItem,
  rotateItems,
} from "@/core/organizer/commands";
import {
  canRedo,
  canUndo,
  commit,
  initHistory,
  redo,
  undo,
  type History,
} from "@/core/organizer/history";
import { organizerJournal, type OrganizerEdit } from "@/core/organizer/journal";
import { historyTrial, type openSession } from "@/core/organizer/persistence";
import {
  noSelection,
  pruneSelection,
  select,
  selectAll,
  selectIds,
  type SelectMode,
  type Selection,
} from "@/core/organizer/selection";
import {
  emptyState,
  type BlankSpec,
  type OrgItem,
  type OrgKind,
  type OrgSource,
  type OrgState,
} from "@/core/organizer/types";
import { stem } from "@/engines/types";
import { detectDoc } from "@/lib/detectDoc";
import { runDocJob, type DocJob } from "@/lib/docClient";
import { adapterFor } from "@/lib/organizer/adapters";
import { PlusIcon } from "../icons";
import { OrgCtx, itemLabel, type OrganizerContext } from "./context";
import {
  BlankPageDialog,
  ImportDialog,
  MoveDialog,
  PreviewDialog,
  ReplaceDialog,
  type PendingImport,
} from "./dialogs";
import { ExportSettings, ExportStatus, type ExportPhase } from "./ExportPanel";
import {
  BlankIcon,
  CopyIcon,
  DotsIcon,
  ExtractIcon,
  EyeIcon,
  GridIcon,
  ImportIcon,
  LayersIcon,
  MoveIcon,
  RedoIcon,
  ReplaceIcon,
  RotateCcwIcon,
  RotateCwIcon,
  SelectIcon,
  ToEndIcon,
  ToStartIcon,
  TrashIcon,
  UndoIcon,
} from "./icons";
import { Menu, type MenuEntry } from "./Menu";
import { Modal } from "./Modal";
import { SourcePanel } from "./SourcePanel";
import { DragCard, SortableThumbnail, type ThumbHandlers } from "./Thumbnail";

export interface OrganizerFile {
  readonly id: string;
  readonly file: File;
  readonly bytes?: Uint8Array | undefined;
}

type Cols = "auto" | 2 | 3 | 4 | 6;
const COLS: Record<Exclude<Cols, "auto">, string> = {
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
  6: "grid-cols-6",
};

type Dialog =
  | { t: "move"; ids: string[] }
  | { t: "blank"; at: number; neighbour: BlankSpec }
  | { t: "import"; pending: PendingImport }
  | { t: "replace"; id: string }
  | { t: "preview"; id: string }
  | { t: "export" };

type MenuState = {
  title: string;
  entries: MenuEntry[];
  anchor: { x: number; y: number } | HTMLElement;
  returnFocus?: HTMLElement | null;
};

type Dims = readonly { width: number; height: number }[];

const plural = (n: number, noun: { one: string; many: string }) =>
  `${n} ${n === 1 ? noun.one : noun.many}`;
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * The visual page/slide organizer shared by Merge PDF, Organize PDF and Merge PowerPoint.
 * Every page or slide from every file is one independently movable card; the organizer state
 * (an ordered list of stable item ids) is the single source of truth for the exported file.
 * Mouse, touch (long-press) and keyboard dragging, multi-select, context menus, insertion,
 * undo/redo and export all act on that state; processing stays behind an adapter.
 */
export function DocumentOrganizer({
  sidebar,
  command = "",
  autoCommand = false,
  saveCommand,
  recordCommand,
  kind,
  files,
  toolName,
  suffix,
  onStartOver,
  onLeave,
  onUseResults,
}: {
  kind: OrgKind;
  sidebar?: React.ReactNode;
  command?: string;
  autoCommand?: boolean;
  saveCommand?: (text: string) => void;
  recordCommand?: (text: string) => void;
  files: readonly OrganizerFile[];
  toolName: string;
  /** Default output name suffix, e.g. "merged". */
  suffix: string;
  onStartOver(): void;
  onLeave(): void;
  onUseResults(files: File[]): void;
}) {
  const [adapter] = useState(() => adapterFor(kind));
  const [history, setHistory] = useState<History<OrgState, OrganizerEdit>>(() =>
    initHistory(emptyState(kind), organizerJournal),
  );
  const state = history.present.state;
  const [sources, setSources] = useState<ReadonlyMap<string, OrgSource>>(
    () => new Map(),
  );
  const [dimsById, setDimsById] = useState<ReadonlyMap<string, Dims>>(
    () => new Map(),
  );
  const [sel, setSel] = useState<Selection>(noSelection);
  const [selectMode, setSelectMode] = useState(false);
  const [cols, setCols] = useState<Cols>("auto");
  const [filter, setFilter] = useState<string | null>(null);
  const [loading, setLoading] = useState<string[]>([]);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [toast, setToast] = useState<{
    text: string;
    undo?: boolean;
    error?: boolean;
  } | null>(null);
  const [announce, setAnnounce] = useState("");
  const [drag, setDrag] = useState<{ id: string; moving: string[] } | null>(
    null,
  );
  const [phase, setPhase] = useState<ExportPhase>({ s: "idle" });
  const [name, setName] = useState<string | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [showFiles, setShowFiles] = useState(true);
  const [showExport, setShowExport] = useState(true);

  const bytes = useRef(new Map<string, { name: string; bytes: Uint8Array }>());
  const seen = useRef(new Set<string>());
  const chain = useRef<Promise<void>>(Promise.resolve());
  const colorSeq = useRef(0);
  const job = useRef<DocJob | null>(null);
  const urls = useRef<string[]>([]);
  const addInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const motion = useOrderMotion(gridRef, state, cursor);
  const pendingImport = useRef<{ at: number; replace?: string } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const lastExport = useRef<(() => void) | null>(null);

  const noun = adapter.noun;
  /** Uniform card stage ratio: portrait-friendly for PDF pages, wide for slides. */
  const stage = kind === "pdf" ? 0.78 : 1.45;
  const ctx: OrganizerContext = useMemo(
    () => ({ adapter, sources }),
    [adapter, sources],
  );
  const selected = inOrder(state, sel.ids);
  const busy = phase.s === "running";
  const visible = filter
    ? state.order.filter((id) => state.items[id]!.sourceId === filter)
    : state.order;

  /* ------------------------------------------------------------ feedback */

  const flash = useCallback(
    (text: string, opts: { undo?: boolean; error?: boolean } = {}) => {
      clearTimeout(toastTimer.current);
      setToast({ text, ...opts });
      setAnnounce(text);
      toastTimer.current = setTimeout(
        () => setToast(null),
        opts.error ? 9000 : 6000,
      );
    },
    [],
  );

  /** Records a change as one undo step. */
  const apply = (next: OrgState, label: string, nextSel?: Selection) => {
    if (next === state) return;
    motion.capture(next, nextSel?.ids.values().next().value);
    setHistory((h) => commit(h, next, label));
    setSel(nextSel ?? pruneSelection(sel, next.order));
    setAnnounce(label);
  };

  /* ------------------------------------------------------------ loading */

  const loadFile = useCallback(
    async (
      file: File,
      known?: Uint8Array,
    ): Promise<{ source: OrgSource; dims: Dims } | null> => {
      setLoading((l) => [...l, file.name]);
      try {
        let data = known;
        if (!data) {
          const d = await detectDoc(file);
          if (!d.ok) throw new Error(`"${file.name}": ${d.message}.`);
          if (d.kind !== adapter.accepts)
            throw new Error(
              `"${file.name}" is ${d.label}, not ${adapter.kind === "pdf" ? "a PDF" : "a PowerPoint (PPTX) presentation"}.`,
            );
          data = d.bytes;
        }
        const id = newId("s");
        bytes.current.set(id, { name: file.name, bytes: data });
        const loaded = await adapter.load(id, file.name, data);
        const source: OrgSource = {
          id,
          name: file.name,
          kind: adapter.kind,
          size: file.size,
          itemCount: loaded.count,
          color: colorSeq.current++,
          meta: loaded.meta,
        };
        setSources((m) => new Map(m).set(id, source));
        setDimsById((m) => new Map(m).set(id, loaded.dims));
        return { source, dims: loaded.dims };
      } catch (err) {
        const e = (err as { error?: unknown }).error;
        flash(
          isJobError(e)
            ? `"${file.name}": ${e.message}`
            : err instanceof Error
              ? err.message
              : `"${file.name}" couldn't be read.`,
          { error: true },
        );
        return null;
      } finally {
        setLoading((l) => {
          const i = l.indexOf(file.name);
          return i < 0 ? l : [...l.slice(0, i), ...l.slice(i + 1)];
        });
      }
    },
    [adapter, flash],
  );

  /** Appends every page/slide of `file`. Queued, so files keep the order they were given in. */
  const appendFile = useCallback(
    (file: File, known?: Uint8Array) => {
      chain.current = chain.current.then(async () => {
        const r = await loadFile(file, known);
        if (!r) return;
        const items = itemsForSource(r.source, r.dims);
        const label = `Added ${r.source.name}: ${plural(items.length, adapter.noun)}`;
        setHistory((h) =>
          commit(h, addSource(h.present.state, r.source, items), label),
        );
        setAnnounce(label);
      });
    },
    [loadFile, adapter.noun],
  );

  // Files handed in by the workbench (the initial selection and its later "Add files").
  useEffect(() => {
    for (const f of files) {
      if (seen.current.has(f.id)) continue;
      seen.current.add(f.id);
      appendFile(f.file, f.bytes);
    }
  }, [files, appendFile]);

  // Only the opt-in trial may store page references. A superseding edit,
  // cancellation or unmount invalidates pending reads and writes.
  const session = useRef<Awaited<ReturnType<typeof openSession>>>(undefined);
  useEffect(() => {
    if (!historyTrial()) return;
    let stale = false;
    const obsolete = () => stale;
    const sync = async () => {
      if (session.current) {
        await session.current.save(history, obsolete);
        return;
      }
      if (!files.length || state.sources.length !== files.length) return;
      const { openSession } = await import("@/core/organizer/persistence");
      if (stale) return;
      const fresh = history.position === files.length && !history.future.length;
      const opened = await openSession(history, bytes.current, obsolete, fresh);
      if (!opened || stale) return;
      session.current = opened;
      if (opened.restored) {
        const restored = opened.restored;
        setHistory((current) => current === history ? restored : current);
        setSel(noSelection);
        flash("Restored this tab’s organizer edits.");
      } else if (!fresh) await opened.save(history, obsolete);
    };
    void sync().catch(() => { /* Storage and Web Crypto can be unavailable. */ });
    return () => { stale = true; };
  }, [files.length, flash, history, state.sources.length]);

  useEffect(
    () => () => {
      job.current?.cancel();
      urls.current.forEach((u) => URL.revokeObjectURL(u));
      adapter.disposeAll();
      clearTimeout(toastTimer.current);
    },
    [adapter],
  );

  const first = state.sources[0];
  const outName =
    name ?? (first ? `${stem(first.name)}-${suffix}` : `document-${suffix}`);

  /** Runs the steps that come after the page order on the exported file. */
  async function finish(made: File[], rest: Plan) {
    const { adopt, runPlan } = await import("@/lib/assistant");
    const { items } = await runPlan(await adopt(made), rest);
    const changed = items.filter((i) => i.changed);
    // Nothing smaller was possible: the exported file itself is the result.
    onUseResults((changed.length ? changed : items).map((i) => i.file));
  }

  /* ------------------------------------------------------------ commands */

  /** The item, or the whole selection when the item is part of a multi-selection. */
  const targetIds = (id: string) =>
    sel.ids.has(id) && sel.ids.size > 1 ? selected : [id];

  const doDelete = (ids: readonly string[]) => {
    if (!ids.length) return;
    const next = removeItems(state, ids);
    apply(next, `Deleted ${plural(ids.length, noun)}`);
    flash(`Deleted ${plural(ids.length, noun)}`, { undo: true });
  };
  const doDuplicate = (ids: readonly string[]) => {
    if (!ids.length) return;
    const { state: next, created } = duplicateItems(state, ids);
    apply(next, `Duplicated ${plural(ids.length, noun)}`, selectIds(created));
  };
  const doRotate = (ids: readonly string[], delta: 90 | -90) => {
    if (!ids.length || kind !== "pdf") return;
    apply(
      rotateItems(state, ids, delta),
      `Rotated ${plural(ids.length, noun)} ${delta > 0 ? "clockwise" : "counter-clockwise"}`,
      sel,
    );
  };
  const doMove = (ids: readonly string[], to: number) =>
    apply(
      moveItems(state, ids, to),
      `Moved ${plural(ids.length, noun)} to position ${to + 1}`,
      selectIds(ids),
    );
  const doInsertBlank = (at: number, spec?: BlankSpec) => {
    const neighbour =
      state.items[state.order[Math.max(0, at - 1)] ?? ""] ?? null;
    if (kind === "pdf" && !spec) {
      setDialog({
        t: "blank",
        at,
        neighbour: adapter.defaultBlank(state, neighbour),
      });
      return;
    }
    const blank = spec ?? adapter.defaultBlank(state, neighbour);
    const item: OrgItem = {
      id: newId(),
      sourceId: null,
      index: 0,
      rotation: 0,
      width: blank.width,
      height: blank.height,
      blank,
    };
    apply(
      insertItems(state, [item], at),
      `Inserted a blank ${noun.one} at position ${Math.min(at, state.order.length) + 1}`,
      selectIds([item.id]),
    );
  };
  const startImport = (at: number, replace?: string) => {
    pendingImport.current = replace ? { at, replace } : { at };
    importInput.current?.click();
  };
  const doReplace = (id: string, sourceId: string, index: number) => {
    const d = dimsById.get(sourceId)?.[index] ?? { width: 1, height: 1 };
    const item: OrgItem = {
      id: newId(),
      sourceId,
      index,
      rotation: 0,
      width: d.width,
      height: d.height,
    };
    apply(
      replaceItem(state, id, item),
      `Replaced ${noun.one} ${state.order.indexOf(id) + 1} with ${sources.get(sourceId)?.name} ${noun.one} ${index + 1}`,
      selectIds([item.id]),
    );
  };
  const doRemoveSource = (sourceId: string) => {
    const src = sources.get(sourceId);
    if (filter === sourceId) setFilter(null);
    apply(removeSource(state, sourceId), `Removed ${src?.name ?? "file"}`);
    flash(`Removed ${src?.name ?? "file"} and its ${noun.many}`, {
      undo: true,
    });
  };
  const doUndo = () => {
    if (!canUndo(history)) return;
    const label = history.present.label;
    const h = undo(history);
    setHistory(h);
    setSel((s) => pruneSelection(s, h.present.state.order));
    flash(`Undid: ${label}`);
  };
  const doRedo = () => {
    if (!canRedo(history)) return;
    const h = redo(history);
    setHistory(h);
    setSel((s) => pruneSelection(s, h.present.state.order));
    flash(`Redid: ${h.present.label}`);
  };

  /* ------------------------------------------------------------ export */

  const clearUrls = () => {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    urls.current = [];
  };

  const runExport = (only?: readonly string[], label?: string) => {
    if (busy) return;
    const plan = adapter.plan(state, only);
    if (plan.entries.length === 0) {
      flash(`There are no ${noun.many} to export.`, { error: true });
      return;
    }
    const inputs = plan.sourceIds.map((id) => ({
      name: bytes.current.get(id)!.name,
      bytes: bytes.current.get(id)!.bytes,
      kind: adapter.accepts,
    }));
    const total = inputs.reduce((s, i) => s + i.bytes.length, 0);
    if (total > LIMITS.maxDocTotalBytes) {
      flash(
        `These files add up to ${formatBytes(total)}; the limit for one export is ${formatBytes(LIMITS.maxDocTotalBytes)}.`,
        { error: true },
      );
      return;
    }
    clearUrls();
    setShowExport(true);
    setPhase({ s: "running", fraction: 0, message: "Starting" });
    if (!window.matchMedia("(min-width: 1024px)").matches)
      setDialog({ t: "export" });
    const params = {
      plan: plan.entries,
      name: label ? `${outName}-${label}` : outName,
    };
    const j = runDocJob(adapter.exportOp, inputs, params, (fraction, message) =>
      setPhase((p) =>
        p.s === "running" ? { s: "running", fraction, message } : p,
      ),
    );
    job.current = j;
    lastExport.current = () => runExport(only, label);
    j.promise.then(
      (result) => {
        if (job.current !== j) return;
        const made = result.outputs.map((o) =>
          URL.createObjectURL(
            new Blob([o.bytes as BlobPart], { type: o.mime }),
          ),
        );
        urls.current = made;
        setPhase({ s: "done", result, urls: made });
        setAnnounce(`Export finished: ${result.outputs[0]?.name}`);
      },
      (err: unknown) => {
        if (job.current !== j) return;
        const e = (err as { error?: unknown }).error;
        const je: JobError = isJobError(e)
          ? e
          : {
              code: "INTERNAL",
              message:
                err instanceof Error ? err.message : "Something went wrong.",
            };
        if (je.code === "CANCELLED") {
          setPhase({ s: "idle" });
          flash("Export cancelled. Your changes are still here.");
          setDialog((d) => (d?.t === "export" ? null : d));
          return;
        }
        setPhase({ s: "failed", error: je });
      },
    );
  };
  const backToOrganizer = () => {
    clearUrls();
    setPhase({ s: "idle" });
    setDialog((d) => (d?.t === "export" ? null : d));
  };
  const useResults = () => {
    if (phase.s !== "done") return;
    onUseResults(
      phase.result.outputs.map(
        (o) => new File([o.bytes as BlobPart], o.name, { type: o.mime }),
      ),
    );
  };

  /* ------------------------------------------------------------ menus */

  const openItemMenu = (
    id: string,
    at: { x: number; y: number } | HTMLElement,
  ) => {
    const inSel = sel.ids.has(id);
    if (!inSel) setSel(select(sel, state.order, id, "single"));
    const ids = inSel && sel.ids.size > 1 ? selected : [id];
    const many = ids.length > 1;
    const pos = state.order.indexOf(id);
    const firstAt = state.order.indexOf(ids[0]!);
    const lastAt = state.order.indexOf(ids[ids.length - 1]!);
    const what = many ? plural(ids.length, noun) : `${noun.one} ${pos + 1}`;
    const card = document.querySelector<HTMLElement>(
      `[data-item="${id}"] [data-testid="org-card"]`,
    );
    const entries: MenuEntry[] = [
      {
        label: "Preview",
        icon: <EyeIcon size={16} />,
        onSelect: () => setDialog({ t: "preview", id }),
        testid: "org-menu-preview",
      },
      "separator",
      {
        label: `Insert blank ${noun.one} before`,
        icon: <BlankIcon size={16} />,
        onSelect: () => doInsertBlank(pos),
        testid: "org-menu-blank-before",
      },
      {
        label: `Insert blank ${noun.one} after`,
        icon: <BlankIcon size={16} />,
        onSelect: () => doInsertBlank(pos + 1),
        testid: "org-menu-blank-after",
      },
      {
        label: `Import ${noun.many} before…`,
        icon: <ImportIcon size={16} />,
        onSelect: () => startImport(pos),
        testid: "org-menu-import-before",
      },
      {
        label: `Import ${noun.many} after…`,
        icon: <ImportIcon size={16} />,
        onSelect: () => startImport(pos + 1),
        testid: "org-menu-import-after",
      },
      "separator",
      {
        label: many ? `Duplicate ${what}` : "Duplicate",
        icon: <CopyIcon size={16} />,
        onSelect: () => doDuplicate(ids),
        testid: "org-menu-duplicate",
      },
      {
        label: `Replace with another ${noun.one}…`,
        icon: <ReplaceIcon size={16} />,
        onSelect: () => setDialog({ t: "replace", id }),
        disabled: many,
        testid: "org-menu-replace",
      },
      {
        label: "Move to position…",
        icon: <MoveIcon size={16} />,
        onSelect: () => setDialog({ t: "move", ids }),
        testid: "org-menu-move",
      },
      {
        label: "Move to beginning",
        icon: <ToStartIcon size={16} />,
        onSelect: () => doMove(ids, 0),
        testid: "org-menu-move-start",
      },
      {
        label: "Move to end",
        icon: <ToEndIcon size={16} />,
        onSelect: () => doMove(ids, state.order.length),
        testid: "org-menu-move-end",
      },
      {
        label: "Move back one position",
        icon: <ToStartIcon size={16} />,
        disabled: firstAt === 0,
        onSelect: () => doMove(ids, firstAt - 1),
        testid: "org-menu-back",
      },
      {
        label: "Move forward one position",
        icon: <ToEndIcon size={16} />,
        disabled: lastAt === state.order.length - 1,
        onSelect: () => doMove(ids, firstAt + 1),
        testid: "org-menu-forward",
      },
      ...(kind === "pdf"
        ? ([
            "separator",
            {
              label: "Rotate clockwise",
              icon: <RotateCwIcon size={16} />,
              onSelect: () => doRotate(ids, 90),
              testid: "org-menu-rotate-cw",
            },
            {
              label: "Rotate counter-clockwise",
              icon: <RotateCcwIcon size={16} />,
              onSelect: () => doRotate(ids, -90),
              testid: "org-menu-rotate-ccw",
            },
          ] as MenuEntry[])
        : []),
      "separator",
      {
        label: many
          ? `Extract ${what} to a new file`
          : `Extract this ${noun.one} to a new file`,
        icon: <ExtractIcon size={16} />,
        onSelect: () => runExport(ids, "extract"),
        testid: "org-menu-extract",
      },
      {
        label: many ? `Delete ${what}` : "Delete",
        icon: <TrashIcon size={16} />,
        danger: true,
        onSelect: () => doDelete(ids),
        testid: "org-menu-delete",
      },
    ];
    setMenu({
      title: `${cap(noun.one)} ${pos + 1}: ${itemLabel(state.items[id]!, sources, noun.one)}`,
      entries,
      anchor: at,
      returnFocus: card,
    });
  };

  const openInsertMenu = (at: number, anchor: HTMLElement) =>
    setMenu({
      title: `Insert at position ${at + 1}`,
      anchor,
      entries: [
        {
          label: `Blank ${noun.one}`,
          icon: <BlankIcon size={16} />,
          onSelect: () => doInsertBlank(at),
          testid: "org-insert-blank",
        },
        {
          label: `${cap(noun.many)} from a file…`,
          icon: <ImportIcon size={16} />,
          onSelect: () => startImport(at),
          testid: "org-insert-import",
        },
      ],
    });

  const afterSelection = selected.length
    ? state.order.indexOf(selected[selected.length - 1]!) + 1
    : state.order.length;

  const moreMenu = (anchor: HTMLElement) =>
    setMenu({
      title: "More actions",
      anchor,
      entries: [
        {
          label: "Select all",
          icon: <SelectIcon size={16} />,
          onSelect: () => setSel(selectAll(state.order)),
          testid: "org-more-select-all",
        },
        {
          label: "Clear selection",
          onSelect: () => setSel(noSelection),
          disabled: !sel.ids.size,
        },
        "separator",
        {
          label: `Add blank ${noun.one} ${selected.length ? "after selection" : "at the end"}`,
          icon: <BlankIcon size={16} />,
          onSelect: () => doInsertBlank(afterSelection),
          testid: "org-more-blank",
        },
        {
          label: "Duplicate selected",
          icon: <CopyIcon size={16} />,
          disabled: !selected.length,
          onSelect: () => doDuplicate(selected),
          testid: "org-more-duplicate",
        },
        {
          label: "Move selected to…",
          icon: <MoveIcon size={16} />,
          disabled: !selected.length,
          onSelect: () => setDialog({ t: "move", ids: selected }),
          testid: "org-more-move",
        },
        ...(kind === "pdf"
          ? ([
              {
                label: "Rotate selected clockwise",
                icon: <RotateCwIcon size={16} />,
                disabled: !selected.length,
                onSelect: () => doRotate(selected, 90),
                testid: "org-more-rotate",
              },
            ] as MenuEntry[])
          : []),
        {
          label: "Extract selected to a new file",
          icon: <ExtractIcon size={16} />,
          disabled: !selected.length,
          onSelect: () => runExport(selected, "extract"),
        },
        {
          label: "Delete selected",
          icon: <TrashIcon size={16} />,
          danger: true,
          disabled: !selected.length,
          onSelect: () => doDelete(selected),
          testid: "org-more-delete",
        },
        "separator",
        { label: "Choose another tool", onSelect: onLeave },
        { label: "Start over", onSelect: onStartOver },
      ],
    });

  const gridMenu = (anchor: HTMLElement) =>
    setMenu({
      title: "Grid size",
      anchor,
      entries: (["auto", 2, 3, 4, 6] as Cols[]).map((c) => ({
        label:
          (c === "auto" ? "Automatic" : `${c} columns`) +
          (cols === c ? "  ✓" : ""),
        onSelect: () => setCols(c),
        testid: `org-cols-menu-${c}`,
      })),
    });

  /* ------------------------------------------------------------ selection + keyboard */

  const handlers: ThumbHandlers = {
    onSelect: (id, e) => {
      const keyboard = e.type === "keydown";
      const mod = e.metaKey || e.ctrlKey;
      const mode: SelectMode = e.shiftKey
        ? "range"
        : selectMode || mod || keyboard
          ? "toggle"
          : "single";
      setSel(select(sel, state.order, id, mode));
    },
    onMenu: openItemMenu,
    onPreview: (id) => setDialog({ t: "preview", id }),
    onDelete: (id) => doDelete(targetIds(id)),
    onDuplicate: (id) => doDuplicate(targetIds(id)),
    onRotate: (id) => doRotate(targetIds(id), 90),
    onInsert: openInsertMenu,
  };

  const onKeyDown = (e: globalThis.KeyboardEvent) => {
    if (dialog || menu || drag || isTyping(e.target)) return;
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    if (mod && k === "z" && !e.shiftKey) {
      e.preventDefault();
      doUndo();
    } else if (mod && ((k === "z" && e.shiftKey) || k === "y")) {
      e.preventDefault();
      doRedo();
    } else if (mod && k === "a") {
      e.preventDefault();
      setSel(selectAll(visible));
      setAnnounce(`Selected all ${plural(visible.length, noun)}`);
    } else if (mod && k === "d") {
      e.preventDefault();
      doDuplicate(selected);
    } else if (
      (e.key === "Delete" || e.key === "Backspace") &&
      selected.length
    ) {
      e.preventDefault();
      doDelete(selected);
    } else if (e.key === "Escape" && sel.ids.size) {
      e.preventDefault();
      setSel(noSelection);
      setAnnounce("Selection cleared");
    } else if (
      [
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        "Home",
        "End",
      ].includes(e.key)
    ) {
      const cards = [
        ...(gridRef.current?.querySelectorAll<HTMLElement>(
          '[data-testid="org-card"]',
        ) ?? []),
      ];
      const i = cards.indexOf(document.activeElement as HTMLElement);
      if (i < 0) return;
      const top = cards[0]!.offsetTop;
      const perRow = Math.max(
        1,
        cards.filter((c) => c.offsetTop === top).length,
      );
      const j =
        e.key === "ArrowLeft"
          ? i - 1
          : e.key === "ArrowRight"
            ? i + 1
            : e.key === "ArrowUp"
              ? i - perRow
              : e.key === "ArrowDown"
                ? i + perRow
                : e.key === "Home"
                  ? 0
                  : cards.length - 1;
      const target = cards[Math.max(0, Math.min(cards.length - 1, j))];
      if (target) {
        e.preventDefault();
        target.focus();
        target.scrollIntoView({ block: "nearest" });
      }
    }
  };

  // Shortcuts work while focus is in the organizer or on the page itself (after a click on
  // empty space), but not while typing elsewhere on the page.
  const rootRef = useRef<HTMLDivElement>(null);
  const keyHandler = useRef(onKeyDown);
  useEffect(() => {
    keyHandler.current = onKeyDown;
  });
  useEffect(() => {
    const h = (e: globalThis.KeyboardEvent) => {
      const t = e.target as Node | null;
      if (rootRef.current?.closest("[hidden]")) return;
      if (t === document.body || (t && rootRef.current?.contains(t)))
        keyHandler.current(e);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  /* ------------------------------------------------------------ drag and drop */

  const sensors = useSensors(
    // Mouse/trackpad: a small move starts a drag, so clicks still select.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Touch: press and hold ~300 ms; moving sooner is a normal scroll.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 300, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: {
        start: ["Space"],
        cancel: ["Escape"],
        end: ["Space", "Enter"],
      },
    }),
  );
  const [reduced] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const dropAnimation: DropAnimation | null = reduced
    ? null
    : {
        duration: 220,
        easing: "cubic-bezier(0.2, 0, 0, 1)",
        sideEffects: defaultDropAnimationSideEffects({
          styles: { active: { opacity: "0.4" } },
        }),
      };

  const posOf = (id: string | number) => state.order.indexOf(String(id)) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      const n =
        sel.ids.has(String(active.id)) && sel.ids.size > 1 ? sel.ids.size : 1;
      return `Picked up ${noun.one} ${posOf(active.id)} of ${state.order.length}${n > 1 ? ` with ${n - 1} more selected` : ""}. Arrow keys move, Space drops, Escape cancels.`;
    },
    onDragOver: ({ over }) =>
      over ? `Over position ${posOf(over.id)}.` : "Not over a position.",
    onDragEnd: ({ active, over }) =>
      over
        ? `Dropped at position ${posOf(over.id)}.`
        : `Dropped. ${cap(noun.one)} ${posOf(active.id)} did not move.`,
    onDragCancel: ({ active }) =>
      `Move cancelled. ${cap(noun.one)} ${posOf(active.id)} stays where it was.`,
  };

  const onDragStart = (e: DragStartEvent) => {
    const id = String(e.active.id);
    const moving = sel.ids.has(id) && sel.ids.size > 1 ? selected : [id];
    setDrag({ id, moving });
    setMenu(null);
    if (
      typeof TouchEvent !== "undefined" &&
      e.activatorEvent instanceof TouchEvent
    )
      navigator.vibrate?.(12);
  };
  const onDragEnd = (e: DragEndEvent) => {
    const d = drag;
    setDrag(null);
    if (!d || !e.over || filter) return;
    const to = dropPosition(state.order, d.id, String(e.over.id), d.moving);
    if (to === null) return;
    apply(
      moveItems(state, d.moving, to),
      `Moved ${plural(d.moving.length, noun)} to position ${to + 1}`,
      d.moving.length > 1 ? selectIds(d.moving) : sel,
    );
  };

  /* ------------------------------------------------------------ derived */

  const warnings = useMemo(() => {
    const out: string[] = [];
    const used = new Set(state.order.map((id) => state.items[id]!.sourceId));
    const usedSources = state.sources.filter((s) => used.has(s.id));
    if (kind === "pptx") {
      const sizes = new Set(usedSources.map((s) => s.meta["Slide size"]));
      const base = state.sources[0];
      if (sizes.size > 1 && base)
        out.push(
          `Slide sizes differ. The result uses ${base.meta["Slide size"]} from "${base.name}"; slides from presentations of another size are not rescaled and may need adjusting in PowerPoint.`,
        );
      out.push(
        "Previews simplify some objects. Exported slides stay editable.",
      );
    } else {
      const forms = usedSources.filter((s) => s.meta.Form);
      if (forms.length)
        out.push(
          `Form fields in ${forms.map((s) => `"${s.name}"`).join(", ")} won't work as a fillable form in the result.`,
        );
      out.push(
        "Bookmarks, digital signatures and attachments from the source files are not carried over.",
      );
    }
    return out;
  }, [state, kind]);

  const empty = state.order.length === 0 && loading.length === 0;
  const gridCols =
    cols === "auto"
      ? "grid-cols-2 @[36rem]:grid-cols-3 @[56rem]:grid-cols-4 @[72rem]:grid-cols-5"
      : COLS[cols];
  // Display is kept out of the base so responsive hidden/inline-flex never conflict.
  const toolBase =
    "min-h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-ink-soft transition-colors hover:bg-paper hover:text-ink disabled:pointer-events-none disabled:opacity-40 max-md:min-h-10 max-md:min-w-10";
  const tool = `inline-flex ${toolBase}`;
  const settings = (
    <ExportSettings
      state={state}
      selected={selected.length}
      name={outName}
      onName={setName}
      warnings={warnings}
      busy={busy}
      onExport={() => runExport()}
      onExportSelected={() => runExport(selected, "selection")}
    />
  );
  const status =
    phase.s !== "idle" ? (
      <ExportStatus
        phase={phase}
        onCancel={() => job.current?.cancel()}
        onBack={backToOrganizer}
        onRetry={() => lastExport.current?.()}
        onUseResults={useResults}
        onNew={onStartOver}
      />
    ) : null;

  return (
    <OrgCtx.Provider value={ctx}>
      <div
        className={
          "flex flex-col gap-3 pb-28 lg:pb-0 " +
          (saveCommand
            ? ""
            : "lg:mx-[calc((100%_-_min(1560px,100vw_-_var(--side)_-_3rem))/2)]")
        }
        ref={rootRef}
        data-testid="organizer"
        data-kind={kind}
      >
        {sidebar && (
          <div className="flex flex-wrap gap-2">
            {state.sources.map((f) => (
              <span
                key={f.id}
                className="max-w-full truncate rounded-full border border-line bg-surface px-3 py-1 text-xs"
              >
                {f.name}
              </span>
            ))}
          </div>
        )}
        <div ref={cursor} data-pointer aria-hidden style={{ opacity: 0 }}>
          <Pointer />
        </div>
        <CommandBar
          key={command}
          context={{
            combined: true,
            files: state.sources.map((f) => ({
              id: f.id,
              name: f.name,
              kind,
              pages: f.itemCount,
            })),
          }}
          initial={command}
          autoRun={autoCommand && state.sources.length === files.length}
          save={saveCommand}
          disabled={
            busy ||
            phase.s === "done" ||
            !!loading.length ||
            (!state.order.length && !canUndo(history) && !canRedo(history))
          }
          suggestionCategory={kind === "pdf" ? "pdf" : "powerpoint"}
          suggestions={
            state.order.length < 2
              ? []
              : [
                  selected.length === 1
                    ? "Move the selected " + noun.one + " to position two"
                    : "Move the last " + noun.one + " to the beginning",
                  "Reverse the " + noun.one + " order",
                ]
          }
          run={async (plan, text) => {
            if (plan.length === 1 && plan[0].op === "undo") return doUndo();
            if (plan.length === 1 && plan[0].op === "redo") return doRedo();
            const cut = plan.findIndex(
              (p) => !rearranges(p) && p.op !== "merge",
            );
            const next = organize(
              state,
              cut < 0 ? plan : plan.slice(0, cut),
              selected,
              (s, n) =>
                adapter.defaultBlank(s, s.items[s.order[n - 1]] ?? null),
              newId,
            );
            if (cut >= 0) {
              // Avoid rebuilding a single untouched PDF. Rebuilding strips forms,
              // attachments and signatures before the actual operation can inspect them.
              const source = next.sources[0];
              if (
                next.kind === "pdf" &&
                next.sources.length === 1 &&
                next.order.length === source.itemCount &&
                next.order.every((id, i) => {
                  const item = next.items[id];
                  return (
                    item.sourceId === source.id &&
                    item.index === i &&
                    !item.rotation
                  );
                })
              ) {
                const raw = bytes.current.get(source.id)!;
                await finish(
                  [
                    new File([raw.bytes.slice().buffer], raw.name, {
                      type: "application/pdf",
                    }),
                  ],
                  plan.slice(cut),
                );
                return;
              }
              const layout = adapter.plan(next);
              const input = layout.sourceIds.map((id) => ({
                ...bytes.current.get(id)!,
                kind: adapter.accepts,
              }));
              if (
                input.reduce((a, b) => a + b.bytes.length, 0) >
                LIMITS.maxDocTotalBytes
              )
                throw Error("Combined file size exceeds the export limit.");
              const result = await runDocJob(
                adapter.exportOp,
                input,
                { plan: layout.entries, name: outName },
                () => {},
              ).promise;
              await finish(
                result.outputs.map(
                  (o) =>
                    new File([o.bytes.slice().buffer], o.name, {
                      type: o.mime,
                    }),
                ),
                plan.slice(cut),
              );
            } else {
              const last = plan.at(-1);
              const target =
                last?.op === "move" || last?.op === "copy"
                  ? next.order[
                      last.to === "last" ? next.order.length - 1 : last.to - 1
                    ]
                  : undefined;
              apply(next, text, target ? selectIds([target]) : undefined);
              setFilter(null);
              flash(
                plan
                  .map((p) =>
                    p.op === "move"
                      ? "Moved " + p.from + " → " + p.to
                      : p.op === "remove"
                        ? "Removed " + p.start + (p.end ? "–" + p.end : "")
                        : p.op,
                  )
                  .join(" · ") +
                  " · " +
                  next.order.length +
                  " " +
                  noun.many,
                { undo: next !== state },
              );
            }
            recordCommand?.(text);
          }}
        />
        <input
          ref={addInput}
          type="file"
          multiple
          hidden
          accept={
            kind === "pdf"
              ? "application/pdf,.pdf"
              : ".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
          }
          data-testid="org-add-input"
          onChange={(e) => {
            for (const f of e.target.files ?? []) appendFile(f);
            e.target.value = "";
          }}
        />
        <input
          ref={importInput}
          type="file"
          hidden
          accept={kind === "pdf" ? "application/pdf,.pdf" : ".pptx"}
          data-testid="org-import-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            const p = pendingImport.current;
            pendingImport.current = null;
            if (!f || !p) return;
            void loadFile(f).then((r) => {
              if (!r) return;
              if (p.replace) {
                // Replace: the file becomes a source with no items yet; pick from it.
                setHistory((h) =>
                  commit(
                    h,
                    addSource(h.present.state, r.source, []),
                    `Added ${r.source.name}`,
                  ),
                );
                setDialog({ t: "replace", id: p.replace });
                return;
              }
              setDialog({
                t: "import",
                pending: { source: r.source, dims: r.dims, at: p.at },
              });
            });
          }}
        />

        {/* Toolbar (compact on phones, with an overflow menu) and the phone selection bar
            stick together below the site header. */}
        <div className="sticky top-[calc(var(--bar)+0.5rem)] z-30 flex flex-col gap-2">
          <div
            role="toolbar"
            aria-label="Organizer tools"
            className="flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-xl border border-line bg-surface p-1.5 shadow-card lg:rounded-b-none lg:shadow-none"
            data-testid="org-toolbar"
          >
            <button
              type="button"
              aria-expanded={showFiles}
              title="Show or hide source files"
              className={`hidden lg:inline-flex aria-expanded:bg-ember-soft aria-expanded:text-ember-text ${toolBase}`}
              onClick={() => setShowFiles(!showFiles)}
            >
              <LayersIcon size={17} /> Files
            </button>
            <button
              type="button"
              className={tool}
              onClick={() => addInput.current?.click()}
              data-testid="org-add"
              aria-label="Add files"
            >
              <PlusIcon size={17} />{" "}
              <span className="hidden xl:inline">Add files</span>
            </button>
            <button
              type="button"
              className={`hidden sm:inline-flex ${toolBase}`}
              onClick={() => doInsertBlank(afterSelection)}
              data-testid="org-add-blank"
            >
              <BlankIcon size={17} /> Blank {noun.one}
            </button>
            <span
              className="mx-1 hidden h-6 w-px bg-line sm:block"
              aria-hidden
            />
            <button
              type="button"
              className={`inline-flex sm:hidden ${toolBase} ${selectMode ? "bg-ember-soft text-ember-text" : ""}`}
              aria-pressed={selectMode}
              onClick={() => setSelectMode((v) => !v)}
              data-testid="org-select-mode"
            >
              <SelectIcon size={17} /> Select
            </button>
            <button
              type="button"
              className={tool}
              onClick={doUndo}
              disabled={!canUndo(history)}
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              data-testid="org-undo"
            >
              <UndoIcon size={17} />
            </button>
            <button
              type="button"
              className={tool}
              onClick={doRedo}
              disabled={!canRedo(history)}
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
              data-testid="org-redo"
            >
              <RedoIcon size={17} />
            </button>
            <span
              className="mx-1 hidden h-6 w-px bg-line sm:block"
              aria-hidden
            />
            <button
              type="button"
              className={`hidden sm:inline-flex ${toolBase}`}
              onClick={() =>
                setSel(
                  sel.ids.size && sel.ids.size === state.order.length
                    ? noSelection
                    : selectAll(state.order),
                )
              }
              data-testid="org-select-all"
            >
              <SelectIcon size={17} />
              {sel.ids.size && sel.ids.size === state.order.length
                ? "Clear"
                : "Select all"}
            </button>
            <div className="hidden items-center gap-0.5 sm:flex">
              <span
                className={`px-1.5 text-xs font-semibold whitespace-nowrap tabular-nums ${selected.length ? "text-ember-text" : "text-muted"}`}
                data-testid="org-selected-count"
                aria-live="polite"
              >
                {selected.length} selected
              </span>
              <button
                type="button"
                className={tool}
                disabled={!selected.length}
                onClick={() => setDialog({ t: "move", ids: selected })}
                aria-label="Move selected to a position"
                title="Move to position"
                data-testid="org-move-selected"
              >
                <MoveIcon size={17} />
              </button>
              <button
                type="button"
                className={tool}
                disabled={!selected.length}
                onClick={() => doDuplicate(selected)}
                aria-label="Duplicate selected"
                title="Duplicate (Ctrl+D)"
                data-testid="org-dup-selected"
              >
                <CopyIcon size={17} />
              </button>
              {kind === "pdf" && (
                <button
                  type="button"
                  className={tool}
                  disabled={!selected.length}
                  onClick={() => doRotate(selected, 90)}
                  aria-label="Rotate selected clockwise"
                  title="Rotate clockwise"
                  data-testid="org-rotate-selected"
                >
                  <RotateCwIcon size={17} />
                </button>
              )}
              <button
                type="button"
                className={`${tool} hover:text-bad`}
                disabled={!selected.length}
                onClick={() => doDelete(selected)}
                aria-label="Delete selected"
                title="Delete (Del)"
                data-testid="org-delete-selected"
              >
                <TrashIcon size={17} />
              </button>
            </div>
            <span className="flex-1" />
            <div
              className="hidden items-center rounded-lg bg-paper p-0.5 md:flex"
              role="group"
              aria-label="Grid size"
            >
              {(["auto", 2, 3, 4, 6] as Cols[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={cols === c}
                  aria-label={
                    c === "auto" ? "Automatic columns" : `${c} columns`
                  }
                  onClick={() => setCols(c)}
                  data-testid={`org-cols-${c}`}
                  className={`h-8 min-w-8 rounded-md px-2 text-xs font-semibold ${cols === c ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink"}`}
                >
                  {c === "auto" ? "Auto" : c}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={`inline-flex md:hidden ${toolBase}`}
              onClick={(e) => gridMenu(e.currentTarget)}
              aria-label="Grid size"
              aria-haspopup="menu"
              data-testid="org-grid-menu"
            >
              <GridIcon size={17} />
            </button>
            {state.sources.length > 1 && (
              <label className="hidden items-center gap-1 pl-1 text-xs text-muted 2xl:flex">
                <span className="sr-only">Show pages from</span>
                <select
                  value={filter ?? ""}
                  onChange={(e) => setFilter(e.target.value || null)}
                  data-testid="org-filter"
                  className="h-8 max-w-44 rounded-md border border-line bg-surface px-2 text-xs text-ink"
                >
                  <option value="">All files</option>
                  {state.sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="button"
              aria-expanded={showExport}
              title="Show or hide export settings"
              disabled={!!status}
              className={`hidden lg:inline-flex aria-expanded:bg-ember-soft aria-expanded:text-ember-text ${toolBase}`}
              onClick={() => setShowExport(!showExport)}
            >
              <ExtractIcon size={17} /> Export
            </button>
            <button
              type="button"
              className={tool}
              onClick={(e) => moreMenu(e.currentTarget)}
              aria-label="More actions"
              aria-haspopup="menu"
              data-testid="org-more-actions"
            >
              <DotsIcon size={17} />
            </button>
          </div>

          {/* Phone selection bar. */}
          {selected.length > 0 && (
            <div
              className="flex items-center gap-0.5 overflow-x-auto rounded-xl border border-ember/40 bg-ember-soft px-1.5 py-1 shadow-card sm:hidden"
              data-testid="org-mobile-selection"
            >
              <span className="px-1 text-sm font-semibold text-ember-text tabular-nums">
                {selected.length} selected
              </span>
              <span className="flex-1" />
              <button
                type="button"
                className={tool}
                onClick={() => setDialog({ t: "move", ids: selected })}
                aria-label="Move selected to a position"
                data-testid="org-mobile-move"
              >
                <MoveIcon size={17} />
              </button>
              <button
                type="button"
                className={tool}
                onClick={() => doDuplicate(selected)}
                aria-label="Duplicate selected"
                data-testid="org-mobile-duplicate"
              >
                <CopyIcon size={17} />
              </button>
              {kind === "pdf" && (
                <button
                  type="button"
                  className={tool}
                  onClick={() => doRotate(selected, 90)}
                  aria-label="Rotate selected clockwise"
                >
                  <RotateCwIcon size={17} />
                </button>
              )}
              <button
                type="button"
                className={`${tool} hover:text-bad`}
                onClick={() => doDelete(selected)}
                aria-label="Delete selected"
                data-testid="org-mobile-delete"
              >
                <TrashIcon size={17} />
              </button>
              <button
                type="button"
                className={tool}
                onClick={() => setSel(selectAll(state.order))}
                data-testid="org-mobile-select-all"
              >
                All
              </button>
              <button
                type="button"
                className={tool}
                onClick={() => setSel(noSelection)}
                data-testid="org-mobile-clear"
              >
                None
              </button>
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-3 lg:-mt-3 lg:flex-row lg:gap-0 lg:rounded-b-xl lg:border lg:border-t-0 lg:border-line lg:bg-canvas">
          {/* Sources: a side column on desktop, a collapsible block on smaller screens. */}
          <div
            className={`min-w-0 rounded-xl border border-line bg-surface p-3 lg:w-56 lg:shrink-0 lg:rounded-none lg:rounded-bl-xl lg:border-0 lg:border-r lg:p-0 ${showFiles ? "" : "lg:hidden"}`}
            data-testid="org-sources-box"
          >
            <button
              type="button"
              onClick={() => setSourcesOpen((v) => !v)}
              aria-expanded={sourcesOpen}
              className="flex min-h-9 w-full items-center gap-2 text-left text-sm font-semibold text-ink lg:hidden"
              data-testid="org-sources-toggle"
            >
              <LayersIcon size={17} /> {state.sources.length} file
              {state.sources.length === 1 ? "" : "s"} ·{" "}
              {plural(state.order.length, noun)}
              <span className="ml-auto text-xs font-normal text-muted">
                {sourcesOpen ? "Hide" : "Show"}
              </span>
            </button>
            <div
              className={`lg:sticky lg:top-16 lg:max-h-[calc(100dvh-5rem)] lg:overflow-y-auto lg:p-3 ${sourcesOpen ? "mt-3 lg:mt-0" : "hidden lg:block"}`}
            >
              <SourcePanel
                state={state}
                coverSize={(id) => dimsById.get(id)?.[0]}
                filter={filter}
                loading={loading}
                onFilter={setFilter}
                onSelectSource={(id) =>
                  setSel(
                    selectIds(
                      state.order.filter(
                        (x) => state.items[x]!.sourceId === id,
                      ),
                    ),
                  )
                }
                onRemoveSource={doRemoveSource}
                onAdd={() => addInput.current?.click()}
              />
              {sidebar && <div className="mt-3">{sidebar}</div>}
            </div>
          </div>

          <section
            aria-label={`${toolName}: ${plural(state.order.length, noun)}`}
            className="@container flex min-w-0 flex-1 flex-col gap-3 lg:px-1 lg:py-4"
          >
            {filter && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-2 rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn"
                data-testid="org-filter-banner"
              >
                Showing {plural(visible.length, noun)} from{" "}
                {sources.get(filter)?.name} (of {state.order.length}). Numbers
                are positions in the whole document. Dragging is off while
                filtered; use Move to position.
                <button
                  type="button"
                  onClick={() => setFilter(null)}
                  className="ml-auto font-semibold underline"
                >
                  Show all
                </button>
              </div>
            )}
            {empty ? (
              <div className="grid place-items-center gap-3 rounded-2xl border-2 border-dashed border-line-strong bg-surface px-6 py-16 text-center">
                <p className="text-base font-semibold text-ink">
                  No {noun.many} left
                </p>
                <p className="text-sm text-muted">
                  Add files, insert a blank {noun.one}, or undo.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="h-10 rounded-lg bg-ember px-4 text-sm font-semibold text-on-ember hover:bg-ember-hover"
                    onClick={() => addInput.current?.click()}
                  >
                    Add files
                  </button>
                  {canUndo(history) && (
                    <button
                      type="button"
                      className="h-10 rounded-lg border border-line-strong px-4 text-sm font-medium text-ink-soft"
                      onClick={doUndo}
                    >
                      Undo
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onDragCancel={() => setDrag(null)}
                accessibility={{
                  announcements,
                  screenReaderInstructions: {
                    draggable: `To pick up a ${noun.one}, press Space. Use the arrow keys to move it, Space to drop it, Escape to cancel. Enter selects; Shift+F10 opens more actions.`,
                  },
                }}
                autoScroll={{ threshold: { x: 0, y: 0.18 }, acceleration: 14 }}
              >
                <SortableContext
                  items={visible as string[]}
                  strategy={rectSortingStrategy}
                  disabled={!!filter || busy}
                >
                  <div
                    ref={gridRef}
                    role="list"
                    aria-label={`${cap(noun.many)} in export order`}
                    data-testid="org-grid"
                    data-cols={cols}
                    className={`grid gap-3 px-1 sm:gap-4 sm:px-3 ${gridCols}`}
                    onClick={(e: MouseEvent) => {
                      if (e.target === e.currentTarget) setSel(noSelection);
                    }}
                  >
                    {visible.map((id) => (
                      <SortableThumbnail
                        key={id}
                        item={state.items[id]!}
                        position={state.order.indexOf(id) + 1}
                        total={state.order.length}
                        selected={sel.ids.has(id)}
                        selectMode={selectMode}
                        dimmed={
                          !!drag &&
                          drag.moving.length > 1 &&
                          drag.id !== id &&
                          drag.moving.includes(id)
                        }
                        sortable={!filter && !busy}
                        stage={stage}
                        handlers={handlers}
                        insertable={!filter && !busy}
                      />
                    ))}
                    {!filter && (
                      <button
                        type="button"
                        onClick={(e) =>
                          openInsertMenu(state.order.length, e.currentTarget)
                        }
                        data-testid="org-add-tile"
                        className="flex min-h-32 flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-line-strong text-sm font-medium text-muted transition-colors hover:border-ember hover:text-ember"
                      >
                        <PlusIcon size={22} />
                        Add {noun.many}
                      </button>
                    )}
                  </div>
                </SortableContext>
                <DragOverlay dropAnimation={dropAnimation}>
                  {drag && state.items[drag.id] ? (
                    <DragCard
                      item={state.items[drag.id]!}
                      count={drag.moving.length}
                      stage={stage}
                    />
                  ) : null}
                </DragOverlay>
              </DndContext>
            )}
            <details className="px-1 text-[13px] leading-relaxed text-muted">
              <summary className="cursor-pointer py-1 font-medium">
                How to reorder {noun.many}
              </summary>
              Drag to reorder. On touch screens, press and hold first. Use
              Ctrl/⌘ or Shift to select several. Right-click or choose ⋯ for
              more actions. Use Space to pick up and drop, and arrow keys to
              move.
            </details>
          </section>

          {/* Export: a sticky side panel on desktop; settings in the flow on smaller screens. */}
          <aside
            className={`min-w-0 rounded-xl border border-line bg-surface p-4 lg:w-[280px] lg:shrink-0 lg:rounded-none lg:rounded-br-xl lg:border-0 lg:border-l lg:p-0 ${showExport ? "" : "lg:hidden"}`}
            aria-label="Export"
            data-testid="org-export-panel"
          >
            <div className="lg:sticky lg:top-16 lg:max-h-[calc(100dvh-5rem)] lg:overflow-y-auto lg:p-4">
              <h3 className="mb-3 text-sm font-semibold text-ink">
                {status ? "Export" : "Export settings"}
              </h3>
              {/* One settings form; on desktop a running/finished export replaces it in place. */}
              {status && <div className="hidden lg:block">{status}</div>}
              <div className={status ? "lg:hidden" : undefined}>{settings}</div>
            </div>
          </aside>
        </div>

        {/* Phone/tablet export bar. */}
        <div
          className="fixed right-0 bottom-0 left-[var(--side)] z-30 border-t border-line bg-surface/95 px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] shadow-lift backdrop-blur-sm lg:hidden"
          data-testid="org-mobile-bar"
        >
          <div className="mx-auto flex max-w-3xl items-center gap-3">
            <p className="min-w-0 flex-1 text-sm leading-tight">
              <span
                className="block font-semibold text-ink tabular-nums"
                data-testid="org-mobile-total"
              >
                {plural(state.order.length, noun)}
              </span>
              <span className="block truncate text-xs text-muted">
                {selected.length
                  ? `${selected.length} selected`
                  : `${state.sources.length} file${state.sources.length === 1 ? "" : "s"}`}
              </span>
            </p>
            <button
              type="button"
              onClick={() =>
                phase.s === "idle" ? runExport() : setDialog({ t: "export" })
              }
              disabled={state.order.length === 0}
              data-testid="org-mobile-export"
              className="h-11 shrink-0 rounded-xl bg-ember px-5 text-sm font-semibold text-on-ember shadow-card hover:bg-ember-hover disabled:opacity-50"
            >
              {phase.s === "done"
                ? "View result"
                : phase.s === "running"
                  ? "Exporting…"
                  : state.sources.length > 1
                    ? "Merge & export"
                    : kind === "pdf"
                      ? "Export PDF"
                      : "Export slides"}
            </button>
          </div>
        </div>

        {toast && (
          <div
            role="status"
            data-testid="org-toast"
            className={`fixed inset-x-3 bottom-24 z-[60] mx-auto flex max-w-md animate-fade items-center gap-3 rounded-xl px-4 py-3 text-sm shadow-lift lg:bottom-6 ${toast.error ? "bg-bad-soft text-bad ring-1 ring-bad" : "bg-ink text-surface"}`}
          >
            <span className="min-w-0 flex-1">{toast.text}</span>
            {toast.undo && canUndo(history) && (
              <button
                type="button"
                className="shrink-0 font-semibold underline underline-offset-4"
                onClick={doUndo}
                data-testid="org-toast-undo"
              >
                Undo
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss"
              className="shrink-0 opacity-70 hover:opacity-100"
              onClick={() => setToast(null)}
            >
              ✕
            </button>
          </div>
        )}

        <div aria-live="polite" className="sr-only" data-testid="org-live">
          {announce}
        </div>

        {menu && <Menu {...menu} onClose={() => setMenu(null)} />}

        {dialog?.t === "move" && (
          <MoveDialog
            state={state}
            ids={dialog.ids}
            stage={stage}
            onMove={(to) => doMove(dialog.ids, to)}
            onClose={() => setDialog(null)}
          />
        )}
        {dialog?.t === "blank" && (
          <BlankPageDialog
            neighbour={dialog.neighbour}
            onInsert={(spec) => doInsertBlank(dialog.at, spec)}
            onClose={() => setDialog(null)}
          />
        )}
        {dialog?.t === "import" && (
          <ImportDialog
            pending={dialog.pending}
            total={state.order.length}
            stage={stage}
            onClose={() => setDialog(null)}
            onImport={(indices, at) => {
              const items = itemsForSource(
                dialog.pending.source,
                dialog.pending.dims,
                indices ?? undefined,
              );
              apply(
                addSource(state, dialog.pending.source, items, at),
                `Imported ${plural(items.length, noun)} from ${dialog.pending.source.name} at position ${Math.min(at, state.order.length) + 1}`,
                selectIds(items.map((i) => i.id)),
              );
            }}
          />
        )}
        {dialog?.t === "replace" && state.items[dialog.id] && (
          <ReplaceDialog
            state={state}
            target={state.items[dialog.id]!}
            dimsOf={(id) => dimsById.get(id) ?? []}
            stage={stage}
            onReplace={(sourceId, index) =>
              doReplace(dialog.id, sourceId, index)
            }
            onAddFile={() => startImport(0, dialog.id)}
            onClose={() => setDialog(null)}
          />
        )}
        {dialog?.t === "preview" && (
          <PreviewDialog
            state={state}
            id={dialog.id}
            onNavigate={(id) => setDialog({ t: "preview", id })}
            onClose={() => setDialog(null)}
          />
        )}
        {dialog?.t === "export" && status && (
          <Modal
            title={toolName}
            onClose={() => {
              // Closing keeps a finished result ("View result" reopens it); a failure resets.
              if (phase.s === "done") setDialog(null);
              else if (!busy) backToOrganizer();
            }}
            testid="org-export-dialog"
          >
            {status}
          </Modal>
        )}
      </div>
    </OrgCtx.Provider>
  );
}
