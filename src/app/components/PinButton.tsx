"use client";

import { togglePin } from "@/lib/toolHistory";
import type { CatalogTool } from "../catalog";
import { StarIcon } from "./icons";

/** Keeps a tool at the top of the directory and the search. */
export function PinButton({
  tool,
  pinned,
}: {
  tool: CatalogTool;
  pinned: boolean;
}) {
  return (
    <button
      type="button"
      className="pin"
      aria-pressed={pinned}
      aria-label={`Favourite ${tool.name}`}
      title={pinned ? "Remove from favourites" : "Add to favourites"}
      onClick={() => togglePin(tool.slug)}
    >
      <StarIcon size={16} filled={pinned} />
    </button>
  );
}
