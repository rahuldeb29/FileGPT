import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Face } from "../pdfFaces";
import { readableFont } from "./cff";

/** Reads what a page actually paints: glyphs, paths and pictures in points from the top left. */

export type Box = { x: number; y: number; width: number; height: number };
export type Char = {
  text: string;
  x: number;
  /** Baseline. */
  y: number;
  width: number;
  size: number;
  /** Horizontal stretch of the text matrix. */
  stretch: number;
  font: string;
  color: string;
  angle: number;
  z: number;
  /** Index in the converted font program, for glyphs that have no usable character. */
  code: number;
};
export type Word = {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
  stretch: number;
  font: string;
  color: string;
  angle: number;
  z: number;
  /** Extra space after each letter, in points. */
  tracking: number;
  /** Letter widths without kerning, in ems. */
  advances: { text: string; width: number }[];
  url?: string;
  underline?: boolean;
  strike?: boolean;
  /** Lowercase letters drawn as small capitals. */
  smallCaps?: boolean;
  /** Distance above the line's baseline, for superscripts and subscripts. */
  shift?: number;
  /** Text made of live page numbers, in a header or footer. */
  fields?: { text: string; field?: "PAGE" | "NUMPAGES" }[];
};
export type Path = Box & {
  /** Drawing commands in page points: M x y, L x y, C x1 y1 x2 y2 x y, Z. */
  data: (string | number)[];
  fill?: string;
  stroke?: string;
  weight: number;
  dash?: boolean;
  alpha: number;
  z: number;
  rect: boolean;
};
export type Image = Box & {
  z: number;
  rotation: number;
  /** Size in pixels, to find the original file in the PDF. */
  pixels?: { width: number; height: number };
  /** Drawn the right way up, without mirroring. */
  upright: boolean;
  /** Parts hidden by the page's clipping, as shares of each side. */
  crop?: { left: number; top: number; right: number; bottom: number };
  /** The picture itself, when it was cut out of a scan. */
  data?: { bytes: Uint8Array; ext: "png" | "jpg" };
};
export type FontFacts = {
  face: Face;
  /** Pairs in this font are moved closer or further than their plain widths. */
  kerned: boolean;
  ligatures: boolean;
  space?: number;
  widths: Map<string, number>;
};
export type PageContent = {
  index: number;
  width: number;
  height: number;
  words: Word[];
  paths: Path[];
  images: Image[];
  fonts: Map<string, FontFacts>;
  /** Letters that could not be read as text or drawn as shapes. */
  unreadable: number;
  gradients: number;
  /** Text this module does not reconstruct: right to left or vertical writing. */
  unsupported: boolean;
};

type Matrix = number[];
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const at = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];
const hex = (value: unknown, fallback = "#000000") =>
  typeof value === "string" && /^#[\da-f]{6}$/i.test(value)
    ? value.toLowerCase()
    : fallback;
const privateUse = /[\ue000-\uf8ff]/;
const broken = /[\u0000-\u0008\u000e-\u001f\ufffd]/;
/** Families whose private characters Word can show, because every copy has them. */
const symbolFont = /^(?:symbol|wingdings|webdings|zapfdingbats)/i;
/** Fonts whose characters name a drawing, so typing them elsewhere shows a word or a box. */
const iconFont =
  /awesome|academicons|icomoon|glyphicons|ionicons|octicons|iconfont|lineicons|bootstrapicons|materialicons|materialsymbols|devicon|typicons|entypo|foundationicons/i;
const capsFont = /caps|smcp|csc\d|[a-z]sc(?:$|-)/i;

type RawGlyph = {
  unicode: string;
  fontChar: string;
  width: number;
  isSpace?: boolean;
  isInFont?: boolean;
};
type State = {
  ctm: Matrix;
  clip?: [number, number, number, number];
  fill: string;
  stroke: string;
  weight: number;
  dash: boolean;
  fillAlpha: number;
  strokeAlpha: number;
  font: string;
  size: number;
  direction: number;
  char: number;
  word: number;
  scale: number;
  leading: number;
  rise: number;
  mode: number;
};

