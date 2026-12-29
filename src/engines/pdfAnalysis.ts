import {
  PDFDocument,
  PDFName,
  PDFDict,
  PDFRawStream,
  PDFArray,
  PDFRef,
  type PDFObject,
} from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { regions } from "@/lib/pdfRegions";
import { mediaFingerprint, sameBytes } from "./mediaBytes";

const sources = new WeakMap<Uint8Array, Promise<PDFDocument>>();
export function pdfSource(bytes: Uint8Array) {
  if (!sources.has(bytes))
    sources.set(bytes, PDFDocument.load(bytes, { updateMetadata: false }));
  return sources.get(bytes)!;
}
const key = PDFName.of;

// Count the same literal markers without allocating a Latin-1 string and
// substrings for the entire document, which can include binary image data.
const xref = new TextEncoder().encode("startxref");
function revisionCount(bytes: Uint8Array) {
  let count = 0;
  for (let pos = 0; pos <= bytes.length - xref.length; ) {
    const at = bytes.indexOf(xref[0]!, pos);
    if (at === -1 || at > bytes.length - xref.length) break;
    let i = 1;
    while (i < xref.length && bytes[at + i] === xref[i]) i++;
    if (i === xref.length) count++;
    pos = at + (i === xref.length ? i : 1);
  }
  return count;
}

export function inventory(doc: PDFDocument, bytes: Uint8Array) {
  const objects = doc.context.enumerateIndirectObjects();
  let signed = false;
  const reachable = new Set<PDFRef>();
  const pending: (PDFObject | undefined)[] = Object.values(
    doc.context.trailerInfo,
  );
  while (pending.length) {
    const v = pending.pop();
    if (v instanceof PDFRef) {
      if (!reachable.has(v)) {
        reachable.add(v);
        pending.push(doc.context.lookup(v));
      }
    } else if (v instanceof PDFArray) {
      for (const item of v.asArray()) pending.push(item);
    } else {
      const d = v instanceof PDFRawStream ? v.dict : v;
      if (d instanceof PDFDict) {
        if (d.has(key("ByteRange")) || d.get(key("Type")) === key("Sig"))
          signed = true;
        for (const [, o] of d.entries()) pending.push(o);
      }
    }
  }
  const sizes = {
    images: 0,
    fonts: 0,
    forms: 0,
    metadata: 0,
    attachments: 0,
    otherStreams: 0,
    unreachable: 0,
  };
  const fonts = new Set<PDFObject>(),
    filters: Record<string, number> = Object.create(null);
  let subsets = 0,
    maps = 0,
    streams = 0;
  for (const [, o] of objects)
    if (o instanceof PDFDict) {
      for (const k of ["FontFile", "FontFile2", "FontFile3"]) {
        const f = o.lookup(key(k));
        if (f) fonts.add(f);
      }
      if (/^\/[A-Z]{6}\+/.test(String(o.get(key("BaseFont"))))) subsets++;
      if (o.has(key("ToUnicode"))) maps++;
    }
  const duplicates = new Map<PDFRef, PDFRef>(),
    seen = new Map<string, [PDFRef, PDFRawStream][]>();
  for (const [ref, o] of objects) {
    if (!reachable.has(ref)) {
      sizes.unreachable += o.sizeInBytes();
      continue;
    }
    if (!(o instanceof PDFRawStream)) continue;
    streams++;
    const d = o.dict,
      sub = d.get(key("Subtype")),
      type = d.get(key("Type"));
    const group = fonts.has(o)
      ? "fonts"
      : sub === key("Image")
        ? "images"
        : sub === key("Form")
          ? "forms"
          : type === key("Metadata")
            ? "metadata"
            : type === key("EmbeddedFile")
              ? "attachments"
              : "otherStreams";
    sizes[group] += o.contents.length;
    const filter = String(d.get(key("Filter")) ?? "raw");
    filters[filter] = (filters[filter] ?? 0) + 1;
    if (
      (group === "images" || group === "fonts") &&
      !d.has(key("StructParent")) &&
      !d.has(key("StructParents")) &&
      !d.has(key("Metadata"))
    ) {
      // Equal dimensions and lengths are common in scans. A sparse key
      // narrows the search, but only exact bytes can authorize a rewrite.
      const id = group + ":" + d.toString() + ":" + mediaFingerprint(o.contents, 4096);
      const bucket = seen.get(id);
      const prev = bucket?.find(([, stream]) => sameBytes(o.contents, stream.contents));
      if (prev)
        duplicates.set(ref, prev[0]);
      else if (bucket) bucket.push([ref, o]);
      else seen.set(id, [[ref, o]]);
    }
  }
  const catalog = doc.catalog;
  return {
    sizes,
    streams,
    filters,
    subsets,
    maps,
    signed,
    duplicates,
    pages: doc.getPageCount(),
    forms: catalog.has(key("AcroForm")),
    links: doc
      .getPages()
      .reduce((n, p) => n + (p.node.Annots()?.size() ?? 0), 0),
    attachments:
      !!sizes.attachments ||
      catalog.has(key("AF")) ||
      !!catalog.lookupMaybe(key("Names"), PDFDict)?.has(key("EmbeddedFiles")),
    revisions: bytes.length < 16000000 ? revisionCount(bytes) : undefined,
  };
}
export type Run = {
  x: number;
  y: number;
  width: number;
  size: number;
  text: string;
  family: string;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  spacing?: number;
  wordSpacing?: number;
  scale?: number;
  rotation?: number;
  z?: number;
  weight?: number;
  density?: number;
  /** Usual thickness of the printed strokes, in points. */
  stem?: number;
  /** How far the letters lean to the right, as a ratio of their height. */
  slant?: number;
  /** Empty stretches inside the word, from left to right. */
  gaps?: [number, number][];
  sourceFont?: string;
  url?: string;
  underline?: boolean;
  divider?: boolean;
  matrix?: number[];
  fontId?: string;
  confidence?: number;
  lineId?: number;
  inkHeight?: number;
  ascent?: number;
  descent?: number;
};
export type Box = { x: number; y: number; width: number; height: number };
const cache = new WeakMap<
  Uint8Array,
  Map<number, Promise<Awaited<ReturnType<typeof inspect>>>>
