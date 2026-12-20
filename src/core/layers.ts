import { planSchema, type Plan, type Step } from "./plan";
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
  template?: number;
  size?: [number, number];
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
  /** Where the page is once this change is made. */
  index: number;
  /** Every page after this change, in order. */
  pages: Page[];
  /** The picture keeps its page, and the page moves. */
  carried?: boolean;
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
function imageSource(
  ref: ImageStep["image"],
  images: Source[],
  current?: string,
) {
  const matches =
    typeof ref === "number"
      ? [images[ref - 1]]
      : ref === "last"
        ? [images.at(-1)]
        : ref === "single"
          ? images
          : ref === "current"
            ? images.filter((i) => i.id === current)
            : ref === "other"
              ? images.filter((i) => current && i.id !== current)
              : images.filter((i) => i.name === ref.slice(1));
  const source = matches[0]?.id;
  if (!source || matches.length !== 1)
    throw Error("Which image? Specify its number or @filename.");
  return source;
}

// Resolve pronouns in spoken order, then reserve final positions and fill remaining
// slots with source pages and their before/after insertions in stable order.
function insertions(
  group: ImageStep[],
  pages: Page[],
  start: Snapshot,
  images: Source[],
  current?: string,
) {
  const count = pages.length + group.length;
  const requested = new Set<number>();
  const anchored: { gap: number; step: ImageStep }[] = [];
  const schedule: ImageStep[] = [];
  for (const step of group) {
    current = imageSource(step.image, images, current);
    const image = images.findIndex((i) => i.id === current) + 1;
    if (step.relative) {
      const anchor =
        start.pages[
          step.page === "last" ? start.pages.length - 1 : Number(step.page) - 1
        ];
      if (!anchor) throw Error("Choose an existing source page.");
      const gap =
        pages.findIndex((p) => p.id === anchor.id) +
        Number(step.relative === "after");
      anchored.push({ gap, step: { ...step, image } });
    } else {
      const page = step.page === "last" ? count : step.page;
      if (!page || page > count) throw Error("Choose a page in this document.");
      if (requested.has(page)) throw Error("Choose distinct final positions.");
      requested.add(page);
      schedule.push({ ...step, image, page });
    }
  }
  const reserved = [...requested].sort((a, b) => a - b);
  anchored
    .sort((a, b) => a.gap - b.gap)
    .forEach(({ gap, step }, i) => {
      let page = gap + i + 1;
      for (const position of reserved) if (position <= page) page++;
      schedule.push({ ...step, page });
    });
  return schedule.sort((a, b) => Number(a.page) - Number(b.page));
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
  let compress: Extract<Step, { op: "compress" }> | undefined;
  const steps = planSchema.parse(plan);
  let plannedThrough = 0;
  for (let i = 0; i < steps.length; i++) {
    if (i >= plannedThrough) {
      const group: ImageStep[] = [];
      for (let j = i; j < steps.length; j++) {
        const next = steps[j];
        if (next.op !== "place" || next.mode !== "new") break;
        group.push(next);
      }
      if (group.length) {
        steps.splice(
          i,
          group.length,
          ...insertions(
            group,
            pages,
            start,
            images,
            layers.find((l) => l.id === selected)?.source,
          ),
        );
        plannedThrough = i + group.length;
      }
    }
    const step = steps[i];
    if (compress) throw Error("Compression must be the last step.");
    if (step.op === "compress") {
      compress = step;
      continue;
    }
    if (step.op !== "place")
      throw Error(
        "Choose image placement and optional PDF compression, or run another tool separately.",
      );
    const source = imageSource(
      step.image,
      images,
      layers.find((l) => l.id === selected)?.source,
    );
    const adding = step.mode === "insert" || step.mode === "new";
    const existing = layers.filter((l) => l.source === source);
    const old =
      existing.length === 1
        ? existing[0]
        : existing.find((l) => l.id === selected);
    if (!adding && !old) throw Error("Select an inserted image first.");
    const id = adding ? crypto.randomUUID() : old!.id;
    const home = pages.findIndex((p) => p.id === old?.pageId);
    // A page made for this picture alone belongs to it.
    const own =
      !adding &&
      pages[home]?.original === null &&
      layers.filter((l) => l.pageId === old!.pageId).length === 1;
    let index =
      step.page === "last"
        ? pages.length - 1
        : step.page !== undefined
          ? step.page - 1
          : home;
    if (index < 0 || index >= pages.length + Number(step.mode === "new"))
      throw Error("Choose a page in this document.");
    if (step.mode === "new") {
      const neighbor = pages[index] ?? pages[index - 1];
      pages.splice(index, 0, {
        id: crypto.randomUUID(),
        original: null,
        template: neighbor.original ?? neighbor.template ?? 0,
      });
    }
    const carried =
      own &&
      step.mode === "move" &&
      step.page !== undefined &&
      !step.anchor &&
      step.width === undefined &&
      step.height === undefined;
    if (carried) pages.splice(index, 0, ...pages.splice(home, 1));
    const pageId = pages[index].id;
    // The picture is leaving its own page, so an empty one isn't left behind.
    if (own && !carried && (step.mode === "delete" || index !== home)) {
      if (pages.length === 1)
        throw Error("This is the only page, so it can’t be removed.");
      pages.splice(home, 1);
      if (home < index || index >= pages.length) index--;
    }
    layers = layers.filter((l) => l.id !== id);
    if (step.mode !== "delete") layers.push({ id, source, pageId });
    selected = step.mode === "delete" ? undefined : id;
    changes.push({
      step,
      id,
      source,
      pageId,
      index: Math.max(0, index),
      pages: pages.slice(),
      ...(carried ? { carried } : {}),
    });
  }
  return { changes, pages, compress, target: compress?.targetKB };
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
  const inset = step.mode === "new" ? (step.margin ?? 0) : 0;
  if (2 * inset >= Math.min(width, height))
    throw Error("Reduce the page margin to fit this image.");
  const w = explicit
    ? Math.min(
        (step.width ?? Infinity) / width,
        ((step.height ?? Infinity) / height) * aspect,
      )
    : old && old.pageId === pageId
      ? scale * (step.mode === "rotate" ? (old.h * height) / width : old.w)
      : step.mode === "new"
        ? Math.min(1 - (2 * inset) / width, (1 - (2 * inset) / height) * aspect)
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
      x:
        step.mode === "new"
          ? (1 - size) / 2
          : Math.max(0, Math.min(1 - size, cx - size / 2)),
      y:
        step.mode === "new"
          ? Math.max(0, (1 - h) / 2)
          : Math.max(0, Math.min(1 - h, cy - h / 2)),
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
    proposal.w > 1.000001 ||
    proposal.h > 1.000001 ||
    proposal.x < 0 ||
    proposal.y < 0 ||
    proposal.x + proposal.w > 1.000001 ||
    proposal.y + proposal.h > 1.000001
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
