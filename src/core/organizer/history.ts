/**
 * Undo/redo over organizer states. Entries are whole states, which share structure and hold no
 * document bytes, so an entry costs a few kilobytes even for hundreds of pages.
 */

export interface Entry<T> {
  readonly state: T;
  /** What the change that produced this state did, e.g. "Move 2 slides". */
  readonly label: string;
}

export interface History<T> {
  readonly past: readonly Entry<T>[];
  readonly present: Entry<T>;
  readonly future: readonly Entry<T>[];
}

export const HISTORY_LIMIT = 200;

export const initHistory = <T>(state: T): History<T> => ({
  past: [],
  present: { state, label: "" },
  future: [],
});

/** Records a change. A no-op change (same state object) records nothing. */
export function commit<T>(h: History<T>, state: T, label: string): History<T> {
  if (state === h.present.state) return h;
  const past = [...h.past, h.present];
  return {
    past: past.length > HISTORY_LIMIT ? past.slice(-HISTORY_LIMIT) : past,
    present: { state, label },
    future: [],
  };
}

export function undo<T>(h: History<T>): History<T> {
  const prev = h.past[h.past.length - 1];
  if (!prev) return h;
  return {
    past: h.past.slice(0, -1),
    present: prev,
    future: [h.present, ...h.future],
  };
}

export function redo<T>(h: History<T>): History<T> {
  const next = h.future[0];
  if (!next) return h;
  return {
    past: [...h.past, h.present],
    present: next,
    future: h.future.slice(1),
  };
}

export const canUndo = (h: History<unknown>) => h.past.length > 0;
export const canRedo = (h: History<unknown>) => h.future.length > 0;
