import type { OrgItem, OrgState } from "./types";

/** Half-open offsets in the original order. Stable ids are captured at edit
 * time, including duplicates and blanks. Replay never calls an id generator.
 * This wire format has only JSON values and no document bytes or callbacks. */
type OrderEdit =
  | { op: "swapBlocks"; start: number; middle: number; end: number }
  | { op: "swap" | "reverse"; start: number; end: number }
  | { op: "splice"; start: number; end: number; insert: readonly string[] };
export interface OrganizerEdit {
  readonly version: 1;
  readonly order?: OrderEdit;
  readonly remove?: readonly string[];
  readonly put?: readonly OrgItem[];
}

function orderEdit(
  from: readonly string[],
  to: readonly string[],
): OrderEdit | undefined {
  let start = 0;
  while (start < from.length && from[start] === to[start]) start++;
  if (start === from.length && start === to.length) return;
  let end = from.length,
    last = to.length;
  while (end > start && last > start && from[end - 1] === to[last - 1]) {
    end--;
    last--;
  }
  // Moving any contiguous range exchanges two adjacent blocks, regardless
  // of the drag distance. Verify every id before accepting this description.
  if (end === last) {
    const middle = from.indexOf(to[start], start + 1);
    if (middle > start && middle < end) {
      let i = start,
        cursor = middle;
      while (i < end && to[i] === from[cursor]) {
        i++;
        if (++cursor === end) cursor = start;
      }
      if (i === end) return { op: "swapBlocks", start, middle, end };
    }
    // A distant swap and a reversal both exchange the endpoints. Check
    // the entire interior so a compound edit never loses a permutation.
    if (from[start] === to[end - 1] && from[end - 1] === to[start]) {
      let swap = true,
        reverse = true;
      for (let i = start + 1; i < end - 1 && (swap || reverse); i++) {
        if (from[i] !== to[i]) swap = false;
        if (from[i] !== to[end - 1 - (i - start)]) reverse = false;
      }
      if (swap || reverse) return { op: swap ? "swap" : "reverse", start, end };
    }
  }
  return { op: "splice", start, end, insert: to.slice(start, last) };
}

function between(from: OrgState, to: OrgState): OrganizerEdit | undefined {
  // Importing or removing a source can replace a whole document. Use a
  // checkpoint instead of retaining a second list of the same item objects.
  if (from.kind !== to.kind || from.sources !== to.sources) return;
  const order =
    from.order === to.order ? undefined : orderEdit(from.order, to.order);
  const remove: string[] = [],
    put: OrgItem[] = [];
  if (from.items !== to.items) {
    for (const id of from.order) if (!to.items[id]) remove.push(id);
    for (const id of to.order) {
      if (from.items[id] !== to.items[id]) put.push(to.items[id]);
    }
    if (put.length + remove.length > to.order.length / 2) return;
  }
  return {
    version: 1,
    ...(order && { order }),
    ...(remove.length && { remove }),
    ...(put.length && { put }),
  };
}

function replay(state: OrgState, edit: OrganizerEdit): OrgState {
  if (edit.version !== 1) throw Error("Unknown organizer history version.");
  const step = edit.order;
  let { order, items } = state;
  if (step) {
    const { start, end } = step;
    const updated = order.slice(0, start);
    if (step.op === "swapBlocks") {
      for (let i = step.middle; i < end; i++) updated.push(order[i]);
      for (let i = start; i < step.middle; i++) updated.push(order[i]);
    } else if (step.op === "splice") {
      for (const id of step.insert) updated.push(id);
    } else if (step.op === "reverse") {
      for (let i = end - 1; i >= start; i--) updated.push(order[i]);
    } else {
      updated.push(order[end - 1]);
      for (let i = start + 1; i < end - 1; i++) updated.push(order[i]);
      updated.push(order[start]);
    }
    for (let i = end; i < order.length; i++) updated.push(order[i]);
    order = updated;
  }
  if (edit.remove || edit.put) {
    const updated = { ...items };
    for (const id of edit.remove ?? []) delete updated[id];
    for (const item of edit.put ?? []) updated[item.id] = item;
    items = updated;
  }
  return { ...state, order, items };
}

export const organizerJournal = { between, replay };
