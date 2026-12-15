"use client";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { defaults } from "@/lib/playback";
import type { OrgState } from "@/core/organizer/types";

type Move = {
  positions: Map<string, DOMRect>;
  target?: string;
  version: OrgState;
};
function cards(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>("[data-item]")).map(
    (item) => ({
      id: item.dataset.item!,
      item,
      rect: item.getBoundingClientRect(),
    }),
  );
}

// Capture the old layout once. Only a committed organizer version may animate into place.
export function useOrderMotion(
  grid: RefObject<HTMLElement | null>,
  version: OrgState,
  cursor: RefObject<HTMLDivElement | null>,
) {
  const pending = useRef<Move | null>(null);
  useLayoutEffect(() => {
    const change = pending.current;
    pending.current = null;
    const el = grid.current;
    const pointer = cursor.current;
    const mode = defaults();
    if (!el || !change || change.version !== version || mode === "Instant")
      return;
    const timeline: Animation[] = [];
    const duration = mode === "Fast" ? 245 : 670;
    const old = change.positions;
    const next = cards(el);
    const easing = "cubic-bezier(.21,.68,.26,1)";
    for (const { item, id, rect } of next) {
      if (rect.bottom < 0 || rect.top > innerHeight || !rect.width) continue;
      const prior = old.get(id);
      if (!prior) {
        timeline.push(
          item.animate(
            [
              { opacity: 0, transform: "scale(.94)" },
              { opacity: 1, transform: "scale(1)" },
            ],
            { duration, easing },
          ),
        );
        continue;
      }
      const x = prior.left - rect.left,
        y = prior.top - rect.top;
      if (!x && !y) continue;
      const lifted =
        change.target === id && prior.bottom > 0 && prior.top < innerHeight;
      const from = "translate3d(" + x + "px," + y + "px,0)";
      const middle =
        "translate3d(" + x / 2 + "px," + (y / 2 - (lifted ? 25 : 0)) + "px,0)";
      timeline.push(
        item.animate(
          [
            { transform: from, zIndex: lifted ? 3 : 0 },
            {
              transform: middle + (lifted ? " rotate(-3deg) scale(1.045)" : ""),
              zIndex: lifted ? 3 : 0,
            },
            { transform: "translate3d(0,0,0)", zIndex: lifted ? 3 : 0 },
          ],
          { duration, easing },
        ),
      );
      if (lifted && pointer) {
        const cx = rect.x + rect.width * 0.62,
          cy = rect.y + rect.height * 0.64;
        const at = (dx: number, dy: number) =>
          "translate3d(" + (cx + dx) + "px," + (cy + dy) + "px,0)";
        timeline.push(
          pointer.animate(
            [
              { transform: at(x, y), opacity: 1 },
              { transform: at(x / 2, y / 2 - 25), opacity: 1 },
              { transform: at(0, 0), opacity: 1 },
            ],
            { duration, easing },
          ),
        );
      }
    }
    const cancel = () => timeline.forEach((a) => a.cancel());
    window.addEventListener("resize", cancel);
    window.addEventListener("pointerdown", cancel, true);
    return () => {
      cancel();
      window.removeEventListener("resize", cancel);
      window.removeEventListener("pointerdown", cancel, true);
    };
  }, [grid, version, cursor]);
  return {
    capture: (next: OrgState, target?: string) => {
      if (grid.current && next !== version && defaults() !== "Instant")
        pending.current = {
          version: next,
          target,
          positions: new Map(cards(grid.current).map((c) => [c.id, c.rect])),
        };
    },
  };
}
