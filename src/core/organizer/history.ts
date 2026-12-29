/**
 * Each saved edit maps the neighboring state toward its own position. Undo
 * and redo each replay at most one edit, even after trimming the oldest step.
 */

export interface Entry<T> {
  readonly state: T;
  /** What the change that produced this state did, e.g. "Move 2 slides". */
  readonly label: string;
}

interface Journal<T, D> {
  /** Return undefined for changes that require a materialized checkpoint. */
  between(from: T, to: T): D | undefined;
  replay(from: T, edit: D): T;
}

type Saved<T, D> = Entry<T> | { readonly edit: D; readonly label: string };
export interface History<T, D = never> {
  readonly journal?: Journal<T, D>;
  readonly position: number;
  readonly past: readonly Saved<T, D>[];
  readonly present: Entry<T>;
  readonly future: readonly Saved<T, D>[];
}

export const HISTORY_LIMIT = 200;
export const CHECKPOINT_INTERVAL = 16;

export const initHistory = <T, D = never>(
  state: T,
  journal?: Journal<T, D>,
): History<T, D> => ({
  journal,
  position: 0,
  past: [],
  present: { state, label: "" },
  future: [],
});

function save<T, D>(h: History<T, D>, from: T): Saved<T, D> {
  if (h.position % CHECKPOINT_INTERVAL === 0) return h.present;
  const edit = h.journal?.between(from, h.present.state);
  return edit === undefined ? h.present : { edit, label: h.present.label };
}

function read<T, D>(h: History<T, D>, target: Saved<T, D>): Entry<T> {
  if ("state" in target) return target;
  if (!h.journal) throw Error("Missing history journal.");
  return {
    state: h.journal.replay(h.present.state, target.edit),
    label: target.label,
  };
}

/** Records a change. A no-op change (same state object) records nothing. */
export function commit<T, D>(
  h: History<T, D>,
  state: T,
  label: string,
): History<T, D> {
  if (state === h.present.state) return h;
  const past = [...h.past, save(h, state)];
  return {
    journal: h.journal,
    position: h.position + 1,
    past: past.length > HISTORY_LIMIT ? past.slice(-HISTORY_LIMIT) : past,
    present: { state, label },
    future: [],
  };
}

export function undo<T, D>(h: History<T, D>): History<T, D> {
  const prev = h.past[h.past.length - 1];
  if (!prev) return h;
  const present = read(h, prev);
  return {
    journal: h.journal,
    position: h.position - 1,
    past: h.past.slice(0, -1),
    present,
    future: [h.future.length ? save(h, present.state) : h.present, ...h.future],
  };
}

export function redo<T, D>(h: History<T, D>): History<T, D> {
  const next = h.future[0];
  if (!next) return h;
  const present = read(h, next);
  return {
    journal: h.journal,
    position: h.position + 1,
    past: [...h.past, save(h, present.state)],
    present,
    future: h.future.slice(1),
  };
}

export const canUndo = (h: History<unknown, unknown>) => h.past.length > 0;
export const canRedo = (h: History<unknown, unknown>) => h.future.length > 0;
