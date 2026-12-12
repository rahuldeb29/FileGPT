/**
 * Turns the organizer sequence into the engines' input: the source files actually used (in
 * source-panel order) and one plan entry per page/slide. Export always reads this; there is no
 * second ordering anywhere.
 */
import type { OrgState } from "./types";

export interface PdfPlanEntry {
  readonly file: number;
  readonly page: number;
  readonly rotate: number;
  readonly blank?: { readonly width: number; readonly height: number };
}

export interface PptxPlanEntry {
  readonly file: number;
  readonly slide: number;
  readonly blank?: boolean;
}

export interface ExportPlan<E> {
  /** Source ids to pass as inputs, in this order. */
  readonly sourceIds: readonly string[];
  readonly entries: readonly E[];
}

/** `only`: export just these items (in sequence order), e.g. "Export selected". */
function sequence(state: OrgState, only?: Iterable<string>) {
  const want = only ? new Set(only) : null;
  const ids = want ? state.order.filter((id) => want.has(id)) : state.order;
  const items = ids.map((id) => state.items[id]!);
  const used = new Set(items.map((i) => i.sourceId).filter((s) => s !== null));
  const sourceIds = state.sources.map((s) => s.id).filter((id) => used.has(id));
  // Blank-only exports still need a base file for PowerPoint (its theme and layouts).
  if (sourceIds.length === 0 && state.sources[0])
    sourceIds.push(state.sources[0].id);
  return {
    items,
    sourceIds,
    file: (id: string | null) => (id === null ? 0 : sourceIds.indexOf(id)),
  };
}

export function pdfPlan(
  state: OrgState,
  only?: Iterable<string>,
): ExportPlan<PdfPlanEntry> {
  const { items, sourceIds, file } = sequence(state, only);
  return {
    sourceIds,
    entries: items.map((it) =>
      it.blank
        ? {
            file: 0,
            page: 0,
            rotate: it.rotation,
            blank: { width: it.blank.width, height: it.blank.height },
          }
        : { file: file(it.sourceId), page: it.index, rotate: it.rotation },
    ),
  };
}

export function pptxPlan(
  state: OrgState,
  only?: Iterable<string>,
): ExportPlan<PptxPlanEntry> {
  const { items, sourceIds, file } = sequence(state, only);
  return {
    sourceIds,
    entries: items.map((it) =>
      it.blank
        ? { file: 0, slide: 0, blank: true }
        : { file: file(it.sourceId), slide: it.index },
    ),
  };
}

/** Parses a 1-based position typed by the user. */
export function parsePosition(
  input: string,
  total: number,
): { ok: true; index: number } | { ok: false; message: string } {
  const t = input.trim();
  if (!/^\d+$/.test(t))
    return { ok: false, message: `Enter a whole number from 1 to ${total}.` };
  const n = Number(t);
  if (n < 1 || n > total)
    return { ok: false, message: `Enter a position from 1 to ${total}.` };
  return { ok: true, index: n - 1 };
}

/** Standard blank page sizes in PDF points. */
export const PAGE_SIZES = {
  a4: { label: "A4", width: 595.28, height: 841.89 },
  a3: { label: "A3", width: 841.89, height: 1190.55 },
  letter: { label: "Letter", width: 612, height: 792 },
} as const;

export const mmToPt = (mm: number) => (mm * 72) / 25.4;
