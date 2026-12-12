/**
 * PowerPoint slide preview model. DOM-free: runs in the preview worker and in Node tests.
 *
 * FileForge draws slide previews itself from the slide XML: positioned text (with theme fonts,
 * sizes and colours), solid/gradient fills, pictures, tables, lines and the master/layout
 * decoration behind each slide. It is a faithful *layout* preview, not PowerPoint's renderer:
 * effects, exact text metrics, charts, SmartArt and EMF/WMF pictures are not drawn, and each
 * slide lists what it leaves out so the UI can say so. Export never uses this model.
 *
 * XML is parsed without entity expansion; DOCTYPEs are refused; nothing external is fetched.
 */
import { XMLParser } from "fast-xml-parser";
import { JobFailure, jobError } from "@/core/contracts/job";
import {
  decodeXml,
  getXml,
  readPkg,
  readRels,
  resolveTarget,
  type Pkg,
  type Rel,
} from "./ooxml";
import { slideParts } from "./office";

/* ---------------------------------------------------------------- model */

export interface PreviewRun {
  readonly text: string;
  /** Points. */
  readonly size: number;
  readonly bold?: boolean | undefined;
  readonly italic?: boolean | undefined;
  readonly underline?: boolean | undefined;
  /** CSS colour. */
  readonly color?: string | undefined;
  readonly font?: string | undefined;
}

export interface PreviewPara {
  readonly runs: readonly PreviewRun[];
  readonly align: "l" | "ctr" | "r" | "just";
  readonly bullet: string | null;
  readonly level: number;
}

export interface Box {
  /** EMU, relative to the slide. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Degrees. */
  readonly rot: number;
  readonly flipH?: boolean | undefined;
  readonly flipV?: boolean | undefined;
}

export interface PreviewCell {
  readonly paras: readonly PreviewPara[];
  readonly fill: string | null;
  readonly span: number;
}

export type PreviewShape =
  | (Box & {
      readonly t: "shape";
      readonly geom: string;
      readonly fill: string | null;
      readonly line: string | null;
      readonly lineWidth: number;
      readonly paras: readonly PreviewPara[];
      readonly anchor: "t" | "ctr" | "b";
      /** Text insets, EMU: left, top, right, bottom. */
      readonly inset: readonly [number, number, number, number];
      readonly image?: string | undefined;
      /** Custom geometry as SVG paths in their own coordinate space. */
      readonly paths?:
        | readonly { w: number; h: number; d: string; fill: boolean }[]
        | undefined;
    })
  | (Box & { readonly t: "image"; readonly media: string })
  | (Box & {
      readonly t: "line";
      readonly color: string;
      readonly lineWidth: number;
    })
  | (Box & {
      readonly t: "table";
      readonly cols: readonly number[];
      readonly rows: readonly {
        readonly h: number;
        readonly cells: readonly PreviewCell[];
      }[];
    })
  | (Box & { readonly t: "placeholder"; readonly label: string });

export interface SlidePreview {
  readonly index: number;
  readonly title: string;
  /** All slide text, for fallbacks, search and screen readers. */
  readonly text: string;
  readonly hidden: boolean;
  readonly background: string;
  readonly backgroundImage: string | null;
  readonly shapes: readonly PreviewShape[];
  /** Content this preview does not draw, e.g. "chart", "SmartArt". */
  readonly notShown: readonly string[];
  /** False when the slide couldn't be read for preview (export is unaffected). */
  readonly ok: boolean;
  readonly hasNotes: boolean;
}

export interface PptxPreview {
  /** Slide size in EMU. */
  readonly width: number;
  readonly height: number;
  readonly slides: readonly SlidePreview[];
  /** Picture parts used by the previews, keyed by part path. */
  readonly media: Readonly<
    Record<string, { readonly mime: string; readonly bytes: Uint8Array }>
  >;
  readonly title: string;
  readonly masters: number;
}

/* ---------------------------------------------------------------- XML helpers */

type XNode = Record<string, unknown>;

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "",
  processEntities: false,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
});

