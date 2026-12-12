/**
 * Organizer commands: pure functions from state to state. Each returns a new state (structural
 * sharing, no document bytes), so one command is one undo entry.
 */
import type { OrgItem, OrgSource, OrgState, Rotation } from "./types";

let seq = 0;
/** A new stable id. Ids are unique for the page's lifetime and never derived from positions. */
export const newId = (prefix = "i") => `${prefix}${(++seq).toString(36)}`;

const clamp = (n: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, n));

/** `ids` filtered to those present, in their current export order. */
export function inOrder(state: OrgState, ids: Iterable<string>): string[] {
  const want = new Set(ids);
  return state.order.filter((id) => want.has(id));
}

/**
 * Moves `ids` so the first of them ends at position `to` (0-based, in the final sequence).
 * Their relative order is preserved; everything else shifts to make room.
 */
export function moveItems(
  state: OrgState,
  ids: Iterable<string>,
  to: number,
): OrgState {
  const moving = inOrder(state, ids);
  if (moving.length === 0) return state;
  const set = new Set(moving);
  const rest = state.order.filter((id) => !set.has(id));
  const at = clamp(Math.round(to), 0, rest.length);
  const order = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
  return sameOrder(order, state.order) ? state : { ...state, order };
}

function sameOrder(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * Final position (for `moveItems`) when the dragged item `activeId` is dropped on `overId`,
 * carrying `moving` (the dragged item plus any other selected items). Null: no change.
 */
export function dropPosition(
  order: readonly string[],
  activeId: string,
  overId: string,
  moving: readonly string[],
): number | null {
  const set = new Set(moving);
  if (set.has(overId)) return null;
  const rest = order.filter((id) => !set.has(id));
  const overAt = rest.indexOf(overId);
  if (overAt < 0) return null;
  const forward = order.indexOf(overId) > order.indexOf(activeId);
  return forward ? overAt + 1 : overAt;
}

export function removeItems(state: OrgState, ids: Iterable<string>): OrgState {
  const gone = new Set(ids);
  if (!state.order.some((id) => gone.has(id))) return state;
  const items = { ...state.items };
  for (const id of gone) delete items[id];
  return { ...state, items, order: state.order.filter((id) => !gone.has(id)) };
}

/** Inserts new items at position `at` (clamped). */
export function insertItems(
  state: OrgState,
  items: readonly OrgItem[],
  at: number,
): OrgState {
  if (items.length === 0) return state;
  const map = { ...state.items };
  for (const it of items) {
    if (map[it.id]) throw new Error(`Duplicate item id ${it.id}`);
    map[it.id] = it;
  }
  const pos = clamp(at, 0, state.order.length);
  return {
    ...state,
    items: map,
    order: [
      ...state.order.slice(0, pos),
      ...items.map((i) => i.id),
      ...state.order.slice(pos),
    ],
  };
}

/** Copies each item (new ids, same source reference) and places each copy right after its original. */
export function duplicateItems(
  state: OrgState,
  ids: Iterable<string>,
): { state: OrgState; created: string[] } {
  const want = new Set(ids);
  const items = { ...state.items };
  const created: string[] = [];
  const order: string[] = [];
  for (const id of state.order) {
    order.push(id);
    if (!want.has(id)) continue;
    const copy = { ...state.items[id]!, id: newId() };
    items[copy.id] = copy;
    order.push(copy.id);
    created.push(copy.id);
  }
  return created.length
    ? { state: { ...state, items, order }, created }
    : { state, created };
}

export function rotateItems(
  state: OrgState,
  ids: Iterable<string>,
  delta: 90 | -90 | 180,
): OrgState {
  const items = { ...state.items };
  let changed = false;
  for (const id of ids) {
    const it = items[id];
    if (!it) continue;
    items[id] = {
      ...it,
      rotation: ((((it.rotation + delta) % 360) + 360) % 360) as Rotation,
    };
    changed = true;
  }
  return changed ? { ...state, items } : state;
}

/** Puts `replacement` (a new item) in the place of `id`. */
export function replaceItem(
  state: OrgState,
  id: string,
  replacement: OrgItem,
): OrgState {
  const at = state.order.indexOf(id);
  if (at < 0) return state;
  const items = { ...state.items, [replacement.id]: replacement };
  delete items[id];
  const order = [...state.order];
  order[at] = replacement.id;
  return { ...state, items, order };
}

/** Adds a source and its items at `at` (default: the end). */
export function addSource(
  state: OrgState,
  source: OrgSource,
  items: readonly OrgItem[],
  at = state.order.length,
): OrgState {
  if (state.sources.some((s) => s.id === source.id))
    throw new Error(`Duplicate source id ${source.id}`);
  const withSource = { ...state, sources: [...state.sources, source] };
  return items.length ? insertItems(withSource, items, at) : withSource;
}

/** Removes a source and every item that came from it. The original file is untouched. */
export function removeSource(state: OrgState, sourceId: string): OrgState {
  const ids = state.order.filter(
    (id) => state.items[id]!.sourceId === sourceId,
  );
  const next = removeItems(state, ids);
  return {
    ...next,
    sources: next.sources.filter((s) => s.id !== sourceId),
  };
}

/** Items of a source, as fresh organizer items (used when importing). */
export function itemsForSource(
  source: OrgSource,
  dims: readonly { width: number; height: number }[],
  pick?: readonly number[],
): OrgItem[] {
  const indices = pick ?? dims.map((_, i) => i);
  return indices.map((index) => ({
    id: newId(),
    sourceId: source.id,
    index,
    rotation: 0,
    width: dims[index]?.width ?? 1,
    height: dims[index]?.height ?? 1,
  }));
}

export function remainingCount(state: OrgState, sourceId: string): number {
  let n = 0;
  for (const id of state.order) if (state.items[id]!.sourceId === sourceId) n++;
  return n;
}
