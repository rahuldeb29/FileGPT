import type { Context, Placed } from "@/core/language/interpret";
import { mediaFingerprint, sameBytes } from "@/engines/mediaBytes";
import type { Entry, Selection } from "./HomeWorkspace";

/** What follow-up instructions can refer back to. */
export type Memory = {
  focus: readonly string[];
  placed: readonly Placed[];
  last?: Context["last"];
  /** Correction inputs and the workspace in which they are still valid. */
  base?: Entry[];
  left?: string;
};
export type Version = {
  selection: Selection;
  label: string;
  memory: Memory;
  stamp: number;
};

export const RESULT_HISTORY_LIMIT = 12;

/** A stable reference to the upload survives eviction from undo. Never chain
 * generated versions, even when a result has no corresponding upload. */
export function originalUpload(entry?: Entry): Entry | undefined {
  if (entry?.made) return entry.upload;
  return entry?.kind && entry.bytes && !entry.error ? entry : undefined;
}

/** Short-lived index for a single inspection or restore pass. Raw immutable
 * image bytes only. PDF readers key state by buffer identity, so independent
 * documents must keep independent buffers even if they start byte-identical. */
export class WorkspaceBytes {
  private readonly seen = new Map<string, Uint8Array>();
  private remaining = 32 * 1024 * 1024;

  share(item: Entry): Entry {
    const { bytes } = item;
    if (!item.pixel || !bytes || bytes.byteLength > 8 * 1024 * 1024)
      return item;
    // This index has at most 64 candidates. Keep lookup cheap, then compare
    // all bytes before sharing any buffer, including same-sized images.
    const key = mediaFingerprint(bytes, 1024);
    const known = this.seen.get(key);
    if (known) {
      return known !== bytes && sameBytes(known, bytes)
        ? { ...item, bytes: known }
        : item;
    }
    if (this.seen.size < 64 && bytes.byteLength <= this.remaining) {
      this.seen.set(key, bytes);
      this.remaining -= bytes.byteLength;
    }
    return item;
  }
}

/** A generated File already holds the exact output, even for nondeterministic
 * operations. Keep uploaded bytes too, in case an on-disk source changes. */
export function archiveVersion(version: Version): Version {
  const cold = (item: Entry) =>
    item.made && item.bytes ? { ...item, bytes: undefined } : item;
  const { selection, memory } = version;
  return {
    ...version,
    selection: { ...selection, items: selection.items.map(cold) },
    memory: memory.base ? { ...memory, base: memory.base.map(cold) } : memory,
  };
}

/** Restore atomically. A read failure or cancellation must leave both stacks
 * untouched. Current neighbors and matching correction inputs share buffers. */
export async function restoreVersion(
  saved: Version,
  active: readonly Entry[],
  obsolete: () => boolean,
): Promise<Version | undefined> {
  // Reusing a previous result can put the same File into two independent
  // document slots. Share by version identity, never by File alone.
  const live = new Map<string, Entry>();
  const pool = new WorkspaceBytes();
  for (const entry of active) {
    if (entry.bytes) live.set(entry.id, entry);
    pool.share(entry);
  }
  const warm = async (entries: readonly Entry[]) => {
    const restored: Entry[] = [];
    for (const item of entries) {
      if (obsolete()) return;
      if (item.made && item.kind && !item.error && !item.bytes) {
        const known = live.get(item.id);
        const bytes =
          known?.file === item.file && known.bytes
            ? known.bytes
            : new Uint8Array(await item.file.arrayBuffer());
        if (obsolete()) return;
        if (bytes.length !== item.file.size)
          throw Error("Incomplete history file.");
        const next = pool.share({ ...item, bytes });
        live.set(next.id, next);
        restored.push(next);
      } else restored.push(item);
    }
    return restored;
  };
  const items = await warm(saved.selection.items);
  if (!items) return;
  const { memory } = saved;
  const base = memory.base && (await warm(memory.base));
  if (obsolete() || (memory.base && !base)) return;
  return {
    ...saved,
    selection: { ...saved.selection, items },
    memory: base ? { ...memory, base } : memory,
  };
}