function parse(xml: string): XNode[] {
  if (/<!DOCTYPE/i.test(xml.slice(0, 4000)))
    throw new JobFailure(
      jobError(
        "UNSUPPORTED_FORMAT",
        "This presentation contains a DOCTYPE, which FileForge doesn't process.",
      ),
    );
  return parser.parse(xml) as XNode[];
}

const tagOf = (n: XNode): string =>
  Object.keys(n).find((k) => k !== ":@") ?? "";
const kids = (n: XNode | undefined): XNode[] => {
  if (!n) return [];
  const v = n[tagOf(n)];
  return Array.isArray(v) ? (v as XNode[]) : [];
};
const at = (n: XNode | undefined, a: string): string | undefined =>
  n ? (n[":@"] as Record<string, string> | undefined)?.[a] : undefined;
const child = (n: XNode | undefined, t: string): XNode | undefined =>
  kids(n).find((c) => tagOf(c) === t);
const all = (n: XNode | undefined, t: string): XNode[] =>
  kids(n).filter((c) => tagOf(c) === t);
const path = (n: XNode | undefined, ...ts: string[]): XNode | undefined =>
  ts.reduce<XNode | undefined>((c, t) => child(c, t), n);
const num = (v: string | undefined, d = 0) => {
  const n = Number(v);
  return v !== undefined && Number.isFinite(n) ? n : d;
};
const textOf = (n: XNode | undefined): string =>
  kids(n)
    .map((c) => (typeof c["#text"] === "string" ? c["#text"] : ""))
    .join("");
const rootOf = (nodes: XNode[], t: string) => nodes.find((n) => tagOf(n) === t);

/* ---------------------------------------------------------------- colours */

/** Theme colours by name (dk1, accent1, tx1 after the master's colour map…), as bare hex. */
type Scheme = Readonly<Record<string, string>>;

