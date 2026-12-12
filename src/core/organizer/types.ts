/**
 * Shared model for the visual page/slide organizer (Merge PDF, Organize PDF, Merge PowerPoint).
 * Pure data: the organizer state is the single source of truth for the exported sequence.
 * Source bytes are kept outside this state (keyed by source id), so history entries stay small.
 */

export type OrgKind = "pdf" | "pptx";
export type Rotation = 0 | 90 | 180 | 270;

export interface OrgSource {
  /** Stable id, never reused. */
  readonly id: string;
  readonly name: string;
  readonly kind: OrgKind;
  readonly size: number;
  /** Pages or slides in the original file. */
  readonly itemCount: number;
  /** Index into the source colour palette. */
  readonly color: number;
  readonly meta: Readonly<Record<string, string>>;
}

/** Size of a new blank item: PDF points, or slide size in EMU for PowerPoint. */
export interface BlankSpec {
  readonly width: number;
  readonly height: number;
}

export interface OrgItem {
  /** Stable id, never an array index. Duplicates get new ids. */
  readonly id: string;
  /** Null for blank items. */
  readonly sourceId: string | null;
  /** 0-based page/slide index in its source. */
  readonly index: number;
  /** Extra rotation applied on export (PDF only). */
  readonly rotation: Rotation;
  /** Original dimensions (any unit; only the ratio is used for display). */
  readonly width: number;
  readonly height: number;
  readonly blank?: BlankSpec | undefined;
}

export interface OrgState {
  readonly kind: OrgKind;
  readonly sources: readonly OrgSource[];
  readonly items: Readonly<Record<string, OrgItem>>;
  /** The export sequence: item ids in order. */
  readonly order: readonly string[];
}

export const emptyState = (kind: OrgKind): OrgState => ({
  kind,
  sources: [],
  items: {},
  order: [],
});

/** Source colours: subtle, distinguishable, AA-contrast on white when used for text. */
export const SOURCE_COLORS = [
  { name: "Blue", solid: "#2563eb", soft: "#dbeafe" },
  { name: "Orange", solid: "#c2410c", soft: "#ffedd5" },
  { name: "Green", solid: "#15803d", soft: "#dcfce7" },
  { name: "Purple", solid: "#7e22ce", soft: "#f3e8ff" },
  { name: "Teal", solid: "#0f766e", soft: "#ccfbf1" },
  { name: "Pink", solid: "#be185d", soft: "#fce7f3" },
  { name: "Amber", solid: "#a16207", soft: "#fef9c3" },
  { name: "Slate", solid: "#475569", soft: "#e2e8f0" },
] as const;

export const sourceColor = (i: number) =>
  SOURCE_COLORS[
    ((i % SOURCE_COLORS.length) + SOURCE_COLORS.length) % SOURCE_COLORS.length
  ]!;
