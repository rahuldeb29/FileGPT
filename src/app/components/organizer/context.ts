"use client";

import { createContext, useContext } from "react";
import type { OrgItem, OrgSource } from "@/core/organizer/types";
import type { OrganizerAdapter } from "@/lib/organizer/adapters";

export interface OrganizerContext {
  readonly adapter: OrganizerAdapter;
  /** Every source ever loaded in this organizer (removed ones too, for undo). */
  readonly sources: ReadonlyMap<string, OrgSource>;
}

export const OrgCtx = createContext<OrganizerContext | null>(null);

export function useOrg(): OrganizerContext {
  const c = useContext(OrgCtx);
  if (!c) throw new Error("Organizer context missing");
  return c;
}

/** "deck-b.pptx · slide 7" / "Blank page". */
export function itemLabel(
  item: OrgItem,
  sources: ReadonlyMap<string, OrgSource>,
  noun: string,
): string {
  if (item.blank) return `Blank ${noun}`;
  const s = item.sourceId ? sources.get(item.sourceId) : undefined;
  return `${s?.name ?? "Unknown file"}, ${noun} ${item.index + 1}`;
}
