import { describe, expect, it } from "vitest";
import {
  addSource,
  duplicateItems,
  insertItems,
  itemsForSource,
  moveItems,
  removeItems,
  removeSource,
  replaceItem,
  rotateItems,
} from "@/core/organizer/commands";
import {
  CHECKPOINT_INTERVAL,
  HISTORY_LIMIT,
  commit,
  initHistory,
  redo,
  undo,
} from "@/core/organizer/history";
import { organizerJournal } from "@/core/organizer/journal";
import { pdfPlan, pptxPlan } from "@/core/organizer/plan";
import {
  emptyState,
  type OrgKind,
  type OrgSource,
  type OrgState,
} from "@/core/organizer/types";

function add(state: OrgState, id: string) {
  const source: OrgSource = {
    id,
    name: "same-name." + state.kind,
    kind: state.kind,
    size: 300,
    itemCount: 24,
    color: 0,
    meta: {},
  };
  return addSource(
    state,
    source,
    itemsForSource(
      source,
      Array.from({ length: 24 }, () => ({ width: 12, height: 10 })),
    ),
  );
}

describe("organizer operation journal", () => {
  it("records a long move as two spans and never stores their contents", () => {
    const s = add(emptyState("pdf"), "a");
    const moved = moveItems(s, s.order.slice(1, 7), 18);
    const change = organizerJournal.between(s, moved)!;
    expect(change).toEqual({
      version: 1,
      order: { op: "swapBlocks", start: 1, middle: 7, end: 24 },
    });
    expect(
      organizerJournal.replay(s, JSON.parse(JSON.stringify(change))),
    ).toEqual(moved);
    expect(organizerJournal.replay(s, change).items).toBe(s.items);
  });

  it("records swaps and reversals by position and preserves complex permutations", () => {
    const state = add(emptyState("pptx"), "deck");
    for (const op of ["swap", "reverse", "splice"]) {
      const order = state.order.slice();
      if (op === "reverse")
        order.splice(3, 18, ...order.slice(3, 21).reverse());
      else {
        [order[3], order[20]] = [order[20], order[3]];
        if (op === "splice") [order[4], order[8]] = [order[8], order[4]];
      }
      const next = { ...state, order };
      const edit = organizerJournal.between(state, next)!;
      expect(edit.order?.op).toBe(op);
      if (op !== "splice")
        expect(edit.order).toEqual({ op, start: 3, end: 21 });
      const replay = organizerJournal.replay(
        state,
        JSON.parse(JSON.stringify(edit)),
      );
      expect(replay).toEqual(next);
      expect(
        organizerJournal.replay(replay, organizerJournal.between(next, state)!),
      ).toEqual(state);
    }
  });

  for (const kind of ["pdf", "pptx"] as OrgKind[]) {
    it(
      "restores " +
        kind +
        " states and export plans across checkpoints and eviction",
      () => {
        const plan = kind === "pdf" ? pdfPlan : pptxPlan;
        const start = add(emptyState(kind), "a");
        const snapshots = [start];
        let h = initHistory(start, organizerJournal);
        function push(next: OrgState) {
          const prev = h.present.state;
          if (next === prev) return;
          const change = organizerJournal.between(prev, next);
          if (change)
            expect(
              organizerJournal.replay(prev, JSON.parse(JSON.stringify(change))),
            ).toEqual(next);
          h = commit(h, next, String(snapshots.length));
          snapshots.push(next);
        }
        for (let i = 0; i < HISTORY_LIMIT + 12; i++) {
          const s = h.present.state;
          const a = s.order[i % s.order.length],
            b = s.order[(i + 6) % s.order.length];
          if (i === 78) push(add(s, "b"));
          else if (i === 108) push(removeSource(s, "b"));
          else if (i % 11 === 0) push(duplicateItems(s, [a, b]).state);
          else if (i % 11 === 1) push(removeItems(s, [a, b]));
          else if (i === 47)
            push(
              insertItems(
                s,
                [
                  {
                    id: "blank",
                    sourceId: null,
                    index: 0,
                    width: 12,
                    height: 10,
                    rotation: 0,
                    blank: { width: 12, height: 10 },
                  },
                ],
                2,
              ),
            );
          else if (i === 60)
            push(replaceItem(s, a, { ...s.items[b], id: "replaced" }));
          else if (kind === "pdf" && i % 3 === 0) push(rotateItems(s, [b], 90));
          else push(moveItems(s, [a], i % 2 ? s.order.length : 0));
        }
        expect(h.past.length).toBe(HISTORY_LIMIT);
        expect(
          h.past.filter((entry) => "state" in entry).length,
        ).toBeGreaterThanOrEqual(
          Math.floor(HISTORY_LIMIT / CHECKPOINT_INTERVAL),
        );
        expect(
          h.past.filter((entry) => "edit" in entry).length,
        ).toBeGreaterThan(165);
        const verify = (position: number) => {
          const expected = snapshots[position];
          expect(h.present.state).toEqual(expected);
          expect(h.present.label).toEqual(String(position));
          expect(plan(h.present.state)).toEqual(plan(expected));
        };
        for (let i = 1; i <= HISTORY_LIMIT; i++) {
          h = undo(h);
          verify(snapshots.length - i - 1);
        }
        expect(undo(h)).toBe(h);
        for (let i = HISTORY_LIMIT - 1; i >= 0; i--) {
          h = redo(h);
          verify(snapshots.length - i - 1);
        }
        expect(redo(h)).toBe(h);
        h = undo(undo(h));
        const branch = h.present;
        expect(commit(h, branch.state, "no change")).toBe(h);
        expect(() =>
          insertItems(
            branch.state,
            [branch.state.items[branch.state.order[0]]],
            1,
          ),
        ).toThrow(/Duplicate/);
        expect(h.present).toBe(branch);
        h = commit(
          h,
          removeItems(branch.state, [branch.state.order[0]]),
          "remove",
        );
        expect(redo(h)).toBe(h);
        expect(undo(h).present).toEqual(branch);
        expect(start.order).toHaveLength(24);
      },
    );
  }
});
