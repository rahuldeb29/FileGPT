import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFRawStream,
  StandardFonts,
  decodePDFRawStream,
} from "pdf-lib";
import type { Font } from "@pdf-lib/fontkit";
import type { Span } from "./pdfRuns";
type Western = Exclude<
  StandardFonts,
  StandardFonts.Symbol | StandardFonts.ZapfDingbats
>;
export type Face = {
  name: string;
  family: string;
  embedded: boolean;
  subset: boolean;
  weight: number;
  italic: boolean;
  fallback: Western;
  resource: string;
  fontId: string;
  file?: Uint8Array;
  asset?: string;
  codes: Map<string, { hex: string; width: number }>;
  codeSize: number;
};
export type Typography = {
  face: Face;
  matrix: number[];
  ascent: number;
  descent: number;
  lineHeight: number;
  charSpacing: number;
  wordSpacing: number;
  scale: number;
  direction: string;
  rotation: number;
  spans: Span[];
  original: string;
  bounds: number[];
  link?: number[];
};
const key = PDFName.of;
function descriptor(font?: PDFDict) {
  const child = font
    ?.lookupMaybe(key("DescendantFonts"), PDFArray)
    ?.lookupMaybe(0, PDFDict);
  return (child ?? font)?.lookupMaybe(key("FontDescriptor"), PDFDict);
}
const cache = new WeakMap<PDFRawStream, Uint8Array | null>();
// Only reuse standalone sfnt programs with an explicit unrestricted OS/2
// embedding field. Never register raw CFF, Type 1, or restricted programs.
function program(raw: PDFRawStream) {
  if (cache.has(raw)) return cache.get(raw) ?? undefined;
  cache.set(raw, null);
  try {
    const bytes = decodePDFRawStream(raw).decode();
    if (bytes.byteLength > 8000000) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (![0x00010000, 0x4f54544f].includes(view.getUint32(0))) return;
    let cmap = false,
      allowed = false;
    for (let i = 0; i < view.getUint16(4); i++) {
      const n = 12 + i * 16,
        tag = view.getUint32(n),
        offset = view.getUint32(n + 8);
      if (tag === 0x4f532f32) allowed = view.getUint16(offset + 8) === 0;
      if (tag === 0x636d6170) cmap = true;
    }
    if (cmap && allowed) {
      cache.set(raw, bytes);
      return bytes;
    }
  } catch {
    /* Incomplete embedded font. Keep the original PDF renderable. */
  }
}
export function identify(
  font: PDFDict | undefined,
  resource: string,
  fontId: string,
  hint: { name?: string; bold?: boolean; italic?: boolean; black?: boolean },
  generic: string,
): Face {
  const desc = descriptor(font);
  const field = (k: string) => Number(desc?.lookup(key(k))?.toString() ?? 0);
  const raw =
    desc?.lookupMaybe(key("FontName"), PDFName)?.decodeText() ??
    font?.lookupMaybe(key("BaseFont"), PDFName)?.decodeText() ??
    hint.name ??
    generic;
  const subset = /^[A-Z]{6}\+/.test(raw);
  const name = raw
    .replace(/^[A-Z]{6}\+/, "")
    .replace(/-Identity-[HV]$|-\d{4,}$/, "");
  const family =
    name
      .replace(
        /(?:[-,](?:Bold|Italic|Regular|Roman|Oblique|Medium|Light|Semibold|Black)\w*|(?:Bold|Italic|Oblique)(?:Italic|Oblique)?)(?:MT)?$/i,
        "",
      )
      .replace(/PSMT$|PS$/, "") || name;
  const flags = field("Flags");
  const weight =
    field("FontWeight") ||
    (/black|heavy/i.test(name) || hint.black
      ? 900
      : /bold|cmbx|cmssbx|cm(b|bxti)\d/i.test(name) ||
          hint.bold ||
          flags & 262144
        ? 700
        : 400);
  const italic = !!(
    field("ItalicAngle") ||
    flags & 64 ||
    hint.italic ||
    /italic|oblique|slanted|cm(?:ti|sl|bxti)|[-,]it$/i.test(name)
  );
  const modern = /lmroman|latinmodernroman|^cm(?:r|bx|ti|bxti|sl|b)\d/i.test(
    name,
  );
  const mono =
    !!(flags & 1) ||
    /mono|courier|cmtt|consolas/i.test(name) ||
    generic === "monospace";
  const serif =
    modern ||
    !!(flags & 2) ||
    /times|georgia|garamond|baskerville|cambria|palatino|bookman|liberationserif|notoserif/i.test(
      name,
    ) ||
    generic === "serif";
  const base = mono ? "Courier" : serif ? "Times" : "Helvetica";
  const bold = weight >= 600;
  const variant =
    (bold ? "Bold" : "") +
    (italic ? (base === "Times" ? "Italic" : "Oblique") : "");
  const fallback = (base +
    (variant ? "-" + variant : base === "Times" ? "-Roman" : "")) as Western;
  const stream =
    desc?.lookup(key("FontFile2")) ??
    desc?.lookup(key("FontFile3")) ??
    desc?.lookup(key("FontFile"));
  const file = stream instanceof PDFRawStream ? program(stream) : undefined;
  const asset = modern
    ? "lmroman" +
      (/12|17/.test(name) && !(bold && italic) ? "12" : "10") +
      "-" +
      (variant.toLowerCase() || "regular") +
      ".otf"
    : undefined;
  const type = font?.get(key("Subtype"))?.toString();
  const codeSize =
    type === "/Type0"
      ? font?.get(key("Encoding"))?.toString() === "/Identity-H"
        ? 2
        : 0
      : type === "/Type1" || type === "/TrueType"
        ? 1
        : 0;
  return {
    name,
    family,
    weight,
    italic,
    embedded: !!stream,
    subset,
    resource,
    fontId,
    file,
    asset,
    fallback,
    codes: new Map(),
    codeSize,
  };
}
const assets = new Map<string, Promise<Uint8Array>>();
const parsed = new WeakMap<Uint8Array, Promise<Font>>();
export function parseFont(data: Uint8Array) {
  if (!parsed.has(data))
    parsed.set(
      data,
      import("@pdf-lib/fontkit").then((m) => m.default.create(data)),
    );
  return parsed.get(data)!;
}
export function localFont(path: string) {
  if (!assets.has(path))
    assets.set(
      path,
      fetch(path)
        .then(async (response) => {
          if (!response.ok) throw Error("Local font unavailable.");
          return new Uint8Array(await response.arrayBuffer());
        })
        .catch((e) => {
          assets.delete(path);
          throw e;
        }),
    );
  return assets.get(path)!;
}
export function systemFamily(f: StandardFonts) {
  return f.startsWith("Times")
    ? '"Times New Roman", "Liberation Serif", serif'
    : f.startsWith("Courier")
      ? '"Courier New", monospace'
      : 'Arial, "Liberation Sans", sans-serif';
}
export async function resolveFace(
  face: Face | undefined,
  fallback: StandardFonts,
  text: string,
) {
  const inherit = face?.fallback === fallback ? face : undefined;
  const chars = [...text];
  async function supports(data: Uint8Array) {
    try {
      const f = await parseFont(data);
      return chars.every((c) => f.hasGlyphForCodePoint(c.codePointAt(0)!));
    } catch {
      return false;
    }
  }
  if (inherit?.file && (await supports(inherit.file)))
    return { data: inherit.file, label: inherit.name, approx: false };
  if (inherit?.asset) {
    const data = await localFont("/latin-modern/" + inherit.asset);
    if (await supports(data))
      return {
        data,
        label: inherit.asset.slice(0, -4),
        approx: inherit.name.toLowerCase() !== inherit.asset.slice(0, -4),
      };
  }
  if (
    /[^\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac]/u.test(
      text,
    )
  ) {
    const script = /[\u0400-\u04ff]/.test(text)
      ? "cyrillic"
      : /[\u0370-\u03ff]/.test(text)
        ? "greek"
        : "latin-ext";
    const data = await localFont("/fonts/" + script + ".woff");
    if (!(await supports(data)))
      throw Error(
        "The local fonts do not contain every replacement character.",
      );
    return { data, label: "Noto Sans", approx: true };
  }
  return {
    data: undefined,
    label: fallback,
    approx: !!inherit && inherit.name !== fallback,
  };
}
const registered = new WeakMap<Uint8Array, Promise<string>>();
let serial = 0;
export function register(data: Uint8Array) {
  if (!registered.has(data))
    registered.set(
      data,
      (async () => {
        const family = "ForgePDF" + ++serial;
        const face = await new FontFace(family, data.slice().buffer).load();
        document.fonts.add(face);
        return family;
      })(),
    );
  return registered.get(data)!;
}
