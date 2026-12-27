import { degrees, PDFDocument, type PDFImage } from "pdf-lib";
import { openPdf, renderPage } from "./pdfRender";
import { runDocJob } from "./docClient";
import { docOp } from "@/core/docs/ops";
import {
  fit,
  overlaps,
  clearArea,
  resolve,
  type Source,
  type Snapshot,
  type Layer,
  type Change,
} from "@/core/layers";
import type { Plan } from "@/core/plan";
import { documentCompression } from "@/core/workflow";
import { formatBytes } from "@/core/limits";
export type Event =
  | { type: "start"; labels: string[]; state: Snapshot }
  | { type: "focus"; change: Change }
  | { type: "region"; change: Change; layer: Layer }
  | { type: "commit"; change: Change; state: Snapshot }
  | { type: "compress"; input: number; target?: number }
  | { type: "progress"; fraction: number; message: string }
  | { type: "candidate"; bytes: number }
  | { type: "completed"; state: Snapshot }
  | { type: "cancelled" | "failed"; message: string };
export type Review = { layer: Layer; index: number; state: Snapshot };

async function encode(
  bitmap: ImageBitmap,
  w: number,
  h: number,
  quality: number,
  opaque: boolean,
) {
  const scale = Math.min(
    1,
    Math.max(w / bitmap.width, h / bitmap.height),
    2200 / Math.max(bitmap.width, bitmap.height),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let alpha = false;
  if (!opaque) {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < pixels.length; i += 4)
      if (pixels[i] < 255) {
        alpha = true;
        break;
      }
  }
  const blob = await new Promise<Blob>((ok, fail) =>
    canvas.toBlob(
      (b) => (b ? ok(b) : fail(Error("Image encoding failed."))),
      alpha ? "image/png" : "image/jpeg",
      quality,
    ),
  );
  canvas.width = canvas.height = 0;
  return { alpha, bytes: await blob.arrayBuffer() };
}

// The bitmap map and quality mode are fixed for the lifetime of a command.
// PDFImage objects belong to a specific document, so share only encoded bytes.
function layerEncoder(images: Source[]) {
  const opaque = new Set(
    images
      .filter(
        ({ bytes }) => bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
      )
      .map((i) => i.id),
  );
  const cache = new Map<string, Awaited<ReturnType<typeof encode>>>();
  let used = 0;
  return async (
    id: string,
    bitmap: ImageBitmap,
    w: number,
    h: number,
    quality: number,
  ) => {
    const key = JSON.stringify([id, w, h, quality]);
    const hit = cache.get(key);
    if (hit) return hit;
    const result = await encode(bitmap, w, h, quality, opaque.has(id));
    const size = result.bytes.byteLength;
    if (size <= 16 * 1024 * 1024) {
      while (used + size > 16 * 1024 * 1024) {
        const oldest = cache.keys().next().value!;
        used -= cache.get(oldest)!.bytes.byteLength;
        cache.delete(oldest);
      }
      cache.set(key, result);
      used += size;
    }
    return result;
  };
}

