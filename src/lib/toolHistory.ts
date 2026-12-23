import { useMemo, useSyncExternalStore } from "react";

/** Favourite and recently used tools. Only tool names are kept, on this device, never file names. */
interface Tools {
  readonly pinned: readonly string[];
  readonly recent: readonly string[];
}
const KEY = "forge.tools";
const CHANGED = "forge-tools";
const RECENT = 6;
const NONE: Tools = { pinned: [], recent: [] };

function subscribe(update: () => void) {
  // The storage event is sent to other tabs only.
  window.addEventListener("storage", update);
  window.addEventListener(CHANGED, update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener(CHANGED, update);
  };
}
function snapshot() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
const slugs = (list: unknown) =>
  Array.isArray(list)
    ? [...new Set(list.filter((s): s is string => typeof s === "string"))]
    : [];
function read(raw: string | null): Tools {
  try {
    const saved = JSON.parse(raw ?? "null") as Partial<Tools> | null;
    return saved
      ? { pinned: slugs(saved.pinned), recent: slugs(saved.recent) }
      : NONE;
  } catch {
    return NONE;
  }
}
function write(tools: Tools) {
  try {
    localStorage.setItem(KEY, JSON.stringify(tools));
  } catch {
    // Private windows can refuse storage. The tools still work.
    return;
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function useToolHistory(): Tools {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  return useMemo(() => read(raw), [raw]);
}
export function rememberTool(slug: string) {
  const now = read(snapshot());
  if (now.recent[0] === slug) return;
  write({
    ...now,
    recent: [slug, ...now.recent.filter((s) => s !== slug)].slice(0, RECENT),
  });
}
export function togglePin(slug: string) {
  const now = read(snapshot());
  write({
    ...now,
    pinned: now.pinned.includes(slug)
      ? now.pinned.filter((s) => s !== slug)
      : [...now.pinned, slug],
  });
}
export function forgetRecent() {
  write({ ...read(snapshot()), recent: [] });
}
