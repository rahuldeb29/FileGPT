/** Selection for the organizer: a set of item ids plus the anchor used for Shift-click ranges. */

export interface Selection {
  readonly ids: ReadonlySet<string>;
  readonly anchor: string | null;
}

export const noSelection: Selection = { ids: new Set(), anchor: null };

export type SelectMode = "single" | "toggle" | "range" | "add";

export function select(
  sel: Selection,
  order: readonly string[],
  id: string,
  mode: SelectMode,
): Selection {
  if (mode === "single") return { ids: new Set([id]), anchor: id };
  if (mode === "add") return { ids: new Set([...sel.ids, id]), anchor: id };
  if (mode === "toggle") {
    const ids = new Set(sel.ids);
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    return { ids, anchor: id };
  }
  const anchor = sel.anchor && order.includes(sel.anchor) ? sel.anchor : id;
  const a = order.indexOf(anchor);
  const b = order.indexOf(id);
  if (b < 0) return sel;
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  return { ids: new Set(order.slice(lo, hi + 1)), anchor };
}

export const selectAll = (order: readonly string[]): Selection => ({
  ids: new Set(order),
  anchor: order[0] ?? null,
});

export const selectIds = (ids: Iterable<string>): Selection => {
  const set = new Set(ids);
  return { ids: set, anchor: set.values().next().value ?? null };
};

/** Drops ids that no longer exist (after delete, undo, source removal). */
export function pruneSelection(
  sel: Selection,
  order: readonly string[],
): Selection {
  const present = new Set(order);
  const ids = new Set([...sel.ids].filter((id) => present.has(id)));
  if (ids.size === sel.ids.size) return sel;
  return {
    ids,
    anchor: sel.anchor && present.has(sel.anchor) ? sel.anchor : null,
  };
}