// Rebuild from the pristine source. An edit can never leave the old image underneath it.
async function exportLayers(
  base: Source,
  state: Snapshot,
  bitmaps: Map<string, ImageBitmap>,
  encoded: ReturnType<typeof layerEncoder>,
  signal: AbortSignal,
  low = false,
) {
  const doc = await PDFDocument.load(base.bytes, { updateMetadata: false });
  const cache = new Map<string, PDFImage>();
  for (const [index, p] of state.pages.entries()) {
    signal.throwIfAborted();
    const page =
      p.original === null ? doc.insertPage(index, p.size!) : doc.getPage(index);
    const { x, y, width: w, height: h } = page.getCropBox();
    const rot = ((page.getRotation().angle % 360) + 360) % 360;
    const [vw, vh] = rot % 180 ? [h, w] : [w, h];
    for (const l of state.layers.filter((a) => a.pageId === p.id)) {
      const bw = vw * l.w,
        bh = vh * l.h;
      const [width, height] = l.turn % 2 ? [bh, bw] : [bw, bh];
      const cx = (l.x + l.w / 2) * vw,
        cy = (l.y + l.h / 2) * vh;
      const [px, py] =
        rot === 90
          ? [cy, cx]
          : rot === 180
            ? [w - cx, cy]
            : rot === 270
              ? [w - cy, h - cx]
              : [cx, h - cy];
      const angle = rot - l.turn * 90,
        rad = (angle * Math.PI) / 180;
      const key = [l.source, Math.round(width), Math.round(height)].join("/");
      let asset = cache.get(key);
      if (!asset) {
        const factor = low ? 0.75 : 2;
        const result = await encoded(
          l.source,
          bitmaps.get(l.source)!,
          width * factor,
          height * factor,
          low ? 0.54 : 0.9,
        );
        asset = await (result.alpha
          ? doc.embedPng(result.bytes)
          : doc.embedJpg(result.bytes));
        cache.set(key, asset);
      }
      page.drawImage(asset, {
        width,
        height,
        rotate: degrees(angle),
        x: x + px - (width * Math.cos(rad) - height * Math.sin(rad)) / 2,
        y: y + py - (width * Math.sin(rad) + height * Math.cos(rad)) / 2,
      });
    }
  }
  const bytes = await doc.save({ useObjectStreams: true });
  await validate(bytes, state.pages.length);
  return bytes;
}
async function validate(bytes: Uint8Array, count: number) {
  const check = await PDFDocument.load(bytes, { updateMetadata: false });
  if (check.getPageCount() !== count)
    throw Error("Page count changed during export.");
  for (const page of check.getPages())
    if (!page.getWidth() || !page.getHeight()) throw Error("Invalid PDF page.");
}
export async function compose(
  base: Source,
  images: Source[],
  start: Snapshot,
  plan: Plan,
  signal: AbortSignal,
  send: (e: Event) => void | Promise<void>,
  review?: (proposal: Review) => Promise<Layer>,
  manual?: Layer,
  low = false,
) {
  const { changes, compress, target } = resolve(plan, images, start);
  if (!changes.length && !compress)
    throw Error("Specify an edit or a compression target.");
  const settings = compress
    ? docOp("pdf-compress")!.params.parse({
        ...documentCompression({
          ...compress,
          // "Under 700 KB" excludes exactly 700 KB.
          ...(target
            ? { targetKB: Math.max(1, Math.ceil(target * 1024) - 1) / 1024 }
            : {}),
        }),
        rasterize: false,
      })
    : null;
  if (manual && changes.length === 1) changes[0].manual = manual;
  const emit = (e: Event) => {
    signal.throwIfAborted();
    return send(e);
  };
  emit({
    type: "start",
    state: start,
    labels: [
      "Analyze files",
      ...changes.map((c) => {
        const name = images.find((i) => i.id === c.source)?.name ?? "image";
        const page = " page " + (c.index + 1);
        return {
          new: "Insert " + name + " as" + page,
          insert: "Place " + name + " on" + page,
          move: "Move " + name + " to" + page,
          delete: "Remove " + name,
          rotate: "Rotate " + name,
          smaller: "Make " + name + " smaller",
          larger: "Make " + name + " larger",
          left: "Move " + name + " left",
          right: "Move " + name + " right",
        }[c.step.mode];
      }),
      ...(compress ? ["Compress PDF"] : []),
      "Validate the finished PDF",
    ],
  });
  const bitmaps = new Map<string, ImageBitmap>();
  const encoded = layerEncoder(images);
  let state = start;
  const reader = changes.length || low ? await openPdf(base.bytes) : null;
  try {
    if (reader) {
      const needed = new Set(
        [...start.layers, ...changes].map((l) => l.source),
      );
      for (const image of images) {
        signal.throwIfAborted();
        if (needed.has(image.id))
          bitmaps.set(
            image.id,
            await createImageBitmap(new Blob([image.bytes.slice().buffer])),
          );
      }
      const masks = new Map<number, ReturnType<typeof clearArea>>();
      for (const change of changes) {
        emit({ type: "focus", change });
        const order = change.pages;
        const page = order[change.index];
        const old = state.layers.find((l) => l.id === change.id);
        const layers = state.layers.filter((l) => l.id !== change.id);
        if (change.carried) {
          await emit({ type: "region", change, layer: old! });
          layers.push(old!);
        } else if (change.step.mode !== "delete") {
          const proxy = await reader.doc.getPage(
            (page.original ?? page.template ?? 0) + 1,
          );
          const viewport = proxy.getViewport({
            scale: 1,
            rotation: proxy.rotate,
          });
          const bitmap = bitmaps.get(change.source)!;
          if (change.step.mode === "new") {
            const neighbor = state.pages[change.index] ?? state.pages.at(-1);
            const padding = 2 * (change.step.margin ?? 0);
            page.size =
              change.step.pageSize === "image"
                ? [
                    bitmap.width * 0.75 + padding,
                    bitmap.height * 0.75 + padding,
                  ]
                : (neighbor?.size ?? [viewport.width, viewport.height]);
          }
          const [width, height] = page.size ?? [
            viewport.width,
            viewport.height,
          ];
          if (page.original !== null && !masks.has(page.original)) {
            const canvas = await renderPage(
              reader.doc,
              page.original,
              Math.min(1, 800 / Math.max(width, height)),
            );
            const data = canvas
              .getContext("2d")!
              .getImageData(0, 0, canvas.width, canvas.height);
            masks.set(
              page.original,
              clearArea(data.data, data.width, data.height),
            );
            canvas.width = canvas.height = 0;
          }
          const test = fit(
            change,
            old,
            bitmap.width / bitmap.height,
            width,
            height,
            (b) =>
              (page.original === null || masks.get(page.original)!(b)) &&
              !layers.some((l) => l.pageId === page.id && overlaps(b, l)),
          );
          let layer = test.layer;
          if (test.review) {
            signal.throwIfAborted();
            if (!review)
              throw Error(
                "No clear area found. Review placement in the workspace.",
              );
            layer = await review({ layer, index: change.index, state });
          }
          await emit({ type: "region", change, layer });
          signal.throwIfAborted();
          layers.push(layer);
        }
        const next = {
          pages: order,
          layers,
          selected: change.step.mode === "delete" ? undefined : change.id,
          bytes: base.bytes,
        };
        signal.throwIfAborted();
        state = {
          ...next,
          bytes: await exportLayers(base, next, bitmaps, encoded, signal, low),
        };
        emit({ type: "commit", change, state });
      }
      if (low && !changes.length)
        state = {
          ...state,
          bytes: await exportLayers(
            base,
            state,
            bitmaps,
            encoded,
            signal,
            true,
          ),
        };
    }
    if (compress) {
      emit({ type: "compress", input: state.bytes.length, target });
      try {
        const job = runDocJob(
          "pdf-compress",
          [{ name: base.name, kind: "pdf", bytes: state.bytes }],
          settings,
          (fraction, message) => {
            if (!signal.aborted) send({ type: "progress", fraction, message });
          },
        );
        const abort = () => job.cancel();
        signal.addEventListener("abort", abort, { once: true });
        const result = await job.promise.finally(() =>
          signal.removeEventListener("abort", abort),
        );
        const candidate = result.outputs[0].bytes;
        await validate(candidate, state.pages.length);
        emit({ type: "candidate", bytes: candidate.length });
        const bytes = [
          state.bytes,
          candidate,
          ...(!changes.length ? [start.bytes] : []),
        ].reduce((a, b) => (a.length <= b.length ? a : b));
        state = {
          ...state,
          bytes,
          target,
          warning:
            target && bytes.length >= target * 1024
              ? `Above target. You asked for less than ${formatBytes(target * 1024)} and the smallest result is ${formatBytes(bytes.length)}. Text and vectors are untouched. Raise the limit, or reduce the image resolution further.`
              : undefined,
        };
      } catch (e) {
        signal.throwIfAborted();
        state = {
          ...state,
          target,
          warning:
            "Compression failed. The edited PDF is intact. " +
            (e instanceof Error ? e.message : "Try again."),
        };
      }
    }
    await validate(state.bytes, state.pages.length);
    emit({ type: "completed", state });
    return state;
  } finally {
    reader?.close();
    for (const bitmap of bitmaps.values()) bitmap.close();
  }
}