>();
export function analyzePage(
  bytes: Uint8Array,
  reader: PDFDocumentProxy,
  i: number,
) {
  const pages =
    cache.get(bytes) ?? new Map<number, ReturnType<typeof inspect>>();
  cache.set(bytes, pages);
  if (!pages.has(i)) {
    if (pages.size >= 40) pages.delete(pages.keys().next().value!);
    pages.set(
      i,
      inspect(bytes, reader, i).catch((e) => {
        pages.delete(i);
        throw e;
      }),
    );
  }
  return pages.get(i)!;
}
async function inspect(bytes: Uint8Array, reader: PDFDocumentProxy, i: number) {
  const api =
    typeof window === "undefined"
      ? await import("pdfjs-dist/legacy/build/pdf.mjs")
      : await import("pdfjs-dist");
  const { OPS, Util } = api;
  const p = await reader.getPage(i + 1),
    view = p.getViewport({ scale: 1 });
  const { width, height } = view;
  const { text, ops, links, items, faces } = await regions(
    await pdfSource(bytes),
    i,
    p,
    api,
  );
  type PathBox = Box & { color?: string; z?: number };
  const rules: PathBox[] = [],
    vertical: PathBox[] = [],
    fills: PathBox[] = [];
  let stroke = "#000000",
    fill = "#000000",
    weight = 1;
  const paint: { stroke: string; fill: string; weight: number }[] = [];
  const images: (Box & { z: number; object?: string; rotation: number })[] = [],
    stack: number[][] = [];
  let matrix = view.transform,
    inline = 0,
    forms = 0;
  for (const [j, op] of ops.fnArray.entries()) {
    const a = ops.argsArray[j] ?? [];
    if (op === OPS.setStrokeRGBColor && typeof a[0] === "string") stroke = a[0];
    if (op === OPS.setFillRGBColor && typeof a[0] === "string") fill = a[0];
    if (op === OPS.setLineWidth) weight = a[0];
    if (op === OPS.save || op === OPS.paintFormXObjectBegin) {
      stack.push(matrix);
      paint.push({ stroke, fill, weight });
      if (op === OPS.paintFormXObjectBegin) {
        forms++;
        if (a[0]) matrix = Util.transform(matrix, a[0]);
      }
    }
    if (op === OPS.restore || op === OPS.paintFormXObjectEnd) {
      matrix = stack.pop() ?? matrix;
      const prev = paint.pop();
      if (prev) ({ stroke, fill, weight } = prev);
    }
    if (op === OPS.transform) matrix = Util.transform(matrix, a);
    // PDF.js exposes the path bounds in user space, before the current transform.
    if (
      op === OPS.constructPath &&
      a[2]?.length === 4 &&
      rules.length < 300 &&
      [OPS.stroke, OPS.fill, OPS.eoFill].includes(a[0])
    ) {
      const [x0, y0, x1, y1] = a[2];
      const [u, v, w, h, dx, dy] = matrix;
      const color = a[0] === OPS.stroke ? stroke : fill;
      const thickness =
        a[0] === OPS.stroke
          ? Math.min(5, Math.abs(weight * Math.hypot(u, v)))
          : 0;
      const x = u * x0 + w * y0 + dx,
        y = v * x0 + h * y0 + dy,
        end = u * x1 + w * y1 + dx,
        bottom = v * x1 + h * y1 + dy;
      if (Math.abs(end - x) < 2 && Math.abs(bottom - y) > 10)
        vertical.push({
          x,
          y: Math.min(y, bottom),
          height: Math.abs(bottom - y),
          width: Math.max(thickness, Math.abs(end - x)),
          color,
          z: j,
        });
      if (Math.abs(bottom - y) < 2 && Math.abs(end - x) > 6)
        rules.push({
          x: Math.min(x, end),
          y,
          width: Math.abs(end - x),
          height: Math.max(thickness, Math.abs(bottom - y)),
          color,
          z: j,
        });
      // Only fill a simple axis-aligned rectangular path. Path bounds alone
      // cannot represent arbitrary figures or a logo.
      const path = a[1]?.[0];
      if (
        a[0] === OPS.fill &&
        path?.length === 13 &&
        path[0] === 0 &&
        path[3] === 1 &&
        path[6] === 1 &&
        path[9] === 1 &&
        path[12] === 4 &&
        ((path[2] === path[5] &&
          path[4] === path[7] &&
          path[8] === path[11] &&
          path[1] === path[10]) ||
          (path[1] === path[4] &&
            path[5] === path[8] &&
            path[7] === path[10] &&
            path[2] === path[11])) &&
        Math.abs(end - x) > 2 &&
        Math.abs(bottom - y) > 2 &&
        fills.length < 100 &&
        color !== "#ffffff"
      )
        fills.push({
          x: Math.min(x, end),
          y: Math.min(y, bottom),
          width: Math.abs(end - x),
          height: Math.abs(bottom - y),
          color,
          z: j,
        });
    }
    if (op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject) {
      if (op === OPS.paintInlineImageXObject) inline++;
      const [a, b, c, d, x, y] = matrix;
      images.push({
        z: j,
        object:
          typeof ops.argsArray[j]?.[0] === "string"
            ? ops.argsArray[j][0]
            : undefined,
        rotation: (Math.atan2(b, a) * 180) / Math.PI,
        x: x + Math.min(a, 0) + Math.min(c, 0),
        y: y + Math.min(b, 0) + Math.min(d, 0),
        width: Math.abs(a) + Math.abs(c),
        height: Math.abs(b) + Math.abs(d),
      });
    }
  }
  const styled = new Map(items.map((t) => [t.x + ":" + t.y, t]));
  const runs: Run[] = [];
  let bad = 0;
  for (const t of text.items) {
    if (!("str" in t) || !t.str.trim()) continue;
    const [a, b, c, d, x, y] = Util.transform(view.transform, t.transform);
    const size = Math.hypot(c, d) || Math.hypot(a, b) || t.height;
    const raw = t.str.trim();
    if (
      !Number.isFinite(x + y + size + t.width) ||
      !size ||
      /[\u0000-\u0008\ufffd\ue000-\uf8ff]/.test(raw)
    ) {
      bad++;
      continue;
    }
    const [, , , , u, v] = t.transform;
    const style = styled.get(u + ":" + v),
      face = faces.get(t.fontName);
    const link = links.find(
      (l) =>
        l.rect &&
        u >= l.rect[0] - 2 &&
        u <= l.rect[2] + 2 &&
        v >= l.rect[1] - 2 &&
        v <= l.rect[3] + 2 &&
        /^(https?:\/\/|mailto:)/i.test(l.url),
    );
    const metrics = text.styles[t.fontName];
    runs.push({
      x: a < 0 ? x - t.width : x,
      y,
      width: t.width,
      size,
      text: t.str,
      family: face?.asset
        ? "Latin Modern Roman"
        : face?.family || metrics?.fontFamily || "serif",
      bold: (face?.weight ?? 400) >= 600,
      italic: face?.italic,
      color: style?.color,
      spacing: style?.typography?.charSpacing,
      url: link?.url,
      matrix: t.transform,
      fontId: t.fontName,
      sourceFont: face?.name,
      weight: face?.weight,
      scale: Math.hypot(a, b) / size,
      rotation: (Math.atan2(b, a) * 180) / Math.PI,
      wordSpacing: style?.typography?.wordSpacing,
      z: runs.length,
      ascent: metrics?.ascent,
      descent: metrics?.descent,
    });
  }
  for (const rule of rules) {
    const label = runs.find(
      (r) =>
        Math.abs(r.x - rule.x) < 4 &&
        Math.abs(r.width - rule.width) < 6 &&
        rule.y >= r.y - 1 &&
        rule.y - r.y < r.size * 0.32,
    );
    if (label) label.underline = true;
    else if (rule.width > width * 0.45) {
      const previous = runs
        .filter((r) => rule.y >= r.y && rule.y - r.y < 16)
        .sort((a, b) => b.y - a.y)[0];
      if (
        previous &&
        !vertical.some(
          (v) =>
            v.y <= rule.y + 2 &&
            v.y + v.height >= rule.y - 2 &&
            Math.abs(v.x - rule.x) < 3,
        )
      )
        previous.divider = true;
    }
  }
  const scans = images.filter(
    (r) => r.width * r.height > width * height * 0.08,
  );
  const kind = bad
    ? "unreliable"
    : runs.length
      ? scans.length
        ? "mixed"
        : "native"
      : images.length
        ? "scan"
        : "unsupported";
  return {
    kind,
    width,
    height,
    rotation: p.rotate,
    faces,
    runs,
    scans,
    rules,
    vertical,
    images,
    fills,
    inline,
    forms,
    bad,
  };
}
