/**
 * Finds pages and slides by what is on them: blank ones, repeats, or one with a given title.
 * Everything is read from the file. When a page can't be judged, it counts as not found.
 */
import type { UKind } from "@/core/docs/kinds";
import { slideParts } from "@/engines/office";
import {
  decodeXml,
  getXml,
  readPkg,
  readRels,
  resolveTarget,
} from "@/engines/ooxml";

export type Wanted =
  | { readonly find: "blank" | "duplicate" }
  | { readonly find: "titled"; readonly title: string };

const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const holds = (title: string, wanted: string) =>
  ` ${plain(title)} `.includes(` ${plain(wanted)} `);

/** Zero-based positions, in order. Of repeated pages the first one is not listed. */
export async function findPages(
  kind: UKind,
  bytes: Uint8Array,
  wanted: Wanted,
  progress: (message: string) => void = () => {},
  signal?: AbortSignal,
): Promise<number[]> {
  return kind === "pptx"
    ? findSlides(bytes, wanted)
    : findPdfPages(bytes, wanted, progress, signal);
}

const texts = (xml: string) =>
  [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)]
    .map((m) => decodeXml(m[1]!))
    .join(" ");

export function findSlides(bytes: Uint8Array, wanted: Wanted): number[] {
  const pkg = readPkg(bytes, "deck.pptx");
  const slides = slideParts(pkg).map((part) => ({
    part,
    xml: getXml(pkg, part) ?? "",
  }));
  const numbers = (test: (s: (typeof slides)[number]) => boolean) =>
    slides.flatMap((s, i) => (test(s) ? [i] : []));
  if (wanted.find === "titled")
    return numbers(({ xml }) =>
      [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].some(
        ([shape]) =>
          /<p:ph\b[^>]*\btype="(?:title|ctrTitle)"/.test(shape) &&
          holds(texts(shape), wanted.title),
      ),
    );
  if (wanted.find === "blank")
    return numbers(
      ({ xml }) =>
        !!xml &&
        !texts(xml).trim() &&
        !/<(?:p:pic|p:graphicFrame|p:cxnSp|p:contentPart|a:blip|a:fld)\b/.test(
          xml,
        ) &&
        // Empty placeholders don't show. A shape somebody drew does.
        [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].every(([s]) =>
          /<p:ph\b/.test(s),
        ),
    );
  const seen = new Set<string>();
  return numbers(({ part, xml }) => {
    const targets = new Map(
      readRels(pkg, part).map((r) => [
        r.id,
        r.external
          ? r.target
          : print(pkg.get(resolveTarget(part, r.target)) ?? new Uint8Array()),
      ]),
    );
    const key = xml
      .replace(
        /<p:extLst>[\s\S]*?<\/p:extLst>|<a:extLst>[\s\S]*?<\/a:extLst>/g,
        "",
      )
      .replace(/(<p:cNvPr\b[^>]*?)\sid="\d+"/g, "$1")
      .replace(
        /\br:(\w+)="([^"]+)"/g,
        (_, name: string, id: string) => `${name}=${targets.get(id) ?? id}`,
      );
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
}
/** Tells files apart by length and content. */
function print(bytes: Uint8Array) {
  let a = 0x811c9dc5,
    b = 0x1000193;
  for (const v of bytes) {
    a = Math.imul(a ^ v, 0x01000193);
    b = Math.imul(b + v, 0x85ebca6b) ^ (b >>> 13);
  }
  return `${bytes.length}:${a >>> 0}:${b >>> 0}`;
}

/** Pixels that clearly differ from the page's own shade, ignoring the outer edge of a scan. */
export function inkShare(grey: Uint8Array, width: number, height: number) {
  const levels = new Uint32Array(256);
  for (const v of grey) levels[v]!++;
  let shade = 0;
  for (
    let left = grey.length / 2;
    shade < 255 && (left -= levels[shade]!) > 0;
    shade++
  );
  // A page filled with a dark colour is a design, not an empty sheet.
  if (shade < 190) return 1;
  const edge = Math.round(width * 0.02);
  let ink = 0;
  for (let y = edge; y < height - edge; y++)
    for (let x = edge; x < width - edge; x++)
      if (Math.abs(grey[y * width + x]! - shade) > 36) ink++;
  return ink / grey.length;
}
export function samePicture(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let differ = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > 24) differ++;
  return differ <= a.length * 0.00005;
}

async function findPdfPages(
  bytes: Uint8Array,
  wanted: Wanted,
  progress: (message: string) => void,
  signal?: AbortSignal,
): Promise<number[]> {
  const { missesPicture, openPdf, renderPage } = await import("./pdfRender");
  const { doc, close } = await openPdf(bytes);
  try {
    /** The page as brightness values, or null when part of it can't be drawn. */
    const look = async (i: number) => {
      const page = await doc.getPage(i + 1);
      const canvas = await renderPage(
        doc,
        i,
        600 / page.getViewport({ scale: 1 }).width,
      );
      const { width, height } = canvas;
      const whole = !missesPicture(canvas);
      const { data } = canvas
        .getContext("2d")!
        .getImageData(0, 0, width, height);
      canvas.width = canvas.height = 0;
      if (!whole) return null;
      const grey = new Uint8Array(width * height);
      for (let k = 0; k < grey.length; k++)
        grey[k] =
          (77 * data[k * 4]! +
            150 * data[k * 4 + 1]! +
            29 * data[k * 4 + 2]!) >>
          8;
      return { grey, width, height };
    };
    const found: number[] = [];
    const alike = new Map<string, number[]>();
    for (let i = 0; i < doc.numPages; i++) {
      signal?.throwIfAborted();
      progress(`Looking at page ${i + 1} of ${doc.numPages}`);
      const page = await doc.getPage(i + 1);
      const items = (await page.getTextContent()).items.flatMap((t) =>
        "str" in t ? [t] : [],
      );
      const text = items
        .map((t) => t.str)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (wanted.find === "blank") {
        if (text) continue;
        const seen = await look(i);
        if (seen && inkShare(seen.grey, seen.width, seen.height) < 0.0002)
          found.push(i);
      } else if (wanted.find === "titled") {
        const largest = Math.max(
          0,
          ...items.filter((t) => t.str.trim()).map((t) => t.height),
        );
        const title = items
          .filter((t) => t.height > largest * 0.97)
          .map((t) => t.str)
          .join(" ");
        if (title.length < 200 && holds(title, wanted.title)) found.push(i);
      } else {
        const { width, height } = page.getViewport({ scale: 1 });
        const key = `${Math.round(width)}x${Math.round(height)} ${text}`;
        alike.set(key, [...(alike.get(key) ?? []), i]);
      }
    }
    // Same words and same size: only then are the pages drawn and compared.
    for (const group of alike.values()) {
      if (group.length < 2) continue;
      const kept: Uint8Array[] = [];
      for (const i of group) {
        signal?.throwIfAborted();
        progress(`Comparing page ${i + 1}`);
        const seen = await look(i);
        if (!seen) continue;
        if (kept.some((k) => samePicture(k, seen.grey))) found.push(i);
        else if (kept.length < 200) kept.push(seen.grey);
      }
    }
    return found.sort((a, b) => a - b);
  } finally {
    close();
  }
}
