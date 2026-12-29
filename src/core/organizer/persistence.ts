import { newId } from "./commands";
import { CHECKPOINT_INTERVAL, HISTORY_LIMIT, type History } from "./history";
import { organizerJournal, type OrganizerEdit } from "./journal";
import type { OrgItem, OrgState, Rotation } from "./types";

type Timeline = History<OrgState, OrganizerEdit>;
type Frame = Timeline["past"][number];
const KEY = "filegpt.organizer.v1";
const MAX_WORDS = 131072;
const MAX_CHARS = 1024 * 1024;

export function historyTrial() {
  try {
    return sessionStorage.getItem("filegpt.historyTrial") === "rust";
  } catch {
    return false;
  }
}

/** Normalize volatile UI ids to local integers. No names, labels or bytes. */
export function encodeHistory(h: Timeline) {
  const sources = h.present.state.sources;
  const ids = new Map<string, number>();
  const key = (id: string) => {
    if (!ids.has(id)) ids.set(id, ids.size + 1);
    return ids.get(id)!;
  };
  // Source changes require reattaching files. Stop at that boundary.
  const compatible = (frame: Frame) =>
    !("state" in frame) || frame.state.sources === sources;
  const past: Frame[] = [],
    future: Frame[] = [];
  for (const frame of [...h.past].reverse()) {
    if (!compatible(frame)) break;
    past.push(frame);
  }
  for (const frame of h.future) {
    if (!compatible(frame)) break;
    future.push(frame);
  }
  const words = [1, past.length, future.length];
  const dims = new Float64Array(2);
  const bits = new Uint32Array(dims.buffer);
  const put = (item: OrgItem) => {
    const source = sources.findIndex((s) => s.id === item.sourceId) + 1;
    if (!source && !item.blank) throw Error("Missing original");
    dims[0] = item.blank?.width ?? 0;
    dims[1] = item.blank?.height ?? 0;
    words.push(key(item.id), source, item.index, item.rotation, ...bits);
  };
  let cells = 0,
    count = h.present.state.order.length;
  for (const [i, frame] of [h.present, ...past, ...future].entries()) {
    if (i === past.length + 1) count = h.present.state.order.length;
    if ("state" in frame) {
      count = frame.state.order.length;
      if (count > 8192) throw Error("Oversized checkpoint");
      words.push(0, count);
      for (const id of frame.state.order) put(frame.state.items[id]);
    } else {
      const { order, remove = [], put: updates = [] } = frame.edit;
      if (!order) words.push(1);
      else {
        const op = { swap: 2, reverse: 3, swapBlocks: 4, splice: 5 }[order.op];
        words.push(op, order.start, order.end);
        if (order.op === "swapBlocks") words.push(order.middle);
        if (order.op === "splice") {
          count += order.insert.length - (order.end - order.start);
          words.push(order.insert.length);
          for (const id of order.insert) words.push(key(id));
        }
      }
      words.push(remove.length);
      for (const id of remove) words.push(key(id));
      words.push(updates.length);
      for (const item of updates) put(item);
    }
    cells += count;
    if (
      count > 8192 ||
      cells > 100000 ||
      words.length + sources.length + 2 > MAX_WORDS
    )
      throw Error("Journal exceeds replay limit");
  }
  return words;
}

/** Rebind source ordinals to the fresh adapter and pack Rust's ordered
 * frames back into one-step deltas without calling a command or encoder. */