function hexToHsl(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r
      ? (g - b) / d + (g < b ? 6 : 0)
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const f = (p: number, q: number, t: number) => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  let r = l;
  let g = l;
  let b = l;
  if (s !== 0) {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = f(p, q, h + 1 / 3);
    g = f(p, q, h);
    b = f(p, q, h - 1 / 3);
  }
  return [r, g, b]
    .map((v) =>
      Math.round(Math.max(0, Math.min(1, v)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
}

const PRESET: Readonly<Record<string, string>> = {
  black: "000000",
  white: "FFFFFF",
  red: "FF0000",
  green: "008000",
  blue: "0000FF",
  yellow: "FFFF00",
  gray: "808080",
};

/** A colour element (srgbClr, schemeClr, sysClr, prstClr) with its modifiers, as CSS. */
function colorOf(n: XNode | undefined, scheme: Scheme): string | null {
  if (!n) return null;
  const t = tagOf(n);
  let hex: string | undefined;
  if (t === "a:srgbClr") hex = at(n, "val");
  else if (t === "a:schemeClr") hex = scheme[at(n, "val") ?? ""];
  else if (t === "a:sysClr") hex = at(n, "lastClr") ?? PRESET.black;
  else if (t === "a:prstClr") hex = PRESET[at(n, "val") ?? ""];
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return null;
  const hsl = hexToHsl(hex);
  let l = hsl[2];
  let alpha = 1;
  for (const m of kids(n)) {
    const v = num(at(m, "val")) / 100000;
    const mt = tagOf(m);
    if (mt === "a:lumMod" || mt === "a:shade") l *= v;
    else if (mt === "a:lumOff") l += v;
    else if (mt === "a:tint") l += (1 - l) * (1 - v);
    else if (mt === "a:alpha") alpha = v;
  }
  if (alpha < 0.05) return null;
  const out = `#${hslToHex(hsl[0], hsl[1], Math.max(0, Math.min(1, l)))}`;
  return alpha < 0.99
    ? out +
        Math.round(alpha * 255)
          .toString(16)
          .padStart(2, "0")
    : out;
}

const firstColor = (n: XNode | undefined, scheme: Scheme) =>
  colorOf(
    kids(n).find((c) => tagOf(c).endsWith("Clr")),
    scheme,
  );

/** solidFill / gradFill (first stop) / pattFill (foreground) / noFill (null); undefined if unset. */
function fillOf(
  props: XNode | undefined,
  scheme: Scheme,
): string | null | undefined {
  if (!props) return undefined;
  if (child(props, "a:noFill")) return null;
  const solid = child(props, "a:solidFill");
  if (solid) return firstColor(solid, scheme);
  const grad = child(props, "a:gradFill");
  if (grad) return firstColor(path(grad, "a:gsLst", "a:gs"), scheme);
  const patt = child(props, "a:pattFill");
  if (patt) return firstColor(child(patt, "a:fgClr"), scheme);
  return undefined;
}

/* ---------------------------------------------------------------- parts */

interface Part {
  readonly path: string;
  readonly xml: XNode;
  readonly rels: readonly Rel[];
}

interface Master {
  readonly part: Part;
  readonly scheme: Scheme;
  readonly fonts: { readonly major: string; readonly minor: string };
}

interface Ctx {
  readonly pkg: Pkg;
  readonly master: Master;
  readonly layout: Part | null;
  readonly media: Map<string, { mime: string; bytes: Uint8Array }>;
  readonly notShown: Set<string>;
}

function loadPart(pkg: Pkg, p: string, rootTag: string): Part | null {
  const xml = getXml(pkg, p);
  if (!xml) return null;
  const node = rootOf(parse(xml), rootTag);
  return node ? { path: p, xml: node, rels: readRels(pkg, p) } : null;
}

function relByType(part: Part, type: string): string | null {
  const r = part.rels.find((x) => !x.external && x.type.endsWith(`/${type}`));
  return r ? resolveTarget(part.path, r.target) : null;
}

function relById(part: Part, id: string | undefined): string | null {
  const r = id ? part.rels.find((x) => x.id === id) : undefined;
  return r && !r.external ? resolveTarget(part.path, r.target) : null;
}

const MIME: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  webp: "image/webp",
};

/** Registers a picture for the preview; null when the browser can't safely draw its format. */
function registerMedia(
  ctx: Ctx,
  part: Part,
  rid: string | undefined,
): string | null {
  const target = relById(part, rid);
  if (!target || !ctx.pkg.has(target)) return null;
  const ext = target.split(".").pop()!.toLowerCase();
  const mime = MIME[ext];
  if (!mime) {
    ctx.notShown.add(`${ext.toUpperCase()} picture`);
    return null;
  }
  if (!ctx.media.has(target))
    ctx.media.set(target, { mime, bytes: ctx.pkg.get(target)! });
  return target;
}

/* ---------------------------------------------------------------- placeholders */

interface PhKey {
  readonly type: string;
  readonly idx: string | undefined;
}

const TITLES = ["title", "ctrTitle"];

function phOf(sp: XNode): PhKey | null {
  const nv = kids(sp).find((c) => tagOf(c).startsWith("p:nv"));
  const ph = path(nv, "p:nvPr", "p:ph");
  if (!ph) return null;
  return { type: at(ph, "type") ?? "body", idx: at(ph, "idx") };
}

function findPh(part: Part | null, key: PhKey): XNode | undefined {
  if (!part) return undefined;
  const shapes = all(path(part.xml, "p:cSld", "p:spTree"), "p:sp");
  const sameType = (t: string | undefined) =>
    t === key.type || (TITLES.includes(t ?? "") && TITLES.includes(key.type));
  return (
    (key.idx !== undefined
      ? shapes.find((s) => phOf(s)?.idx === key.idx)
      : undefined) ??
    shapes.find((s) => sameType(phOf(s)?.type)) ??
    (key.type === "obj" || key.type === "body"
      ? shapes.find((s) => phOf(s)?.type === "body")
      : undefined)
  );
}

/** The shapes a placeholder inherits from, nearest first: itself, layout, master. */
function inheritance(ctx: Ctx, sp: XNode, own: Part): XNode[] {
  const key = phOf(sp);
  if (!key) return [sp];
  const chain = [sp];
  if (own !== ctx.layout && own !== ctx.master.part) {
    const l = findPh(ctx.layout, key);
    if (l) chain.push(l);
  }
  if (own !== ctx.master.part) {
    const m = findPh(ctx.master.part, key);
    if (m) chain.push(m);
  }
  return chain;
}

function masterStyle(ctx: Ctx, key: PhKey | null): XNode | undefined {
  const styles = child(ctx.master.part.xml, "p:txStyles");
  if (key && TITLES.includes(key.type)) return child(styles, "p:titleStyle");
  if (key) return child(styles, "p:bodyStyle");
  return child(styles, "p:otherStyle");
}

/* ---------------------------------------------------------------- geometry */

function xfrmOf(container: XNode | undefined): Box | null {
  const x = child(container, "a:xfrm") ?? child(container, "p:xfrm");
  const off = child(x, "a:off");
  const ext = child(x, "a:ext");
  if (!off || !ext) return null;
  return {
    x: num(at(off, "x")),
    y: num(at(off, "y")),
    w: num(at(ext, "cx")),
    h: num(at(ext, "cy")),
    rot: num(at(x, "rot")) / 60000,
    flipH: at(x, "flipH") === "1",
    flipV: at(x, "flipV") === "1",
  };
}

interface GroupT {
  readonly ox: number;
  readonly oy: number;
  readonly sx: number;
  readonly sy: number;
}
const IDENTITY: GroupT = { ox: 0, oy: 0, sx: 1, sy: 1 };
const place = (g: GroupT, b: Box): Box => ({
  ...b,
  x: g.ox + b.x * g.sx,
  y: g.oy + b.y * g.sy,
  w: b.w * g.sx,
  h: b.h * g.sy,
});

/* ---------------------------------------------------------------- text */

function paragraphs(
  ctx: Ctx,
  txBody: XNode | undefined,
  chain: readonly XNode[],
  key: PhKey | null,
  fontRefColor: string | null,
): PreviewPara[] {
  if (!txBody) return [];
  const scheme = ctx.master.scheme;
  const scale =
    num(at(path(txBody, "a:bodyPr", "a:normAutofit"), "fontScale"), 100000) /
    100000;
  const lists = [
    child(txBody, "a:lstStyle"),
    ...chain.slice(1).map((s) => path(s, "p:txBody", "a:lstStyle")),
    masterStyle(ctx, key),
  ];
  const isTitle = !!key && TITLES.includes(key.type);
  const bulleted = key?.type === "body" || key?.type === "obj";
  const fallbackSize = isTitle ? 44 : key ? 24 : 18;
  const out: PreviewPara[] = [];
  let numbered = 0;
  for (const p of all(txBody, "a:p")) {
    const pPr = child(p, "a:pPr");
    const level = num(at(pPr, "lvl"));
    const levels = [
      pPr,
      ...lists.map((l) => child(l, `a:lvl${level + 1}pPr`)),
    ].filter((x): x is XNode => !!x);
    const defRPr = levels
      .map((l) => child(l, "a:defRPr"))
      .filter((x): x is XNode => !!x);
    const runs: PreviewRun[] = [];
    for (const r of kids(p)) {
      const t = tagOf(r);
      if (t === "a:br") {
        runs.push({ text: "\n", size: fallbackSize * scale });
        continue;
      }
      if (t !== "a:r" && t !== "a:fld") continue;
      const props = [child(r, "a:rPr"), ...defRPr].filter(
        (x): x is XNode => !!x,
      );
      const val = (a: string) =>
        props.map((x) => at(x, a)).find((v) => v !== undefined);
      const color =
        props.map((x) => fillOf(x, scheme)).find((v) => v !== undefined) ??
        fontRefColor ??
        (scheme.tx1 ? `#${scheme.tx1}` : "#000000");
      const latin = props
        .map((x) => at(child(x, "a:latin"), "typeface"))
        .find((v) => v !== undefined);
      const font =
        latin === "+mj-lt"
          ? ctx.master.fonts.major
          : latin === "+mn-lt" || latin === undefined
            ? isTitle
              ? ctx.master.fonts.major
              : ctx.master.fonts.minor
            : latin;
      runs.push({
        text: decodeXml(textOf(child(r, "a:t"))),
        size: (num(val("sz"), fallbackSize * 100) / 100) * scale,
        bold: val("b") === "1" || val("b") === "true",
        italic: val("i") === "1" || val("i") === "true",
        underline: (val("u") ?? "none") !== "none",
        color: color ?? undefined,
        font,
      });
    }
    const empty = runs.every((r) => !r.text.trim());
    const buNone = levels.some((l) => child(l, "a:buNone"));
    const buChar = levels
      .map((l) => at(child(l, "a:buChar"), "char"))
      .find((v) => v !== undefined);
    const autoNum = levels.some((l) => child(l, "a:buAutoNum"));
    const align = levels.map((l) => at(l, "algn")).find((v) => v !== undefined);
    let bullet: string | null = null;
    if (!empty && !buNone && (bulleted || buChar || autoNum))
      bullet = autoNum ? `${++numbered}.` : (buChar ?? "•");
    out.push({
      runs,
      align: align === "ctr" || align === "r" || align === "just" ? align : "l",
      bullet,
      level,
    });
  }
  return out;
}

const hasText = (paras: readonly PreviewPara[]) =>
  paras.some((p) => p.runs.some((r) => r.text.trim()));

/* ---------------------------------------------------------------- shapes */

function shapesOf(
  ctx: Ctx,
  part: Part,
  tree: XNode | undefined,
  g: GroupT,
  skipPlaceholders: boolean,
  out: PreviewShape[],
): void {
  for (const n of kids(tree)) {
    const t = tagOf(n);
    if (t === "p:sp") shape(ctx, part, n, g, skipPlaceholders, out);
    else if (t === "p:pic") picture(ctx, part, n, g, out);
    else if (t === "p:cxnSp") connector(ctx, n, g, out);
    else if (t === "p:graphicFrame") frame(ctx, n, g, out);
    else if (t === "p:grpSp") {
      const x = child(child(n, "p:grpSpPr"), "a:xfrm");
      const off = child(x, "a:off");
      const ext = child(x, "a:ext");
      const chOff = child(x, "a:chOff");
      const chExt = child(x, "a:chExt");
      const cw = num(at(chExt, "cx"), 1) || 1;
      const ch = num(at(chExt, "cy"), 1) || 1;
      const sx = num(at(ext, "cx"), cw) / cw;
      const sy = num(at(ext, "cy"), ch) / ch;
      shapesOf(
        ctx,
        part,
        n,
        {
          sx: g.sx * sx,
          sy: g.sy * sy,
          ox: g.ox + (num(at(off, "x")) - num(at(chOff, "x")) * sx) * g.sx,
          oy: g.oy + (num(at(off, "y")) - num(at(chOff, "y")) * sy) * g.sy,
        },
        skipPlaceholders,
        out,
      );
    } else if (t === "mc:AlternateContent") {
      shapesOf(ctx, part, child(n, "mc:Fallback"), g, skipPlaceholders, out);
    }
  }
}

function shape(
  ctx: Ctx,
  part: Part,
  sp: XNode,
  g: GroupT,
  skipPlaceholders: boolean,
  out: PreviewShape[],
): void {
  const key = phOf(sp);
  if (key && skipPlaceholders) return;
  const scheme = ctx.master.scheme;
  const chain = inheritance(ctx, sp, part);
  const box = chain.map((s) => xfrmOf(child(s, "p:spPr"))).find(Boolean);
  if (!box) return;
  const spPr = child(sp, "p:spPr");
  const style = child(sp, "p:style");
  const geom =
    at(child(spPr, "a:prstGeom"), "prst") ??
    (child(spPr, "a:custGeom") ? "custom" : "rect");
  const ownFill = fillOf(spPr, scheme);
  const fillRef = child(style, "a:fillRef");
  const fill =
    ownFill !== undefined
      ? ownFill
      : fillRef && num(at(fillRef, "idx")) > 0
        ? firstColor(fillRef, scheme)
        : null;
  const ln = child(spPr, "a:ln");
  const lnRef = child(style, "a:lnRef");
  const ownLine = ln ? fillOf(ln, scheme) : undefined;
  const line =
    ownLine !== undefined
      ? ownLine
      : lnRef && num(at(lnRef, "idx")) > 0
        ? firstColor(lnRef, scheme)
        : null;
  const blip = path(spPr, "a:blipFill", "a:blip");
  const image = blip
    ? (registerMedia(ctx, part, at(blip, "r:embed")) ?? undefined)
    : undefined;
  const bodyPr = chain
    .map((s) => path(s, "p:txBody", "a:bodyPr"))
    .filter((x): x is XNode => !!x);
  const bp = (a: string) =>
    bodyPr.map((b) => at(b, a)).find((v) => v !== undefined);
  const anchor = bp("anchor");
  const paras = paragraphs(
    ctx,
    child(sp, "p:txBody"),
    chain,
    key,
    firstColor(child(style, "a:fontRef"), scheme),
  );
  const paths =
    geom === "custom" ? customPaths(ctx, child(spPr, "a:custGeom")) : undefined;
  // An empty placeholder shows prompt text only while editing; it's invisible in a slide show.
  if (key && !hasText(paras) && fill === null && !image) return;
  out.push({
    t: "shape",
    ...place(g, box),
    geom,
    fill,
    line,
    lineWidth: num(at(ln, "w"), 12700),
    paras,
    anchor: anchor === "ctr" || anchor === "b" ? anchor : "t",
    inset: [
      num(bp("lIns"), 91440),
      num(bp("tIns"), 45720),
      num(bp("rIns"), 91440),
      num(bp("bIns"), 45720),
    ],
    image,
    paths,
  });
}

/** Custom geometry (freeform shapes) as SVG path data. Arcs are approximated by chords. */
function customPaths(
  ctx: Ctx,
  geom: XNode | undefined,
): { w: number; h: number; d: string; fill: boolean }[] {
  const pt = (n: XNode | undefined) => `${num(at(n, "x"))} ${num(at(n, "y"))}`;
  return all(child(geom, "a:pathLst"), "a:path").map((p) => {
    const d: string[] = [];
    for (const c of kids(p)) {
      const pts = all(c, "a:pt");
      switch (tagOf(c)) {
        case "a:moveTo":
          d.push(`M${pt(pts[0])}`);
          break;
        case "a:lnTo":
          d.push(`L${pt(pts[0])}`);
          break;
        case "a:cubicBezTo":
          d.push(`C${pts.map(pt).join(" ")}`);
          break;
        case "a:quadBezTo":
          d.push(`Q${pts.map(pt).join(" ")}`);
          break;
        case "a:close":
          d.push("Z");
          break;
        case "a:arcTo":
          ctx.notShown.add("curved freeform edges (drawn approximately)");
          break;
      }
    }
    return {
      w: num(at(p, "w"), 1) || 1,
      h: num(at(p, "h"), 1) || 1,
      d: d.join(" "),
      fill: at(p, "fill") !== "none",
    };
  });
}

function picture(
  ctx: Ctx,
  part: Part,
  pic: XNode,
  g: GroupT,
  out: PreviewShape[],
): void {
  const chain = inheritance(ctx, pic, part);
  const box = chain.map((s) => xfrmOf(child(s, "p:spPr"))).find(Boolean);
  if (!box) return;
  const nvPr = path(pic, "p:nvPicPr", "p:nvPr");
  if (child(nvPr, "a:videoFile") || child(nvPr, "a:audioFile"))
    ctx.notShown.add("video or audio playback");
  const media = registerMedia(
    ctx,
    part,
    at(path(pic, "p:blipFill", "a:blip"), "r:embed"),
  );
  out.push(
    media
      ? { t: "image", ...place(g, box), media }
      : { t: "placeholder", ...place(g, box), label: "Picture" },
  );
}

function connector(ctx: Ctx, cxn: XNode, g: GroupT, out: PreviewShape[]): void {
  const spPr = child(cxn, "p:spPr");
  const box = xfrmOf(spPr);
  if (!box) return;
  const ln = child(spPr, "a:ln");
  const own = ln ? fillOf(ln, ctx.master.scheme) : undefined;
  if (own === null) return;
  const color =
    own ??
    firstColor(child(child(cxn, "p:style"), "a:lnRef"), ctx.master.scheme) ??
    "#000000";
  out.push({
    t: "line",
    ...place(g, box),
    color,
    lineWidth: num(at(ln, "w"), 12700),
  });
}

function frame(ctx: Ctx, gf: XNode, g: GroupT, out: PreviewShape[]): void {
  const box = xfrmOf(gf);
  if (!box) return;
  const data = path(gf, "a:graphic", "a:graphicData");
  const uri = at(data, "uri") ?? "";
  const tbl = child(data, "a:tbl");
  if (tbl) {
    const cols = all(child(tbl, "a:tblGrid"), "a:gridCol").map((c) =>
      num(at(c, "w")),
    );
    const rows = all(tbl, "a:tr").map((tr) => ({
      h: num(at(tr, "h")),
      cells: all(tr, "a:tc")
        .filter((tc) => at(tc, "hMerge") !== "1")
        .map((tc) => ({
          paras:
            at(tc, "vMerge") === "1"
              ? []
              : paragraphs(ctx, child(tc, "a:txBody"), [tc], null, null),
          fill: fillOf(child(tc, "a:tcPr"), ctx.master.scheme) ?? null,
          span: Math.max(1, num(at(tc, "gridSpan"), 1)),
        })),
    }));
    out.push({ t: "table", ...place(g, box), cols, rows });
    ctx.notShown.add("table style colours");
    return;
  }
  const label = uri.endsWith("/chart")
    ? "Chart"
    : uri.includes("diagram")
      ? "SmartArt"
      : uri.endsWith("/ole")
        ? "Embedded object"
        : "Graphic";
  ctx.notShown.add(label === "Chart" ? "chart" : label);
  out.push({ t: "placeholder", ...place(g, box), label });
}

/* ---------------------------------------------------------------- backgrounds */

function background(
  ctx: Ctx,
  parts: readonly (Part | null)[],
): { color: string; image: string | null } {
  const scheme = ctx.master.scheme;
  for (const p of parts) {
    const bg = path(p?.xml, "p:cSld", "p:bg");
    if (!bg || !p) continue;
    const bgPr = child(bg, "p:bgPr");
    if (bgPr) {
      const blip = path(bgPr, "a:blipFill", "a:blip");
      const image = blip ? registerMedia(ctx, p, at(blip, "r:embed")) : null;
      return { color: fillOf(bgPr, scheme) ?? "#ffffff", image };
    }
    const ref = child(bg, "p:bgRef");
    if (ref)
      return { color: firstColor(ref, scheme) ?? "#ffffff", image: null };
  }
  return { color: scheme.bg1 ? `#${scheme.bg1}` : "#ffffff", image: null };
}

/* ---------------------------------------------------------------- theme */

function loadMaster(pkg: Pkg, masterPath: string): Master | null {
  const part = loadPart(pkg, masterPath, "p:sldMaster");
  if (!part) return null;
  const themePath = relByType(part, "theme");
  const themeXml = themePath ? getXml(pkg, themePath) : null;
  const theme = themeXml ? rootOf(parse(themeXml), "a:theme") : undefined;
  const elements = child(theme, "a:themeElements");
  const raw: Record<string, string> = {};
  for (const c of kids(child(elements, "a:clrScheme"))) {
    const css = colorOf(kids(c)[0], {});
    if (css) raw[tagOf(c).replace(/^a:/, "")] = css.slice(1, 7);
  }
  const map = child(part.xml, "p:clrMap");
  const scheme: Record<string, string> = { ...raw };
  for (const k of [
    "bg1",
    "tx1",
    "bg2",
    "tx2",
    "accent1",
    "accent2",
    "accent3",
    "accent4",
    "accent5",
    "accent6",
    "hlink",
    "folHlink",
  ]) {
    const target = at(map, k) ?? k;
    if (raw[target]) scheme[k] = raw[target];
  }
  const fontScheme = child(elements, "a:fontScheme");
  const face = (t: string) =>
    at(path(fontScheme, t, "a:latin"), "typeface") || "Calibri";
  return {
    part,
    scheme,
    fonts: { major: face("a:majorFont"), minor: face("a:minorFont") },
  };
}

/* ---------------------------------------------------------------- entry point */

const collectText = (paras: readonly PreviewPara[]) =>
  paras
    .map((p) => p.runs.map((r) => r.text).join(""))
    .filter((t) => t.trim())
    .join("\n");

/** Builds preview models for every slide. Throws CORRUPT_FILE / UNSUPPORTED_FORMAT. */
export function buildPptxPreview(bytes: Uint8Array, name: string): PptxPreview {
  const pkg = readPkg(bytes, name);
  const presXml = getXml(pkg, "ppt/presentation.xml");
  if (!presXml)
    throw new JobFailure(
      jobError(
        "UNSUPPORTED_FORMAT",
        `"${name}" isn't a PowerPoint (PPTX) presentation.`,
      ),
    );
  const sz = child(rootOf(parse(presXml), "p:presentation"), "p:sldSz");
  const width = num(at(sz, "cx"), 12192000);
  const height = num(at(sz, "cy"), 6858000);
  const media = new Map<string, { mime: string; bytes: Uint8Array }>();
  const masters = new Map<string, Master | null>();

  const slides = slideParts(pkg).map((slidePath, index): SlidePreview => {
    const notShown = new Set<string>();
    try {
      const slide = loadPart(pkg, slidePath, "p:sld");
      if (!slide) throw new Error("missing slide");
      const layoutPath = relByType(slide, "slideLayout");
      const layout = layoutPath
        ? loadPart(pkg, layoutPath, "p:sldLayout")
        : null;
      const masterPath = layout ? relByType(layout, "slideMaster") : null;
      if (masterPath && !masters.has(masterPath))
        masters.set(masterPath, loadMaster(pkg, masterPath));
      const master = masterPath ? masters.get(masterPath) : null;
      if (!master) throw new Error("missing master");
      const ctx: Ctx = { pkg, master, layout, media, notShown };
      const shapes: PreviewShape[] = [];
      const showMaster = (p: Part | null) => at(p?.xml, "showMasterSp") !== "0";
      const tree = (p: Part) => path(p.xml, "p:cSld", "p:spTree");
      if (showMaster(slide) && showMaster(layout))
        shapesOf(ctx, master.part, tree(master.part), IDENTITY, true, shapes);
      if (layout && showMaster(slide))
        shapesOf(ctx, layout, tree(layout), IDENTITY, true, shapes);
      const own = shapes.length;
      shapesOf(ctx, slide, tree(slide), IDENTITY, false, shapes);
      const bg = background(ctx, [slide, layout, master.part]);
      const texts: string[] = [];
      let title = "";
      for (const sp of all(tree(slide), "p:sp")) {
        const k = phOf(sp);
        if (k && TITLES.includes(k.type) && !title)
          title = collectText(
            paragraphs(ctx, child(sp, "p:txBody"), [sp], k, null),
          ).replace(/\n/g, " ");
      }
      for (const s of shapes.slice(own)) {
        if (s.t === "shape") texts.push(collectText(s.paras));
        if (s.t === "table")
          for (const r of s.rows)
            for (const c of r.cells) texts.push(collectText(c.paras));
      }
      const notesPath = relByType(slide, "notesSlide");
      return {
        index,
        title,
        text: texts.filter(Boolean).join("\n"),
        hidden: at(slide.xml, "show") === "0",
        background: bg.color,
        backgroundImage: bg.image,
        shapes,
        notShown: [...notShown],
        ok: true,
        hasNotes: !!notesPath && pkg.has(notesPath),
      };
    } catch (err) {
      if (err instanceof JobFailure) throw err;
      return {
        index,
        title: "",
        text: "",
        hidden: false,
        background: "#ffffff",
        backgroundImage: null,
        shapes: [],
        notShown: [],
        ok: false,
        hasNotes: false,
      };
    }
  });

  const title = /<dc:title>([^<]*)<\/dc:title>/.exec(
    getXml(pkg, "docProps/core.xml") ?? "",
  )?.[1];
  return {
    width,
    height,
    slides,
    media: Object.fromEntries(media),
    title: title ? decodeXml(title) : "",
    masters: masters.size,
  };
}