function bounds(data: (string | number)[]) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let i = 0; i < data.length; i++) {
    if (typeof data[i] === "string") continue;
    const x = data[i] as number,
      y = data[++i] as number;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
/** True for one closed path with four square corners. */
function isRect(data: (string | number)[]) {
  const points: [number, number][] = [];
  for (let i = 0; i < data.length;) {
    const op = data[i];
    if (op === "Z") {
      i++;
      continue;
    }
    if (op === "C" || (op === "M" && i)) return false;
    points.push([data[i + 1] as number, data[i + 2] as number]);
    i += 3;
  }
  const last = points.at(-1),
    first = points[0];
  if (
    points.length === 5 &&
    Math.abs(last![0] - first[0]) < 0.05 &&
    Math.abs(last![1] - first[1]) < 0.05
  )
    points.pop();
  if (points.length !== 4) return false;
  return points.every((p, i) => {
    const q = points[(i + 1) % 4],
      r = points[(i + 2) % 4];
    const flat = Math.abs(p[1] - q[1]) < 0.05,
      upright = Math.abs(p[0] - q[0]) < 0.05;
    return (
      (flat && Math.abs(q[0] - r[0]) < 0.05) ||
      (upright && Math.abs(q[1] - r[1]) < 0.05)
    );
  });
}
function convert(raw: ArrayLike<number>, m: Matrix) {
  const out: (string | number)[] = [];
  let cx = 0,
    cy = 0;
  for (let i = 0; i < raw.length;) {
    const op = raw[i++];
    if (op === 4) {
      out.push("Z");
      continue;
    }
    if (op === 0 || op === 1) {
      out.push(op ? "L" : "M", ...at(m, raw[i], raw[i + 1]));
      cx = raw[i];
      cy = raw[i + 1];
      i += 2;
    } else if (op === 2) {
      out.push(
        "C",
        ...at(m, raw[i], raw[i + 1]),
        ...at(m, raw[i + 2], raw[i + 3]),
        ...at(m, raw[i + 4], raw[i + 5]),
      );
      cx = raw[i + 4];
      cy = raw[i + 5];
      i += 6;
    } else if (op === 3) {
      const [qx, qy, x, y] = [raw[i], raw[i + 1], raw[i + 2], raw[i + 3]];
      out.push(
        "C",
        ...at(m, cx + ((qx - cx) * 2) / 3, cy + ((qy - cy) * 2) / 3),
        ...at(m, x + ((qx - x) * 2) / 3, y + ((qy - y) * 2) / 3),
        ...at(m, x, y),
      );
      cx = x;
      cy = y;
      i += 4;
    } else return [];
  }
  return out;
}

type Reader = Pick<PDFDocumentProxy, "getPage">;
type FontObject = {
  name?: string;
  data?: Uint8Array;
  vertical?: boolean;
  fontMatrix?: number[];
};
export async function readContent(
  reader: Reader,
  index: number,
  faces: Map<string, Face>,
): Promise<PageContent> {
  const api =
    typeof window === "undefined"
      ? await import("pdfjs-dist/legacy/build/pdf.mjs")
      : await import("pdfjs-dist");
  const { OPS } = api;
  const page = await reader.getPage(index + 1);
  const view = page.getViewport({ scale: 1 });
  const [ops, notes] = await Promise.all([
    page.getOperatorList(),
    page.getAnnotations().catch(() => []),
  ]);
  const chars: Char[] = [];
  const paths: Path[] = [];
  const images: Image[] = [];
  const caps = new Map<string, { small: number; all: number }>();
  const seen = new Map<string, Char[]>();
  const fontObjects = new Map<string, FontObject>();
  const fontOf = (id: string) => {
    if (!fontObjects.has(id))
      fontObjects.set(
        id,
        page.commonObjs.has(id)
          ? (page.commonObjs.get(id) as FontObject)
          : ({} as FontObject),
      );
    return fontObjects.get(id)!;
  };
  let unreadable = 0,
    gradients = 0,
    unsupported = false;
  let state: State = {
    ctm: view.transform,
    fill: "#000000",
    stroke: "#000000",
    weight: 1,
    dash: false,
    fillAlpha: 1,
    strokeAlpha: 1,
    font: "",
    size: 0,
    direction: 1,
    char: 0,
    word: 0,
    scale: 1,
    leading: 0,
    rise: 0,
    mode: 0,
  };
  const stack: State[] = [];
  let tm: Matrix = [1, 0, 0, 1, 0, 0];
  let x = 0,
    y = 0,
    lineX = 0,
    lineY = 0,
    clipping = false;
  const move = (dx: number, dy: number) => {
    x = lineX += dx;
    y = lineY += dy;
  };
  const inside = (b: Box) =>
    !state.clip ||
    (b.x + b.width > state.clip[0] - 0.5 &&
      b.x < state.clip[2] + 0.5 &&
      b.y + b.height > state.clip[1] - 0.5 &&
      b.y < state.clip[3] + 0.5);

  for (const [z, op] of ops.fnArray.entries()) {
    const a = ops.argsArray[z] ?? [];
    switch (op) {
      case OPS.save:
        stack.push({ ...state });
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        state = stack.pop() ?? state;
        break;
      case OPS.paintFormXObjectBegin:
        stack.push({ ...state });
        if (a[0]) state.ctm = multiply(state.ctm, a[0]);
        break;
      case OPS.transform:
        state.ctm = multiply(state.ctm, a);
        break;
      case OPS.setLineWidth:
        state.weight = a[0];
        break;
      case OPS.setDash:
        state.dash = !!a[0]?.length;
        break;
      case OPS.setFillRGBColor:
        state.fill = hex(a[0]);
        break;
      case OPS.setStrokeRGBColor:
        state.stroke = hex(a[0]);
        break;
      case OPS.setGState:
        for (const [key, value] of a[0] ?? []) {
          if (key === "ca") state.fillAlpha = value;
          if (key === "CA") state.strokeAlpha = value;
          if (key === "LW") state.weight = value;
          if (key === "Font") {
            state.font = value[0];
            state.size = Math.abs(value[1]);
          }
        }
        break;
      case OPS.beginText:
        tm = [1, 0, 0, 1, 0, 0];
        x = y = lineX = lineY = 0;
        break;
      case OPS.setFont:
        state.font = a[0];
        state.size = Math.abs(a[1]);
        state.direction = a[1] < 0 ? -1 : 1;
        break;
      case OPS.setCharSpacing:
        state.char = a[0];
        break;
      case OPS.setWordSpacing:
        state.word = a[0];
        break;
      case OPS.setHScale:
        state.scale = a[0] / 100;
        break;
      case OPS.setLeading:
        state.leading = -a[0];
        break;
      case OPS.setTextRise:
        state.rise = a[0];
        break;
      case OPS.setTextRenderingMode:
        state.mode = a[0];
        break;
      case OPS.setTextMatrix:
        tm = Array.from((a.length === 6 ? a : a[0]) as ArrayLike<number>);
        x = y = lineX = lineY = 0;
        break;
      case OPS.moveText:
        move(a[0], a[1]);
        break;
      case OPS.setLeadingMoveText:
        state.leading = a[1];
        move(a[0], a[1]);
        break;
      case OPS.nextLine:
        move(0, state.leading);
        break;
      case OPS.showText: {
        const font = fontOf(state.font);
        if (font.vertical) unsupported = true;
        const m = multiply(state.ctm, tm);
        const wide = Math.hypot(m[0], m[1]),
          tall = Math.hypot(m[2], m[3]);
        const unit = state.size * (font.fontMatrix?.[0] ?? 0.001);
        const scale = state.scale * state.direction;
        const size = state.size * tall;
        const angle = (Math.atan2(m[1] * scale, m[0] * scale) * 180) / Math.PI;
        const fontName = (
          faces.get(state.font)?.name ??
          font.name ??
          ""
        ).replace(/^[A-Z]{6}\+/, "");
        const symbols = symbolFont.test(fontName);
        const icons = iconFont.test(fontName.replace(/[\s_-]/g, ""));
        const capsByName = capsFont.test(fontName);
        let run = 0;
        for (const g of a[0] as (RawGlyph | number | null)[]) {
          if (typeof g === "number") {
            run -= (g * state.size) / 1000;
            continue;
          }
          if (!g) continue;
          const advance = g.width * unit;
          const [px, py] = at(m, x + run * scale, y + state.rise);
          run += advance + state.char + (g.isSpace ? state.word : 0);
          // Mode 3 is the invisible layer of a scan, mode 7 only clips.
          if (state.mode === 3 || state.mode === 7 || size < 0.5) continue;
          if (state.fillAlpha < 0.02) continue;
          const text = (g.unicode ?? "").normalize("NFC");
          if (/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/.test(text))
            unsupported = true;
          const char: Char = {
            text: /[\ufb00-\ufb06]/.test(text) ? text.normalize("NFKC") : text,
            x: px,
            y: py,
            width: Math.abs(advance * scale * wide),
            size,
            stretch: tall ? Math.abs((wide * state.scale) / tall) : 1,
            font: state.font,
            color:
              state.mode === 1 || state.mode === 5 ? state.stroke : state.fill,
            angle: Math.abs(angle) < 0.05 ? 0 : angle,
            z,
            code: g.fontChar?.codePointAt(0) ?? 0,
          };
          if (
            px < -size ||
            px > view.width + size ||
            py < -size ||
            py > view.height + size * 2
          )
            continue;
          if (
            !text ||
            broken.test(text) ||
            (icons && text.trim()) ||
            /[\p{L}-]{6}/u.test(text) ||
            (privateUse.test(text) && !symbols)
          ) {
            const outline = await glyphPath(font, char, m, scale, state.size);
            if (outline) paths.push(outline);
            else if (char.width > 0.2) unreadable++;
            continue;
          }
          // Some writers paint a letter twice to thicken or shade it.
          const key = char.text + Math.round(px / 4) + ":" + Math.round(py / 4);
          const twin = seen
            .get(key)
            ?.find(
              (c) =>
                Math.abs(c.x - px) < size * 0.07 &&
                Math.abs(c.y - py) < size * 0.07 &&
                c.font === char.font &&
                char.text.trim(),
            );
          if (twin) continue;
          seen.set(key, [...(seen.get(key) ?? []), char]);
          chars.push(char);
          // Letters that normally hang below the line show whether these are small capitals.
          if (!capsByName && /^[gjpqy]$/.test(text)) {
            const look = lookOf(char);
            const vote = caps.get(look) ?? { small: 0, all: 0 };
            vote.all++;
            if (await smallCapital(font, char.code)) vote.small++;
            caps.set(look, vote);
          }
        }
        x += run * scale;
        break;
      }
      case OPS.clip:
      case OPS.eoClip:
        clipping = true;
        break;
      case OPS.shadingFill:
        gradients++;
        break;
      case OPS.constructPath: {
        const raw = a[1]?.[0] as ArrayLike<number> | undefined;
        const paint = a[0];
        const data = raw?.length ? convert(raw, state.ctm) : [];
        if (data.length) {
          const box = bounds(data);
          const strokes = [
            OPS.stroke,
            OPS.closeStroke,
            OPS.fillStroke,
            OPS.eoFillStroke,
            OPS.closeFillStroke,
            OPS.closeEOFillStroke,
          ].includes(paint);
          const fills = [
            OPS.fill,
            OPS.eoFill,
            OPS.fillStroke,
            OPS.eoFillStroke,
            OPS.closeFillStroke,
            OPS.closeEOFillStroke,
          ].includes(paint);
          const alpha = fills ? state.fillAlpha : state.strokeAlpha;
          if ((strokes || fills) && alpha > 0.02 && inside(box)) {
            const rect = isRect(data);
            const weight =
              Math.max(
                state.weight * Math.hypot(state.ctm[0], state.ctm[1]),
                strokes ? 0.25 : 0,
              ) || 0;
            let shape = { ...box, data };
            const c = state.clip;
            // A clipped rectangle is still a rectangle. Anything else keeps its outline.
            if (c && fills && rect) {
              const x0 = Math.max(box.x, c[0]),
                y0 = Math.max(box.y, c[1]);
              const x1 = Math.min(box.x + box.width, c[2]),
                y1 = Math.min(box.y + box.height, c[3]);
              shape = {
                x: x0,
                y: y0,
                width: Math.max(0, x1 - x0),
                height: Math.max(0, y1 - y0),
                data: rectangle(x0, y0, x1, y1),
              };
            }
            paths.push({
              ...shape,
              fill: fills ? state.fill : undefined,
              stroke: strokes ? state.stroke : undefined,
              weight,
              dash: state.dash,
              alpha,
              z,
              rect,
            });
          }
          if (clipping) {
            const c = state.clip ?? [-1e6, -1e6, 1e6, 1e6];
            state.clip = [
              Math.max(c[0], box.x),
              Math.max(c[1], box.y),
              Math.min(c[2], box.x + box.width),
              Math.min(c[3], box.y + box.height),
            ];
          }
        }
        clipping = false;
        break;
      }
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject: {
        const [m0, m1, m2, m3, dx, dy] = state.ctm;
        const box = {
          x: dx + Math.min(m0, 0) + Math.min(m2, 0),
          y: dy + Math.min(m1, 0) + Math.min(m3, 0),
          width: Math.abs(m0) + Math.abs(m2),
          height: Math.abs(m1) + Math.abs(m3),
        };
        if (inside(box) && box.width > 0.5 && box.height > 0.5) {
          const image: Image = {
            ...box,
            z,
            rotation: (Math.atan2(m1, m0) * 180) / Math.PI,
            upright: m0 > 0 && m3 < 0 && !m1 && !m2,
            pixels:
              typeof a[1] === "number" && typeof a[2] === "number"
                ? { width: a[1], height: a[2] }
                : undefined,
          };
          const c = state.clip;
          if (c && !m1 && !m2) {
            const x0 = Math.max(box.x, c[0]),
              y0 = Math.max(box.y, c[1]),
              x1 = Math.min(box.x + box.width, c[2]),
              y1 = Math.min(box.y + box.height, c[3]);
            if (box.width - (x1 - x0) > 0.75 || box.height - (y1 - y0) > 0.75) {
              image.crop = {
                left: (x0 - box.x) / box.width,
                top: (y0 - box.y) / box.height,
                right: (box.x + box.width - x1) / box.width,
                bottom: (box.y + box.height - y1) / box.height,
              };
              Object.assign(image, {
                x: x0,
                y: y0,
                width: x1 - x0,
                height: y1 - y0,
              });
            }
          }
          images.push(image);
        }
        break;
      }
    }
  }
  const fonts = new Map<string, FontFacts>();
  for (const id of new Set(chars.map((c) => c.font))) {
    const face = faces.get(id);
    if (face)
      fonts.set(id, {
        face,
        kerned: false,
        ligatures: false,
        widths: new Map(),
      });
  }
  measure(chars, fonts);
  const words = wordsOf(chars);
  for (const w of words) {
    const vote = caps.get(lookOf(w));
    if (vote && vote.small > vote.all / 2 && /\p{Ll}/u.test(w.text))
      w.smallCaps = true;
  }
  const links = notes
    .filter(
      (n) =>
        n.subtype === "Link" &&
        n.rect &&
        /^(https?:\/\/|mailto:|tel:)/i.test(n.url ?? n.unsafeUrl ?? ""),
    )
    .map((n) => {
      const [x0, y0] = view.convertToViewportPoint(n.rect[0], n.rect[1]);
      const [x1, y1] = view.convertToViewportPoint(n.rect[2], n.rect[3]);
      return {
        url: (n.url ?? n.unsafeUrl) as string,
        x0: Math.min(x0, x1) - 1,
        x1: Math.max(x0, x1) + 1,
        y0: Math.min(y0, y1) - 1,
        y1: Math.max(y0, y1) + 1,
      };
    });
  if (links.length)
    for (const w of words) {
      const cx = w.x + w.width / 2,
        cy = w.y - w.size * 0.3;
      w.url = links.find(
        (l) => cx >= l.x0 && cx <= l.x1 && cy >= l.y0 && cy <= l.y1,
      )?.url;
    }
  return {
    index,
    width: view.width,
    height: view.height,
    words,
    paths,
    images,
    fonts,
    unreadable,
    gradients,
    unsupported,
  };
}
export function rectangle(x0: number, y0: number, x1: number, y1: number) {
  return ["M", x0, y0, "L", x1, y0, "L", x1, y1, "L", x0, y1, "Z"];
}

/** Keyed by PDF.js's font object, which returns a new copy of its data on every read. */
const programs = new WeakMap<FontObject, Promise<OutlineFont | undefined>>();
type OutlineFont = {
  unitsPerEm: number;
  glyphForCodePoint(code: number): {
    id: number;
    path: {
      commands: { command: string; args: number[] }[];
      bbox: { minY: number; maxY: number };
    };
  };
};
const lookOf = (c: { font: string; size: number; color: string }) =>
  c.font + "|" + c.size.toFixed(1) + "|" + c.color;
function outlines(font: FontObject) {
  if (!programs.has(font)) {
    const { data } = font;
    programs.set(
      font,
      data?.length
        ? import("@pdf-lib/fontkit")
            .then(
              (kit) =>
                kit.default.create(
                  readableFont(data),
                ) as unknown as OutlineFont,
            )
            .catch(() => undefined)
        : Promise.resolve(undefined),
    );
  }
  return programs.get(font)!;
}
const capitals = new WeakMap<FontObject, Map<number, boolean>>();
/** Whether a letter with a tail, such as g or y, stands on the line and stays below full height. */
async function smallCapital(font: FontObject, code: number) {
  if (!code) return false;
  const known = capitals.get(font) ?? new Map<number, boolean>();
  capitals.set(font, known);
  if (!known.has(code)) {
    let small = false;
    const program = await outlines(font);
    try {
      const glyph = program?.glyphForCodePoint(code);
      if (program && glyph?.id) {
        const box = glyph.path.bbox;
        small =
          box.minY > program.unitsPerEm * -0.05 &&
          box.maxY > program.unitsPerEm * 0.3 &&
          box.maxY < program.unitsPerEm * 0.62;
      }
    } catch {
      // A damaged outline says nothing about the letter.
    }
    known.set(code, small);
  }
  return known.get(code)!;
}
/** Icon fonts have no characters Word can type, so their glyphs become editable shapes. */
async function glyphPath(
  font: FontObject,
  char: Char,
  m: Matrix,
  scale: number,
  size: number,
): Promise<Path | undefined> {
  if (!char.code || char.width < 0.2) return;
  const program = await outlines(font);
  if (!program) return;
  try {
    const glyph = program.glyphForCodePoint(char.code);
    if (!glyph?.id || !glyph.path.commands.length) return;
    const unit = size / program.unitsPerEm;
    const local: Matrix = [
      m[0] * unit * scale,
      m[1] * unit * scale,
      m[2] * unit,
      m[3] * unit,
      char.x,
      char.y,
    ];
    const raw: number[] = [];
    for (const { command, args } of glyph.path.commands)
      raw.push(
        { moveTo: 0, lineTo: 1, bezierCurveTo: 2, quadraticCurveTo: 3 }[
          command
        ] ?? 4,
        ...args,
      );
    const data = convert(raw, local);
    if (!data.length) return;
    return {
      ...bounds(data),
      data,
      fill: char.color,
      weight: 0,
      alpha: 1,
      z: char.z,
      rect: false,
    };
  } catch {
    return;
  }
}

const follows = (a: Char, b: Char) =>
  a.font === b.font &&
  a.angle === b.angle &&
  Math.abs(a.size - b.size) < 0.02 &&
  a.color === b.color;
/** Position along and across the writing direction. */
function along(c: { x: number; y: number }, angle: number): [number, number] {
  if (!angle) return [c.x, c.y];
  const r = (-angle * Math.PI) / 180;
  return [
    c.x * Math.cos(r) - c.y * Math.sin(r),
    c.x * Math.sin(r) + c.y * Math.cos(r),
  ];
}
/** Learns each font's letter widths, and whether its writer kerned or joined letters. */
function measure(chars: Char[], fonts: Map<string, FontFacts>) {
  const pairs = new Map<string, { all: number; moved: number }>();
  chars.forEach((c, i) => {
    const facts = fonts.get(c.font);
    if (!facts) return;
    const em = c.width / c.size / (c.stretch || 1);
    if (/^\s+$/.test(c.text)) facts.space ??= em;
    else if (!facts.widths.has(c.text)) facts.widths.set(c.text, em);
    if (/^f[filt]+$|^[ft]{2}$|^ti$/i.test(c.text)) facts.ligatures = true;
    const next = chars[i + 1];
    if (!next || !follows(c, next) || !c.text.trim() || !next.text.trim())
      return;
    const [ax, ay] = along(c, c.angle),
      [bx, by] = along(next, c.angle);
    const gap = (bx - ax - c.width) / c.size;
    if (Math.abs(by - ay) > c.size * 0.05 || Math.abs(gap) > 0.1) return;
    const count = pairs.get(c.font) ?? { all: 0, moved: 0 };
    count.all++;
    if (Math.abs(gap) > 0.009) count.moved++;
    pairs.set(c.font, count);
  });
  for (const [id, { all, moved }] of pairs)
    fonts.get(id)!.kerned = moved > 1 && moved / all > 0.02;
}
/** Groups letters into words by their real gaps, allowing for letter-spaced text. */
export function wordsOf(chars: Char[]): Word[] {
  const words: Word[] = [];
  for (let i = 0; i < chars.length;) {
    const run = [chars[i]];
    let [px, py] = along(chars[i], chars[i].angle);
    let j = i + 1;
    for (; j < chars.length; j++) {
      const prev = chars[j - 1],
        c = chars[j];
      const [cx, cy] = along(c, c.angle);
      if (
        !follows(prev, c) ||
        Math.abs(cy - py) > c.size * 0.02 + 0.05 ||
        cx < px - c.size * 0.3
      )
        break;
      run.push(c);
      px = cx;
      py = cy;
    }
    i = j;
    const angle = run[0].angle,
      size = run[0].size;
    const starts = run.map((c) => along(c, angle)[0]);
    const gaps: number[] = [];
    run.forEach((c, k) => {
      if (k + 1 < run.length && c.text.trim() && run[k + 1].text.trim())
        gaps.push((starts[k + 1] - starts[k] - c.width) / size);
    });
    // Letter spacing shows as the same extra gap between almost every pair.
    const sorted = [...gaps].sort((a, b) => a - b);
    const typical = sorted[Math.floor(sorted.length / 2)] ?? 0,
      low = sorted[Math.floor(sorted.length * 0.15)] ?? 0;
    const spaced =
      gaps.length >= 3 &&
      ((typical > 0.035 && low > typical * 0.5) ||
        (typical < -0.012 &&
          sorted[Math.floor(sorted.length * 0.85)] < typical * 0.5));
    const tracking = spaced ? typical : 0;
    // Tight justified lines have narrow spaces, but still clearly wider than any kerning.
    const between = gaps.map((g) => g - tracking);
    const limit =
      between.filter((g) => g > 0.1).length > 1 &&
      !between.some((g) => g > 0.06 && g <= 0.1)
        ? 0.1
        : 0.135;
    let word: Char[] = [];
    const flush = () => {
      if (!word.length) return;
      const first = word[0],
        last = word.at(-1)!;
      const start = along(first, angle)[0],
        end = along(last, angle)[0] + last.width;
      words.push({
        text: word.map((c) => c.text).join(""),
        x: first.x,
        y: first.y,
        width: end - start,
        size,
        stretch: first.stretch,
        font: first.font,
        color: first.color,
        angle,
        z: first.z,
        tracking: tracking * size,
        advances: word.map((c) => ({
          text: c.text,
          width: c.width / size / (c.stretch || 1),
        })),
      });
      word = [];
    };
    run.forEach((c, k) => {
      if (!c.text.trim()) return flush();
      const prev = run[k - 1];
      if (
        word.length &&
        prev &&
        (starts[k] - starts[k - 1] - prev.width) / size > tracking + limit
      )
        flush();
      word.push(c);
    });
    flush();
  }
  return words;
}