export function restoreHistory(
  initial: Timeline,
  output: Uint32Array,
): Timeline {
  const base = initial.present.state;
  const bySource = new Map(
    base.sources.map((s) => [s.id, new Map<number, OrgItem>()]),
  );
  for (const item of Object.values(base.items))
    if (item.sourceId) bySource.get(item.sourceId)!.set(item.index, item);
  const ids = new Map<number, string>();
  let offset = 2;
  const label = "Restored document edit";
  const read = (from?: OrgState): OrgState => {
    const length = output[offset++];
    const order: string[] = [],
      items: Record<string, OrgItem> = {};
    for (let i = 0; i < length; i++) {
      const ref = output[offset++],
        source = output[offset++],
        index = output[offset++];
      const rotation = output[offset++] as Rotation;
      const id = ids.get(ref) ?? newId();
      ids.set(ref, id);
      const sourceId = source ? base.sources[source - 1].id : null;
      const previous = from?.items[id];
      if (sourceId) {
        const original = bySource.get(sourceId)!.get(index)!;
        items[id] =
          previous?.sourceId === sourceId &&
          previous.index === index &&
          previous.rotation === rotation
            ? previous
            : { ...original, id, rotation };
      } else {
        const [width, height] = new Float64Array(
          output.slice(offset, offset + 4).buffer,
        );
        items[id] = {
          id,
          sourceId,
          index,
          rotation,
          width,
          height,
          blank: { width, height },
        };
      }
      offset += 4;
      order.push(id);
    }
    return { ...base, items, order };
  };
  const state = read();
  const travel = (n: number) => {
    const frames: Frame[] = [];
    let previous = state;
    for (let i = 0; i < n; i++) {
      const next = read(previous);
      const edit =
        (i + 1) % CHECKPOINT_INTERVAL
          ? organizerJournal.between(previous, next)
          : undefined;
      frames.push(edit ? { edit, label } : { state: next, label });
      previous = next;
    }
    return frames;
  };
  const past = travel(output[0]).reverse();
  const future = travel(output[1]);
  return {
    ...initial,
    position: initial.position + past.length,
    past:
      future.length === HISTORY_LIMIT
        ? []
        : [...initial.past, ...past].slice(-(HISTORY_LIMIT - future.length)),
    present: { state, label },
    future,
  };
}

async function digest(bytes: Uint8Array) {
  const data =
    bytes.buffer instanceof ArrayBuffer
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : new Uint8Array(bytes);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function openSession(
  initial: Timeline,
  files: ReadonlyMap<string, { bytes: Uint8Array }>,
  obsolete: () => boolean,
  allowRestore = true,
) {
  const { kind, sources } = initial.present.state;
  if (
    !sources.length ||
    sources.length > 32 ||
    sources.some((s) => s.itemCount > 8192) ||
    sources.reduce((total, s) => total + s.size, 0) > 64 * 1024 * 1024
  )
    return;
  const hashes: string[] = [kind];
  for (const source of sources) {
    if (obsolete() || !historyTrial()) return;
    hashes.push(await digest(files.get(source.id)!.bytes));
  }
  const identity = hashes.join("/");
  const checksum = (body: string) =>
    digest(new TextEncoder().encode(identity + "|" + body));
  const active = () => !obsolete() && historyTrial();
  if (!active()) return;
  const saved = allowRestore && sessionStorage.getItem(KEY);
  let restored: Timeline | undefined;
  if (saved && saved.length <= MAX_CHARS && saved.startsWith(identity + "|")) {
    try {
      const [, expected, body, extra] = saved.split("|");
      if (
        extra !== undefined ||
        (await checksum(body)) !== expected ||
        !active()
      )
        throw Error();
      const words: unknown = JSON.parse(body);
      if (
        !Array.isArray(words) ||
        words.length > MAX_WORDS ||
        words.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffffffff)
      )
        throw Error();
      const { replayHistory } = await import("@/worker/rustHistory");
      const output = await replayHistory(
        new Uint32Array([
          Number(kind === "pptx"),
          sources.length,
          ...sources.map((s) => s.itemCount),
          ...words,
        ]),
      );
      if (active()) restored = restoreHistory(initial, output);
    } catch {
      // An invalid packet or unavailable module cannot replace the source.
    }
  }
  return {
    restored,
    sources,
    async save(h: Timeline, stale: () => boolean) {
      try {
        if (stale() || !historyTrial()) return;
        if (h.present.state.sources !== sources) throw Error();
        const body = JSON.stringify(encodeHistory(h));
        if (body.length + identity.length + 66 > MAX_CHARS) throw Error();
        const hash = await checksum(body);
        if (!stale() && historyTrial())
          sessionStorage.setItem(KEY, identity + "|" + hash + "|" + body);
      } catch {
        // Never let a quota failure restore an older version as the latest.
        if (
          !stale() &&
          historyTrial() &&
          sessionStorage.getItem(KEY)?.startsWith(identity + "|")
        )
          sessionStorage.removeItem(KEY);
      }
    },
  };
}