import { opAcceptsFiles } from "@/core/docs/ops";
import { original } from "@/core/layers";
import type { RunInput } from "@/engines/run";
import type { Progress, ValidatedResult } from "@/engines/types";
export async function composeFiles(
  inputs: readonly RunInput[],
  params: unknown,
  signal: AbortSignal,
  progress: Progress,
): Promise<ValidatedResult> {
  const op = docOp("pdf-compose")!;
  if (
    !opAcceptsFiles(
      op,
      inputs.map((i) => i.kind),
    )
  )
    throw Error("Choose one PDF and JPEG, PNG or WebP images.");
  const start = performance.now();
  const sources = inputs.map((i, n) => ({ ...i, id: "input-" + n }));
  const base = sources.find((i) => i.kind === "pdf")!;
  const doc = await PDFDocument.load(base.bytes, { updateMetadata: false });
  const result = await compose(
    base,
    sources.filter((i) => i !== base),
    original(base, doc.getPageCount()),
    (op.params.parse(params) as { plan: Plan }).plan,
    signal,
    (e) => {
      if (e.type === "progress") progress(e.fraction, e.message);
    },
  );
  const { validateOutputs } = await import("@/engines/run");
  const value = {
    outputs: [
      {
        bytes: result.bytes,
        name: base.name.replace(/\.pdf$/i, "") + "-edited.pdf",
        mime: "application/pdf",
      },
    ],
    notes: result.warning ? [result.warning] : [],
    facts: { Pages: result.pages.length },
  };
  return {
    ...value,
    inputBytes: inputs.reduce((s, i) => s + i.bytes.length, 0),
    outputBytes: result.bytes.length,
    durationMs: performance.now() - start,
    validation: await validateOutputs(op.id, value),
  };
}
