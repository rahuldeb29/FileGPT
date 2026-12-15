import { planSchema, type Plan } from "./assistant";
import type { ImageStep } from "./composition";

export interface Source {
  id: string;
  name: string;
  bytes: Uint8Array;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Layer extends Box {
  id: string;
  source: string;
  pageId: string;
  turn: number;
}
export interface Page {
  id: string;
  original: number | null;
}
export interface DocumentState {
  pages: Page[];
  layers: Layer[];
  selected?: string;
}
export interface Snapshot extends DocumentState {
  bytes: Uint8Array;
  target?: number;
  warning?: string;
}
export interface Change {
  step: ImageStep;
  id: string;
  source: string;
  pageId: string;
  index: number;
  manual?: Layer;
}
export function original(file: Source, count: number): Snapshot {
  return {
    bytes: file.bytes,
    pages: Array.from({ length: count }, (_, original) => ({
      id: file.id + ":" + original,
      original,
    })),
    layers: [],
  };
}
// Resolve references against an immutable selection before decoding or changing any page.
export function resolve(plan: Plan, images: Source[], start: Snapshot) {
  const pages = start.pages.slice();
  let selected = start.selected,
    layers = start.layers.map(({ id, source, pageId }) => ({
      id,
      source,
      pageId,
    }));
  const changes: Change[] = [];
  let target: number | undefined;
  for (const step of planSchema.parse(plan)) {
    if (target) throw Error("Compression must be the last step.");
    if (step.op === "compress") {
      target = step.targetKB;
      continue;
    }
    if (step.op !== "place")
      throw Error(
        "Choose image placement and optional PDF compression, or run another tool separately.",
      );
    const ref = step.image;
    const current = layers.find((l) => l.id === selected);
    const matches =
      typeof ref === "number"
        ? [images[ref - 1]]
        : ref === "last"
          ? [images.at(-1)]
          : ref === "single"
            ? images
            : ref === "current"
              ? images.filter((i) => i.id === current?.source)
              : ref === "other"
                ? images.filter((i) => current && i.id !== current.source)
                : images.filter((i) => i.name === ref.slice(1));
    const source = matches[0]?.id;
    if (!source || matches.length !== 1)
      throw Error("Which image? Specify its number or @filename.");
    const adding = step.mode === "insert" || step.mode === "new";
    const existing = layers.filter((l) => l.source === source);
    const old =
      existing.length === 1
        ? existing[0]
        : existing.find((l) => l.id === selected);
    if (!adding && !old) throw Error("Select an inserted image first.");
    const id = adding ? crypto.randomUUID() : old!.id;
    const index =
      step.page !== undefined
        ? step.page - 1
        : pages.findIndex((p) => p.id === old?.pageId);
    if (index < 0 || index >= pages.length + Number(step.mode === "new"))
      throw Error("Choose a page in this document.");
    if (step.mode === "new")
      pages.splice(index, 0, { id: crypto.randomUUID(), original: null });
    const pageId = pages[index].id;
    layers = layers.filter((l) => l.id !== id);
    if (step.mode !== "delete") layers.push({ id, source, pageId });
    selected = step.mode === "delete" ? undefined : id;
    changes.push({ step, id, source, pageId, index });
  }
  return { changes, pages, target };
}

export function clearArea(
  data: Uint8ClampedArray,
  width: number,
  height: number,
) {
  const stride = width + 1,
    sums = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      const p = 4 * (y * width + x);
      if (Math.min(data[p], data[p + 1], data[p + 2]) < 247) row++;
      sums[(y + 1) * stride + x + 1] = row + sums[y * stride + x + 1];
    }
  }
  return ({ x, y, w, h }: Box) => {
    const left = Math.max(0, Math.floor(x * width) - 2),
      top = Math.max(0, Math.floor(y * height) - 2);
    const right = Math.min(width, Math.ceil((x + w) * width) + 2),
      bottom = Math.min(height, Math.ceil((y + h) * height) + 2);
    return (
      sums[bottom * stride + right] + sums[top * stride + left] ===
      sums[top * stride + right] + sums[bottom * stride + left]
    );
  };
}
export const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export function fit(
  change: Change,
  old: Layer | undefined,
  ratio: number,
  width: number,
  height: number,
  clear: (b: Box) => boolean,
) {
  const { step, id, pageId, source } = change;
  const turn = ((old?.turn || 0) + (step.mode === "rotate" ? 1 : 0)) % 4;
  const aspect = ((turn % 2 ? 1 / ratio : ratio) * height) / width;
  const scale =
    step.mode === "smaller" ? 0.75 : step.mode === "larger" ? 1.25 : 1;
  const explicit = step.width !== undefined || step.height !== undefined;
  const w = explicit
    ? Math.min(
        (step.width ?? Infinity) / width,
        ((step.height ?? Infinity) / height) * aspect,
      )
    : old && old.pageId === pageId
      ? scale * (step.mode === "rotate" ? (old.h * height) / width : old.w)
      : Math.min(0.62, 0.32 * aspect);
  const anchor = step.anchor ?? "auto";
  const same = old && old.pageId === pageId && anchor === "auto";
  function at(cx: number, cy: number, size = w): Layer {
    const h = size / aspect;
    return {
      id,
      pageId,
      source,
      turn,
      w: size,
      h,
      x: Math.max(0.02, Math.min(0.98 - size, cx - size / 2)),
      y: Math.max(0.02, Math.min(0.98 - h, cy - h / 2)),
    };
  }
  const dx = step.mode === "left" ? -0.035 : step.mode === "right" ? 0.035 : 0;
  const proposal =
    change.manual ??
    at(
      same
        ? old.x + old.w / 2 + dx
        : anchor.includes("left")
          ? 0
          : anchor.includes("right")
            ? 1
            : 0.5,
      same
        ? old.y + old.h / 2
        : anchor.startsWith("top")
          ? 0
          : anchor.startsWith("bottom")
            ? 1
            : anchor === "below heading"
              ? 0.24
              : anchor === "above footer"
                ? 0.78
                : 0.5,
    );
  if (
    proposal.w > 0.96 ||
    proposal.h > 0.96 ||
    proposal.x < 0 ||
    proposal.y < 0 ||
    proposal.x + proposal.w > 1 ||
    proposal.y + proposal.h > 1
  )
    throw Error(
      "The image is too large for this page. Choose smaller dimensions.",
    );
  if (clear(proposal)) return { layer: proposal };
  if (
    !same &&
    !change.manual &&
    (anchor === "auto" ||
      anchor === "below heading" ||
      anchor === "above footer")
  ) {
    for (const factor of explicit ? [1] : [1, 0.82, 0.65, 0.5, 0.34]) {
      for (let j = 0; j < 44; j++) {
        const y =
          anchor === "above footer"
            ? 0.92 - j * 0.02 - (w * factor) / aspect / 2
            : (anchor === "below heading" ? 0.12 : 0.04) +
              j * 0.02 +
              (w * factor) / aspect / 2;
        if (y < 0 || y > 1) continue;
        for (const x of [0.5, 0.35, 0.65, 0.2, 0.8, 0.05, 0.95]) {
          const layer = at(x, y, w * factor);
          if (clear(layer)) return { layer };
        }
      }
    }
  }
  return { layer: proposal, review: true };
}
