/**
 * Applies page and slide steps to an organizer state. The visual organizer and the direct
 * workflow both run this, so an instruction means the same thing in either place.
 */
import { insertItems, moveItems, removeItems } from "./commands";
import type { OrgKind, OrgState } from "./types";
import { indexOf, type Plan, type Position } from "../plan";

export interface Deck {
  readonly name: string;
  readonly count: number;
}

/** The sequence `steps` produce from whole files, without opening any of them. */
export function arrange(
  decks: readonly Deck[],
  steps: Plan,
  kind: OrgKind,
  blank: Parameters<typeof organize>[3] = () => ({ width: 595, height: 842 }),
): OrgState {
  const items: Record<string, OrgState["items"][string]> = {},
    order: string[] = [];
  decks.forEach((deck, d) => {
    for (let index = 0; index < deck.count; index++) {
      const id = d + ":" + index;
      items[id] = {
        id,
        index,
        sourceId: String(d),
        rotation: 0,
        width: 1,
        height: 1,
      };
      order.push(id);
    }
  });
  let made = 0;
  return organize(
    {
      kind,
      items,
      order,
      sources: decks.map(({ name, count }, d) => ({
        id: String(d),
        name,
        kind,
        size: 0,
        itemCount: count,
        color: d,
        meta: {},
      })),
    },
    steps,
    [],
    blank,
    () => "new:" + ++made,
  );
}

function originals(
  state: OrgState,
  ref: Position | `@${string}` | string,
  first: Position,
  last = first,
) {
  const sources =
    typeof ref === "string" && ref !== "last"
      ? state.sources.filter((f) => f.name === ref.slice(1))
      : [state.sources[indexOf(ref as Position, state.sources.length)]!];
  if (sources.length !== 1) throw Error("Specify a unique source file.");
  const [source] = sources;
  const start = indexOf(first, source.itemCount),
    end = indexOf(last, source.itemCount);
  const items = new Map<number, string>();
  for (const key of state.order) {
    const item = state.items[key];
    if (item.sourceId !== source.id || item.index < start || item.index > end)
      continue;
    if (items.has(item.index))
      throw Error("That original has multiple copies. Use current positions.");
    items.set(item.index, key);
  }
  if (!items.size || items.size !== end - start + 1)
    throw Error("Check the range. Some original items are missing.");
  return [...items.values()];
}
export function organize(
  state: OrgState,
  plan: Plan,
  selected: readonly string[],
  blank: (s: OrgState, at: number) => { width: number; height: number },
  id: () => string,
) {
  let s = state;
  let skip = 0;
  for (const [i, step] of plan.entries()) {
    if (i < skip) continue;
    const order = s.order,
      at = (n: Position) => indexOf(n, order.length);
    switch (step.op) {
      case "keep":
        break;
      case "merge":
        if (s.sources.length < 2) throw Error("Add another document to merge.");
        break;
      case "reverse":
        s = { ...s, order: [...order].reverse() };
        break;
      case "swap": {
        const a = at(step.a),
          b = at(step.b),
          next = [...order];
        [next[a], next[b]] = [next[b], next[a]];
        s = { ...s, order: next };
        break;
      }
      case "alternate": {
        const sources = [step.a, step.b].map(
          (n) => s.sources[indexOf(n, s.sources.length)]!.id,
        );
        if (
          sources[0] === sources[1] ||
          order.some((k) => !sources.includes(s.items[k].sourceId ?? ""))
        )
          throw Error("Choose exactly two sources without blank items.");
        const [a, b] = sources.map((source) =>
          order.filter((k) => s.items[k].sourceId === source),
        );
        const next: string[] = [];
        for (let j = 0; j < Math.max(a.length, b.length); j++) {
          if (a[j]) next.push(a[j]);
          if (b[j]) next.push(b[j]);
        }
        s = { ...s, order: next };
        break;
      }
      case "copy": {
        const item = s.items[order[at(step.from)]];
        s = insertItems(
          s,
          [{ ...item, id: id() }],
          indexOf(step.to, order.length + 1),
        );
        break;
      }
      case "move": {
        if (step.until !== undefined) {
          const from = at(step.from as Position),
            until = at(step.until);
          if (until < from) throw Error("Check the order of that range.");
          const block = order.slice(from, until + 1);
          s = moveItems(
            s,
            block,
            step.to === "last" ? order.length : at(step.to),
          );
          break;
        }
        const slots = new Map<number, string>(),
          moved = new Set<string>();
        for (let j = i; j < plan.length; j++) {
          const p = plan[j];
          if (
            p.op !== "move" ||
            p.until !== undefined ||
            (j > i && p.sequential)
          )
            break;
          skip = j + 1;
          let ids: readonly string[];
          if (p.from === "selected") ids = selected;
          else if (p.source) ids = originals(s, p.source, p.from);
          else ids = [order[at(p.from)]];
          if (ids.length !== 1 || !order.includes(ids[0]))
            throw Error("Select one unique page or slide to move.");
          const to = at(p.to);
          if (slots.has(to) || moved.has(ids[0]))
            throw Error(
              "Use distinct items and destinations or say ‘then’ for sequential moves.",
            );
          slots.set(to, ids[0]);
          moved.add(ids[0]);
        }
        const rest = order.filter((k) => !moved.has(k));
        let cursor = 0;
        s = {
          ...s,
          order: order.map((_, j) => slots.get(j) ?? rest[cursor++]),
        };
        break;
      }
      case "retain": {
        const kept: string[] = [];
        for (const [a, b] of step.ranges) {
          const from = at(a),
            to = at(b);
          if (to < from) throw Error("Check the order of that range.");
          kept.push(...order.slice(from, to + 1));
        }
        const unique = [...new Set(kept)];
        const items = Object.fromEntries(unique.map((k) => [k, s.items[k]!]));
        s = { ...s, items, order: unique };
        break;
      }
      case "trim": {
        if (step.count >= order.length) throw Error("Leave at least one item.");
        s = removeItems(
          s,
          step.edge === "first"
            ? order.slice(0, step.count)
            : order.slice(-step.count),
        );
        break;
      }
      case "remove": {
        const ids = new Set<string>();
        for (let j = i; j < plan.length; j++) {
          const p = plan[j];
          if (p.op !== "remove" || (j > i && p.sequential)) break;
          skip = j + 1;
          const list =
            p.start === "selected"
              ? selected
              : p.source
                ? originals(s, p.source, p.start, p.end)
                : order.slice(at(p.start), at(p.end ?? p.start) + 1);
          if (!list.length) throw Error("Which items should be removed?");
          list.forEach((k) => ids.add(k));
        }
        if (ids.size >= order.length) throw Error("Leave at least one item.");
        s = removeItems(s, [...ids]);
        break;
      }
      case "blank": {
        const pos = step.after === 0 ? 0 : at(step.after) + 1,
          b = blank(s, pos);
        s = insertItems(
          s,
          Array.from({ length: step.count }, () => ({
            id: id(),
            index: 0,
            sourceId: null,
            rotation: 0 as const,
            blank: b,
            ...b,
          })),
          pos,
        );
        break;
      }
      default:
        throw Error(
          "Export the current order before running that file operation.",
        );
    }
  }
  for (const p of plan)
    if (p.op === "keep") {
      const pos = indexOf(p.at, state.order.length);
      if (state.order[pos] !== s.order[pos])
        throw Error(
          "The requested changes would move or delete a preserved item. Choose a different destination.",
        );
    }
  return s;
}
