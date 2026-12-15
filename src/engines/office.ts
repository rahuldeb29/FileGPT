/**
 * Office engine: DOCX and PPTX manipulation on the OOXML package level.
 *  - PPTX merge copies each slide's dependency graph (layout → master → theme, media, charts,
 *    embedded workbooks, notes) under fresh part names, remaps relationships and content types,
 *    registers new masters and renumbers layout ids. Nothing is flattened: slides stay editable.
 *  - DOCX merge appends bodies, remapping relationships (images, hyperlinks, headers/footers),
 *    numbering definitions, styles, bookmarks and drawing ids.
 */
import { JobFailure, jobError } from "@/core/contracts/job";
import {
  attrs,
  checkPackage,
  contentTypeOf,
  decodeXml,
  encodeXml,
  freePartName,
  getXml,
  nextRelId,
  readContentTypes,
  readPkg,
  readRels,
  relativeTarget,
  resolveTarget,
  setXml,
  writeContentTypes,
  writePkg,
  writeRels,
  pruneUnreachable,
  type ContentTypes,
  type Pkg,
  type Rel,
} from "./ooxml";
import { mimeForName } from "./archive";
import {
  stem,
  uniqueNames,
  type EngineInput,
  type EngineOutput,
  type EngineResult,
  type Progress,
} from "./types";

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PPTX_MIME =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const noop: Progress = () => {};

/* ---------------------------------------------------------------- generic part-graph copy */

interface CopyCtx {
  src: Pkg;
  dst: Pkg;
  srcCT: ContentTypes;
  dstCT: ContentTypes;
  map: Map<string, string>;
  /** Return a destination part to point a relationship at instead of copying its target. */
  redirect?: (rel: Rel, srcTarget: string) => string | undefined;
}

function copyPart(ctx: CopyCtx, srcPart: string): string {
  const existing = ctx.map.get(srcPart);
  if (existing) return existing;
  const dstPart = freePartName(ctx.dst, srcPart);
  ctx.map.set(srcPart, dstPart);
  ctx.dst.set(dstPart, ctx.src.get(srcPart)!.slice());
  const override = ctx.srcCT.overrides.get(srcPart);
  if (override) ctx.dstCT.overrides.set(dstPart, override);
  else {
    const ext = dstPart.split(".").pop()!.toLowerCase();
    const def = contentTypeOf(ctx.srcCT, srcPart);
    if (def && !ctx.dstCT.defaults.has(ext)) ctx.dstCT.defaults.set(ext, def);
  }
  const rels = readRels(ctx.src, srcPart);
  if (rels.length) {
    const out: Rel[] = [];
    for (const r of rels) {
      if (r.external) {
        out.push({ ...r });
        continue;
      }
      const t = resolveTarget(srcPart, r.target);
      const redirected = ctx.redirect?.(r, t);
      const dstTarget =
        redirected ?? (ctx.src.has(t) ? copyPart(ctx, t) : undefined);
      out.push(
        dstTarget
          ? { ...r, target: relativeTarget(dstPart, dstTarget) }
          : { ...r },
      );
    }
    writeRels(ctx.dst, dstPart, out);
  }
  return dstPart;
}

/* ---------------------------------------------------------------- PPTX */

const PRES = "ppt/presentation.xml";
const isType = (r: Rel, t: string) => r.type.endsWith(`/${t}`);

export function slideParts(pkg: Pkg): string[] {
  const xml = getXml(pkg, PRES) ?? "";
  const rels = new Map(readRels(pkg, PRES).map((r) => [r.id, r]));
  const list = /<p:sldIdLst>([\s\S]*?)<\/p:sldIdLst>/.exec(xml)?.[1] ?? "";
  return [...list.matchAll(/<p:sldId\b([^>]*?)\/?>/g)]
    .map((m) => rels.get(attrs(m[1]!)["r:id"] ?? ""))
    .filter((r): r is Rel => !!r)
    .map((r) => resolveTarget(PRES, r.target));
}

function slideSize(pkg: Pkg): string {
  const a = attrs(
    /<p:sldSz\b([^>]*?)\/?>/.exec(getXml(pkg, PRES) ?? "")?.[1] ?? "",
  );
  return `${a.cx ?? "?"}×${a.cy ?? "?"}`;
}

const emuToCm = (s: string) =>
  s
    .split("×")
    .map((v) => (Number(v) / 360000).toFixed(1))
    .join(" × ") + " cm";

/** One slide of the result: slide `slide` (0-based) of input `file`, or a new blank slide. */
export interface SlideRef {
  readonly file: number;
  readonly slide: number;
  readonly blank?: boolean | undefined;
}

const SLIDE_CT =
  "application/vnd.openxmlformats-officedocument.presentationml.slide+xml";
const BLANK_SLIDE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;

/** The destination's layout for new blank slides: its "Blank" layout, else its first layout. */
function blankLayout(pkg: Pkg): string | null {
  const master = readRels(pkg, PRES).find((r) => isType(r, "slideMaster"));
  if (!master) return null;
  const masterPart = resolveTarget(PRES, master.target);
  const layouts = readRels(pkg, masterPart)
    .filter((r) => isType(r, "slideLayout"))
    .map((r) => resolveTarget(masterPart, r.target))
    .filter((l) => pkg.has(l));
  return (
    layouts.find((l) =>
      /<p:sldLayout\b[^>]*\btype="blank"/.test(getXml(pkg, l) ?? ""),
    ) ??
    layouts[0] ??
    null
  );
}

/** Adds an empty, editable slide based on the destination's blank layout. */
function addBlankSlide(dst: Pkg, ct: ContentTypes, layout: string): string {
  const part = freePartName(dst, "ppt/slides/slide1.xml");
  setXml(dst, part, BLANK_SLIDE);
  writeRels(dst, part, [
    {
      id: "rId1",
      type: `${R}/slideLayout`,
      target: relativeTarget(part, layout),
      external: false,
    },
  ]);
  ct.overrides.set(part, SLIDE_CT);
  return part;
}

export async function mergePptx(
  inputs: readonly EngineInput[],
  plan: readonly SlideRef[] | null,
  progress: Progress = noop,
  outName?: string,
): Promise<EngineResult> {
  if (inputs.length < 1)
    throw new JobFailure(
      jobError("INVALID_PARAMS", "Add presentations to merge."),
    );
  const srcs = inputs.map((i) => readPkg(i.bytes, i.name));
  srcs.forEach((p, i) => {
    if (!getXml(p, PRES))
      throw new JobFailure(
        jobError(
          "UNSUPPORTED_FORMAT",
          `"${inputs[i]!.name}" isn't a PowerPoint (PPTX) presentation.`,
        ),
      );
  });
  const slideLists = srcs.map(slideParts);
  const steps: readonly SlideRef[] =
    plan ??
    slideLists.flatMap((list, file) =>
      list.map((_, slide) => ({ file, slide })),
    );
  if (steps.length === 0)
    throw new JobFailure(
      jobError("INVALID_PARAMS", "Choose at least one slide."),
    );
  for (const s of steps) {
    if (!s.blank && !slideLists[s.file]?.[s.slide])
      throw new JobFailure(
        jobError(
          "INVALID_PARAMS",
          `Slide ${s.slide + 1} of file ${s.file + 1} doesn't exist.`,
        ),
      );
  }

  // Destination: the first presentation with its slides removed (its masters, layouts, theme stay).
  const dst: Pkg = new Map([...srcs[0]!].map(([k, v]) => [k, v.slice()]));
  const dstCT = readContentTypes(dst);
  const presRels = readRels(dst, PRES).filter((r) => !isType(r, "slide"));
  for (const k of [...dst.keys()])
    if (/^ppt\/(slides|notesSlides)\//.test(k)) dst.delete(k);

  const notesMaster = presRels.find((r) => isType(r, "notesMaster"));
  let dstNotesMaster = notesMaster
    ? resolveTarget(PRES, notesMaster.target)
    : null;
  const ctxs: CopyCtx[] = srcs.map((src, file) => {
    const map = new Map<string, string>();
    if (file === 0) for (const k of src.keys()) if (dst.has(k)) map.set(k, k); // reuse the base's own parts
    return { src, dst, srcCT: readContentTypes(src), dstCT, map };
  });

  const newSlides: string[] = [];
  const layout = steps.some((s) => s.blank) ? blankLayout(dst) : null;
  if (steps.some((s) => s.blank) && !layout)
    throw new JobFailure(
      jobError(
        "UNSUPPORTED_FORMAT",
        `"${inputs[0]!.name}" has no slide layouts, so a blank slide can't be added.`,
      ),
    );
  steps.forEach((step, i) => {
    if (step.blank) {
      newSlides.push(addBlankSlide(dst, dstCT, layout!));
      progress((i + 1) / steps.length, `Slide ${i + 1} of ${steps.length}`);
      return;
    }
    const ctx = ctxs[step.file]!;
    const srcSlide = slideLists[step.file]![step.slide]!;
    // A slide may be used twice (duplicated): forget earlier copies of it and of its notes.
    for (const k of [...ctx.map.keys()])
      if (/^ppt\/(slides|notesSlides)\//.test(k)) ctx.map.delete(k);
    ctx.redirect = (rel, target) => {
      if (isType(rel, "slide"))
        return ctx.map.get(target) ?? ctx.map.get(srcSlide); // notes → slide, slide → slide links
      if (isType(rel, "notesMaster")) {
        if (dstNotesMaster) return dstNotesMaster;
        dstNotesMaster = copyPart(ctx, target);
        presRels.push({
          id: nextRelId(presRels),
          type: rel.type,
          target: relativeTarget(PRES, dstNotesMaster),
          external: false,
        });
        return dstNotesMaster;
      }
      return undefined;
    };
    newSlides.push(copyPart(ctx, srcSlide));
    progress((i + 1) / steps.length, `Slide ${i + 1} of ${steps.length}`);
  });

  // Register slide masters that came from other presentations, with unique ids.
  let xml = getXml(dst, PRES)!;
  const registered = new Set(
    presRels
      .filter((r) => isType(r, "slideMaster"))
      .map((r) => resolveTarget(PRES, r.target)),
  );
  const usedIds: number[] = [
    ...xml.matchAll(/<p:sldMasterId\b[^>]*\bid="(\d+)"/g),
  ].map((m) => Number(m[1]));
  for (const k of dst.keys())
    if (/^ppt\/slideMasters\/[^/]+\.xml$/.test(k))
      for (const m of getXml(dst, k)!.matchAll(
        /<p:sldLayoutId\b[^>]*\bid="(\d+)"/g,
      ))
        usedIds.push(Number(m[1]));
  let nextId = Math.max(2147483648, ...usedIds) + 1;
  const newMasterEntries: string[] = [];
  for (const k of [...dst.keys()].sort()) {
    if (!/^ppt\/slideMasters\/[^/]+\.xml$/.test(k) || registered.has(k))
      continue;
    if (![...ctxs].some((c) => [...c.map.values()].includes(k))) continue;
    const masterXml = getXml(dst, k)!.replace(
      /(<p:sldLayoutId\b[^>]*\bid=")(\d+)(")/g,
      (_, a: string, _id: string, b: string) => `${a}${nextId++}${b}`,
    );
    setXml(dst, k, masterXml);
    const rid = nextRelId(presRels);
    presRels.push({
      id: rid,
      type: `${R}/slideMaster`,
      target: relativeTarget(PRES, k),
      external: false,
    });
    newMasterEntries.push(`<p:sldMasterId id="${nextId++}" r:id="${rid}"/>`);
  }
  if (newMasterEntries.length)
    xml = xml.replace(
      "</p:sldMasterIdLst>",
      `${newMasterEntries.join("")}</p:sldMasterIdLst>`,
    );
  if (dstNotesMaster && !/<p:notesMasterIdLst>/.test(xml)) {
    const rid = presRels.find((r) => isType(r, "notesMaster"))!.id;
    xml = xml.replace(
      "</p:sldMasterIdLst>",
      `</p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="${rid}"/></p:notesMasterIdLst>`,
    );
  }

  // Slide list in the requested order.
  const sldIds = newSlides.map((s, i) => {
    const rid = nextRelId(presRels);
    presRels.push({
      id: rid,
      type: `${R}/slide`,
      target: relativeTarget(PRES, s),
      external: false,
    });
    return `<p:sldId id="${256 + i}" r:id="${rid}"/>`;
  });
  xml = xml.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>|<p:sldIdLst\/>/, "");
  xml = xml.replace(
    /(<p:sldSz\b)/,
    `<p:sldIdLst>${sldIds.join("")}</p:sldIdLst>$1`,
  );
  setXml(dst, PRES, xml);
  writeRels(dst, PRES, presRels);
  pruneUnreachable(dst);
  writeContentTypes(dst, dstCT);

  const problems = checkPackage(dst);
  if (problems.length)
    throw new JobFailure(
      jobError(
        "VALIDATION_FAILED",
        `The merged presentation failed its integrity check: ${problems.slice(0, 3).join("; ")}.`,
      ),
    );

  const sizes = srcs.map(slideSize);
  const used = new Set(steps.filter((s) => !s.blank).map((s) => s.file));
  const blanks = steps.filter((s) => s.blank).length;
  const notes = [
    `Merged ${steps.length} slides from ${used.size} presentation${used.size === 1 ? "" : "s"}${blanks ? `, including ${blanks} new blank slide${blanks === 1 ? "" : "s"}` : ""}. Slides stay fully editable and keep their own layouts, masters, themes, media, charts and speaker notes.`,
  ];
  const odd = sizes
    .map((s, i) => ({ s, i }))
    .filter(({ s, i }) => used.has(i) && s !== sizes[0]);
  if (odd.length)
    notes.push(
      `Slide sizes differ: the result uses ${emuToCm(sizes[0]!)} from "${inputs[0]!.name}"; ${odd.map(({ s, i }) => `"${inputs[i]!.name}" is ${emuToCm(s)}`).join(", ")}. Those slides are not rescaled and may need adjusting.`,
    );
  notes.push(
    "Checked: every internal relationship resolves and every part has a content type. Open-in-PowerPoint has not been verified on this device.",
  );
  return {
    outputs: [
      {
        name: `${outName ? safeFileStem(outName) : `${stem(inputs[0]!.name)}-merged`}.pptx`,
        mime: PPTX_MIME,
        bytes: writePkg(dst),
      },
    ],
    notes,
    facts: { Slides: steps.length, Files: used.size },
  };
}

/** A user-chosen output file name, reduced to safe characters. */
export function safeFileStem(name: string): string {
  const s = name
    .replace(/\.(pdf|pptx)$/i, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .trim()
    .slice(0, 120);
  return s || "presentation";
}

/* ---------------------------------------------------------------- DOCX */

const DOC = "word/document.xml";

function bodyParts(xml: string): {
  before: string;
  inner: string;
  sectPr: string;
  after: string;
} {
  const open = /<w:body>/.exec(xml);
  const close = xml.lastIndexOf("</w:body>");
  if (!open || close < 0)
    throw new JobFailure(
      jobError("CORRUPT_FILE", "This Word document has no body."),
    );
  const start = open.index + open[0].length;
  const inner = xml.slice(start, close);
  const m = /<w:sectPr\b[\s\S]*?<\/w:sectPr>\s*$|<w:sectPr\b[^>]*\/>\s*$/.exec(
    inner,
  );
  return {
    before: xml.slice(0, start),
    inner: m ? inner.slice(0, m.index) : inner,
    sectPr: m ? m[0].trim() : "",
    after: xml.slice(close),
  };
}

function styleBlocks(xml: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of xml.matchAll(
    /<w:style\b[^>]*\bw:styleId="([^"]+)"[\s\S]*?<\/w:style>/g,
  ))
    out.set(m[1]!, m[0]);
  return out;
}

const STYLE_REF =
  /(<w:(?:pStyle|rStyle|tblStyle|basedOn|next|link)\s+w:val=")([^"]+)(")/g;

export async function mergeDocx(
  inputs: readonly EngineInput[],
  opts: { formatting: "original" | "first"; pageBreak: boolean },
  progress: Progress = noop,
): Promise<EngineResult> {
  if (inputs.length < 2)
    throw new JobFailure(
      jobError("INVALID_PARAMS", "Add at least two Word documents to merge."),
    );
  const srcs = inputs.map((i) => readPkg(i.bytes, i.name));
  srcs.forEach((p, i) => {
    if (!getXml(p, DOC))
      throw new JobFailure(
        jobError(
          "UNSUPPORTED_FORMAT",
          `"${inputs[i]!.name}" isn't a Word (DOCX) document.`,
        ),
      );
  });
  const dst: Pkg = new Map([...srcs[0]!].map(([k, v]) => [k, v.slice()]));
  const dstCT = readContentTypes(dst);
  const docRels = readRels(dst, DOC);
  const base = bodyParts(getXml(dst, DOC)!);
  let body = base.inner;
  let lastSect = base.sectPr;
  let stylesXml = getXml(dst, "word/styles.xml");
  let numberingXml = getXml(dst, "word/numbering.xml");
  let stripped = 0;
  let renamedStyles = 0;

  for (let i = 1; i < srcs.length; i++) {
    const src = srcs[i]!;
    const ctx: CopyCtx = {
      src,
      dst,
      srcCT: readContentTypes(src),
      dstCT,
      map: new Map(),
    };
    const part = bodyParts(getXml(src, DOC)!);
    let inner = part.inner;
    let sect = part.sectPr;

    // Relationships used by the body (images, hyperlinks, charts, headers/footers in section breaks).
    const srcRels = new Map(readRels(src, DOC).map((r) => [r.id, r]));
    const idMap = new Map<string, string>();
    const remapIds = (xml: string) =>
      xml.replace(
        /\br:(id|embed|link|pict|dm|lo|qs|cs)="([^"]+)"/g,
        (whole, kind: string, id: string) => {
          if (!idMap.has(id)) {
            const r = srcRels.get(id);
            if (!r) return whole;
            const newId = nextRelId(docRels);
            const target = r.external
              ? r.target
              : relativeTarget(
                  DOC,
                  copyPart(ctx, resolveTarget(DOC, r.target)),
                );
            docRels.push({
              id: newId,
              type: r.type,
              target,
              external: r.external,
            });
            idMap.set(id, newId);
          }
          return `r:${kind}="${idMap.get(id)}"`;
        },
      );

    // Numbering: append abstract and concrete numbering definitions with offset ids.
    const srcNumbering = getXml(src, "word/numbering.xml");
    const srcStylesXml = getXml(src, "word/styles.xml") ?? "";
    // List styles carry numIds too, so numbering is merged when either the body or styles use it.
    let shiftNum = (xml: string) => xml;
    if (
      srcNumbering &&
      (/<w:numId\b/.test(inner) || /<w:numId\b/.test(srcStylesXml))
    ) {
      if (!numberingXml) {
        numberingXml = srcNumbering;
        docRels.push({
          id: nextRelId(docRels),
          type: `${R}/numbering`,
          target: "numbering.xml",
          external: false,
        });
        dstCT.overrides.set(
          "word/numbering.xml",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml",
        );
      } else {
        const maxOf = (re: RegExp) =>
          Math.max(
            0,
            ...[...numberingXml!.matchAll(re)].map((m) => Number(m[1])),
          );
        const absOff =
          maxOf(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"/g) + 1;
        const numOff = maxOf(/<w:num\b[^>]*w:numId="(\d+)"/g) + 1;
        const abstracts = [
          ...srcNumbering.matchAll(
            /<w:abstractNum\b[\s\S]*?<\/w:abstractNum>/g,
          ),
        ].map((m) =>
          m[0].replace(
            /(w:abstractNumId=")(\d+)(")/,
            (_, a: string, n: string, b: string) =>
              `${a}${Number(n) + absOff}${b}`,
          ),
        );
        const nums = [
          ...srcNumbering.matchAll(/<w:num\b[\s\S]*?<\/w:num>/g),
        ].map((m) =>
          m[0]
            .replace(
              /(<w:num\b[^>]*w:numId=")(\d+)(")/,
              (_, a: string, n: string, b: string) =>
                `${a}${Number(n) + numOff}${b}`,
            )
            .replace(
              /(<w:abstractNumId\s+w:val=")(\d+)(")/,
              (_, a: string, n: string, b: string) =>
                `${a}${Number(n) + absOff}${b}`,
            ),
        );
        const firstNum = numberingXml.search(/<w:num\b/);
        numberingXml =
          firstNum >= 0
            ? numberingXml.slice(0, firstNum) +
              abstracts.join("") +
              numberingXml.slice(firstNum)
            : numberingXml.replace(
                "</w:numbering>",
                abstracts.join("") + "</w:numbering>",
              );
        numberingXml = numberingXml.replace(
          "</w:numbering>",
          nums.join("") + "</w:numbering>",
        );
        shiftNum = (xml: string) =>
          xml.replace(
            /(<w:numId\s+w:val=")(\d+)(")/g,
            (w, a: string, n: string, b: string) =>
              n === "0" ? w : `${a}${Number(n) + numOff}${b}`,
          );
        inner = shiftNum(inner);
        sect = shiftNum(sect);
      }
    }

    // Styles: copy missing ones; in "original" mode, conflicting definitions are copied under a new id.
    const srcStyles = styleBlocks(srcStylesXml);
    if (stylesXml && srcStyles.size) {
      const dstStyles = styleBlocks(stylesXml);
      const rename = new Map<string, string>();
      const toAdd: string[] = [];
      const visit = (id: string) => {
        if (rename.has(id) || !srcStyles.has(id)) return;
        const def = srcStyles.get(id)!;
        const existing = dstStyles.get(id);
        if (existing && (opts.formatting === "first" || existing === def))
          return void rename.set(id, id);
        let newId = id;
        if (existing) {
          for (let n = 2; dstStyles.has(newId) || rename.has(newId); n++)
            newId = `${id}FF${i}${n}`;
          renamedStyles++;
        }
        rename.set(id, newId);
        for (const m of def.matchAll(STYLE_REF)) visit(m[2]!);
        toAdd.push(def);
      };
      for (const m of inner.matchAll(STYLE_REF)) visit(m[2]!);
      const fix = (xml: string) =>
        xml.replace(STYLE_REF, (w, a: string, id: string, b: string) =>
          rename.has(id) ? `${a}${rename.get(id)}${b}` : w,
        );
      const added = toAdd.map((def) => {
        const id = /w:styleId="([^"]+)"/.exec(def)![1]!;
        const newId = rename.get(id) ?? id;
        let out = shiftNum(fix(def)).replace(
          /w:styleId="[^"]+"/,
          `w:styleId="${newId}"`,
        );
        if (newId !== id)
          out = out
            .replace(
              /(<w:name\s+w:val=")([^"]+)(")/,
              (_, a: string, n: string, b: string) =>
                `${a}${n} (${inputs[i]!.name.replace(/"/g, "")})${b}`,
            )
            .replace(/<w:default="1"/, '<w:default="0"')
            .replace(/\sw:default="1"/, "");
        return out;
      });
      stylesXml = stylesXml.replace(
        "</w:styles>",
        added.join("") + "</w:styles>",
      );
      inner = fix(inner);
    }

    // Parts that can't be merged safely are unlinked rather than left dangling.
    const before = inner.length;
    inner = inner
      .replace(
        /<w:(footnoteReference|endnoteReference|commentReference|commentRangeStart|commentRangeEnd)\b[^>]*\/>/g,
        "",
      )
      .replace(/\s(?:w14:paraId|w14:textId)="[^"]*"/g, "");
    if (inner.length !== before) stripped++;
    inner = inner
      .replace(
        /(<w:bookmark(?:Start|End)\b[^>]*\bw:id=")(\d+)(")/g,
        (_, a: string, n: string, b: string) =>
          `${a}${Number(n) + i * 100000}${b}`,
      )
      .replace(
        /(<wp:docPr\b[^>]*\bid=")(\d+)(")/g,
        (_, a: string, n: string, b: string) =>
          `${a}${Number(n) + i * 100000}${b}`,
      );
    inner = remapIds(inner);
    sect = remapIds(sect);

    if (opts.formatting === "original" && lastSect) {
      // End the previous document's section with its own page setup, headers and footers.
      const breakSect = lastSect
        .replace(/<w:type\b[^>]*\/>/, "")
        .replace(
          /<w:sectPr\b([^>]*)>/,
          `<w:sectPr$1><w:type w:val="nextPage"/>`,
        );
      body += `<w:p><w:pPr>${breakSect}</w:pPr></w:p>`;
      lastSect = sect || lastSect;
    } else if (opts.pageBreak) {
      body += `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
    }
    body += inner;
    progress(i / (srcs.length - 1), `Document ${i + 1} of ${srcs.length}`);
  }

  setXml(dst, DOC, base.before + body + lastSect + base.after);
  if (stylesXml) setXml(dst, "word/styles.xml", stylesXml);
  if (numberingXml) setXml(dst, "word/numbering.xml", numberingXml);
  writeRels(dst, DOC, docRels);
  writeContentTypes(dst, dstCT);
  const problems = checkPackage(dst);
  if (problems.length)
    throw new JobFailure(
      jobError(
        "VALIDATION_FAILED",
        `The merged document failed its integrity check: ${problems.slice(0, 3).join("; ")}.`,
      ),
    );

  const notes = [
    `Merged ${inputs.length} documents in the order shown. Text, tables, images, lists, hyperlinks and styles stay editable.`,
    opts.formatting === "original"
      ? "Each document keeps its own page setup, headers and footers (joined with section breaks)."
      : `Appended documents use the page setup, headers and footers of "${inputs[0]!.name}"${opts.pageBreak ? ", each starting on a new page" : ""}.`,
  ];
  if (renamedStyles)
    notes.push(
      `${renamedStyles} style${renamedStyles === 1 ? "" : "s"} with the same name but different formatting were kept as separate copies.`,
    );
  if (stripped)
    notes.push(
      "Footnotes, endnotes and comments from the appended documents are not carried over; their reference marks were removed.",
    );
  notes.push(
    "Theme fonts and colours come from the first document. Checked: every relationship resolves; opening in Word has not been verified on this device.",
  );
  return {
    outputs: [
      {
        name: `${stem(inputs[0]!.name)}-merged.docx`,
        mime: DOCX_MIME,
        bytes: writePkg(dst),
      },
    ],
    notes,
    facts: { Documents: inputs.length },
  };
}

/* ---------------------------------------------------------------- text, media, metadata */

function paragraphsText(xml: string, para: string, run: string): string[] {
  const out: string[] = [];
  for (const p of xml.split(new RegExp(`</${para}>`))) {
    let t = "";
    for (const m of p.matchAll(
      new RegExp(
        `<${run}(?:\\s[^>]*)?>([^<]*)</${run}>|<w:tab/>|<w:br/>|<a:br/>|</w:tc>`,
        "g",
      ),
    )) {
      if (m[0] === "<w:tab/>" || m[0] === "</w:tc>") t += "\t";
      else if (m[0] === "<w:br/>" || m[0] === "<a:br/>") t += "\n";
      else t += decodeXml(m[1] ?? "");
    }
    out.push(t.replace(/\t+$/, ""));
  }
  return out;
}

export function docxText(input: EngineInput): EngineResult {
  const pkg = readPkg(input.bytes, input.name);
  const xml = getXml(pkg, DOC);
  if (!xml)
    throw new JobFailure(
      jobError("UNSUPPORTED_FORMAT", "This isn't a Word (DOCX) document."),
    );
  // Table rows become one line with tab-separated cells.
  const flat = xml
    .replace(/<w:tc\b[\s\S]*?<\/w:tc>/g, (cell) =>
      cell
        .replace(/<\/w:p>(?![\s\S]*<\/w:p>)/, "")
        .replace(/<\/w:p>/g, "<w:t> </w:t>"),
    )
    .replace(/<\/w:tr>/g, "</w:p>");
  const text =
    paragraphsText(flat, "w:p", "w:t")
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim() + "\n";
  return {
    outputs: [
      {
        name: `${stem(input.name)}.txt`,
        mime: "text/plain",
        bytes: new TextEncoder().encode(text),
      },
    ],
    notes: [
      "Body text extracted, one paragraph per line; table cells are tab-separated. Headers, footers, footnotes and text inside shapes are not included.",
    ],
    facts: { Characters: text.length },
  };
}

export function pptxText(
  input: EngineInput,
  includeNotes: boolean,
): EngineResult {
  const pkg = readPkg(input.bytes, input.name);
  const slides = slideParts(pkg);
  if (!getXml(pkg, PRES))
    throw new JobFailure(
      jobError(
        "UNSUPPORTED_FORMAT",
        "This isn't a PowerPoint (PPTX) presentation.",
      ),
    );
  let notesCount = 0;
  const parts = slides.map((s, i) => {
    const body = paragraphsText(getXml(pkg, s) ?? "", "a:p", "a:t")
      .filter((l) => l.trim())
      .join("\n");
    let block = `--- Slide ${i + 1} ---\n${body}`;
    if (includeNotes) {
      const rel = readRels(pkg, s).find((r) => isType(r, "notesSlide"));
      const notesXml = rel ? getXml(pkg, resolveTarget(s, rel.target)) : null;
      // Skip the slide-number and image placeholders; keep the body placeholder text.
      const text = notesXml
        ? paragraphsText(
            notesXml.replace(
              /<p:sp>(?:(?!<\/p:sp>)[\s\S])*?type="(?:sldNum|sldImg)"[\s\S]*?<\/p:sp>/g,
              "",
            ),
            "a:p",
            "a:t",
          )
            .filter((l) => l.trim())
            .join("\n")
        : "";
      if (text) {
        block += `\n\nNotes:\n${text}`;
        notesCount++;
      }
    }
    return block;
  });
  const text = parts.join("\n\n") + "\n";
  return {
    outputs: [
      {
        name: `${stem(input.name)}.txt`,
        mime: "text/plain",
        bytes: new TextEncoder().encode(text),
      },
    ],
    notes: [
      `Text from ${slides.length} slides${includeNotes ? `, speaker notes from ${notesCount}` : ""}. Text in charts and SmartArt is not included.`,
    ],
    facts: { Slides: slides.length },
  };
}

export function txtToDocx(input: EngineInput): EngineResult {
  const text = new TextDecoder()
    .decode(input.bytes)
    .replace(/^﻿/, "")
    .replace(/\r\n?/g, "\n");
  const paras = text
    .split("\n")
    .map((line) =>
      line
        ? `<w:p><w:r><w:t xml:space="preserve">${encodeXml(line).replace(/\t/g, '</w:t><w:tab/><w:t xml:space="preserve">')}</w:t></w:r></w:p>`
        : "<w:p/>",
    );
  const pkg: Pkg = new Map();
  setXml(
    pkg,
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  );
  setXml(
    pkg,
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  setXml(
    pkg,
    DOC,
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${R}"><w:body>${paras.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  );
  return {
    outputs: [
      {
        name: `${stem(input.name)}.docx`,
        mime: DOCX_MIME,
        bytes: writePkg(pkg),
      },
    ],
    notes: [
      `${paras.length} paragraphs, A4 page with 2.5 cm margins, Word's default font.`,
    ],
    facts: { Paragraphs: paras.length },
  };
}

const MEDIA_DIRS: Record<string, string> = {
  docx: "word/media/",
  pptx: "ppt/media/",
  xlsx: "xl/media/",
};

export function extractOfficeMedia(
  input: EngineInput,
  kind: "docx" | "pptx" | "xlsx",
): EngineResult {
  const pkg = readPkg(input.bytes, input.name);
  const dir = MEDIA_DIRS[kind]!;
  const outputs: EngineOutput[] = uniqueNames(
    [...pkg]
      .filter(([k]) => k.startsWith(dir) && !k.endsWith("/"))
      .map(([k, v]) => ({
        name: k.slice(dir.length),
        mime: mimeForName(k),
        bytes: v,
      })),
  );
  if (outputs.length === 0)
    throw new JobFailure(
      jobError(
        "CORRUPT_FILE",
        "This document has no embedded images or media.",
      ),
    );
  return {
    outputs,
    notes: [
      `${outputs.length} embedded file${outputs.length === 1 ? "" : "s"} extracted exactly as stored (no re-encoding).`,
    ],
    facts: { Files: outputs.length },
  };
}

const EMPTY_CORE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"/>`;

export function cleanOffice(
  input: EngineInput,
  kind: "docx" | "pptx" | "xlsx",
  opts: { comments: boolean },
): EngineResult {
  const pkg = readPkg(input.bytes, input.name);
  const removed: string[] = [];
  const core = getXml(pkg, "docProps/core.xml");
  if (core) {
    for (const m of core.matchAll(
      /<(dc:creator|cp:lastModifiedBy|dc:title|dc:subject|cp:keywords|dc:description|cp:category|dcterms:created|dcterms:modified|cp:revision)\b[^>]*>([^<]+)</g,
    ))
      removed.push(`${m[1]!.split(":")[1]}: ${decodeXml(m[2]!)}`);
    setXml(pkg, "docProps/core.xml", EMPTY_CORE);
  }
  const app = getXml(pkg, "docProps/app.xml");
  if (app) {
    for (const m of app.matchAll(/<(Company|Manager)>([^<]+)</g))
      removed.push(`${m[1]}: ${decodeXml(m[2]!)}`);
    setXml(
      pkg,
      "docProps/app.xml",
      app.replace(/<(Company|Manager|HyperlinkBase)>[^<]*<\/\1>/g, ""),
    );
  }
  if (pkg.has("docProps/custom.xml")) {
    setXml(
      pkg,
      "docProps/custom.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"/>`,
    );
    removed.push("custom properties");
  }
  let commentCount = 0;
  if (opts.comments && kind === "docx") {
    const doc = getXml(pkg, DOC)!;
    const cx = getXml(pkg, "word/comments.xml");
    commentCount = cx ? [...cx.matchAll(/<w:comment\b/g)].length : 0;
    setXml(
      pkg,
      DOC,
      doc.replace(
        /<w:(commentRangeStart|commentRangeEnd|commentReference)\b[^>]*\/>/g,
        "",
      ),
    );
    if (cx)
      setXml(
        pkg,
        "word/comments.xml",
        cx.replace(/<w:comment\b[\s\S]*?<\/w:comment>/g, ""),
      );
  }
  const notes = [
    removed.length
      ? `Removed document properties — ${removed.join("; ")}.`
      : "No author, title or company properties were set.",
  ];
  if (opts.comments && kind === "docx")
    notes.push(
      commentCount
        ? `Removed ${commentCount} comment${commentCount === 1 ? "" : "s"}.`
        : "There were no comments.",
    );
  notes.push("Tracked changes and text inside the document are not modified.");
  return {
    outputs: [
      {
        name: `${stem(input.name)}-clean.${kind}`,
        mime:
          kind === "docx"
            ? DOCX_MIME
            : kind === "pptx"
              ? PPTX_MIME
              : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        bytes: writePkg(pkg),
      },
    ],
    notes,
    facts: { "Properties removed": removed.length },
  };
}

export function findReplaceDocx(
  input: EngineInput,
  opts: { find: string; replace: string; matchCase: boolean },
): EngineResult {
  if (!opts.find)
    throw new JobFailure(
      jobError("INVALID_PARAMS", "Enter the text to find.", { field: "find" }),
    );
  const pkg = readPkg(input.bytes, input.name);
  const re = new RegExp(
    opts.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    opts.matchCase ? "g" : "gi",
  );
  let count = 0;
  for (const part of [...pkg.keys()].filter((k) =>
    /^word\/(document|header\d*|footer\d*)\.xml$/.test(k),
  )) {
    const xml = getXml(pkg, part)!;
    setXml(
      pkg,
      part,
      xml.replace(
        /(<w:t(?:\s[^>]*)?>)([^<]*)(<\/w:t>)/g,
        (_, a: string, t: string, b: string) => {
          const decoded = decodeXml(t);
          const replaced = decoded.replace(re, () => (count++, opts.replace));
          return `${a}${encodeXml(replaced)}${b}`;
        },
      ),
    );
  }
  if (count === 0)
    throw new JobFailure(
      jobError(
        "PARSE_FAILED",
        `"${opts.find}" wasn't found. Text split across differently formatted runs can't be matched.`,
      ),
    );
  return {
    outputs: [
      {
        name: `${stem(input.name)}-edited.docx`,
        mime: DOCX_MIME,
        bytes: writePkg(pkg),
      },
    ],
    notes: [
      `Replaced ${count} occurrence${count === 1 ? "" : "s"} in the body, headers and footers. Formatting of the surrounding text is kept.`,
      "Matches split across differently formatted runs are not found.",
    ],
    facts: { Replacements: count },
  };
}

// A real OOXML picture shape with an internal media relationship, editable in PowerPoint.
export async function placeOnSlide(
  inputs: readonly import("./run").RunInput[],
  slide: number,
  progress: Progress,
): Promise<EngineResult> {
  const decks = inputs.filter((i) => i.kind === "pptx");
  const pictures = inputs.filter((i) => i.kind === "jpeg" || i.kind === "png");
  if (
    !decks.length ||
    pictures.length !== 1 ||
    decks.length + 1 !== inputs.length
  )
    throw new JobFailure(
      jobError("INVALID_PARAMS", "Select presentations and one JPEG or PNG."),
    );
  const pic = pictures[0];
  const { detectFile } = await import("@/core/detect/detect");
  const d = detectFile(pic.bytes, pic.name, pic.bytes.length);
  if (!d.ok) throw new JobFailure(d.error);
  const counts = decks.map((i) => slideParts(readPkg(i.bytes, i.name)).length);
  if (slide > counts.reduce((a, b) => a + b, 0))
    throw new JobFailure(
      jobError(
        "INVALID_PARAMS",
        "The selected slide is outside the presentation.",
      ),
    );
  const merged =
    decks.length > 1 ? await mergePptx(decks, null, progress) : undefined;
  const base = merged?.outputs[0] ?? decks[0];
  const pkg = readPkg(base.bytes, base.name),
    part = slideParts(pkg)[slide - 1],
    xml = getXml(pkg, part) ?? "";
  const [width, height] = slideSize(pkg).split("×").map(Number);
  if (!(width > 0 && height > 0) || !xml.includes("</p:spTree>"))
    throw new JobFailure(
      jobError(
        "INVALID_PARAMS",
        "This slide does not have a supported layout.",
      ),
    );
  const rels = readRels(pkg, part);
  const rel = nextRelId(rels);
  const path = freePartName(pkg, "ppt/media/fileforge." + pic.kind);
  pkg.set(path, pic.bytes);
  rels.push({
    id: rel,
    type: R + "/image",
    target: relativeTarget(part, path),
    external: false,
  });
  writeRels(pkg, part, rels);
  const types = readContentTypes(pkg);
  types.overrides.set(path, "image/" + pic.kind);
  writeContentTypes(pkg, types);
  const ids = [...xml.matchAll(/<p:cNvPr\b[^>]*>/g)].map(
    (m) => Number(attrs(m[0]).id) || 0,
  );
  const id = ids.reduce((a, b) => Math.max(a, b), 1) + 1;
  const scale = Math.min(
    (width * 0.18) / d.file.width,
    (height * 0.15) / d.file.height,
  );
  const w = Math.round(scale * d.file.width),
    h = Math.round(scale * d.file.height);
  const x = Math.round(0.96 * width - w),
    y = Math.round(0.95 * height - h);
  const shape =
    '<p:pic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' +
    R +
    '"><p:nvPicPr><p:cNvPr id="' +
    id +
    '" name="FileForge picture"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="' +
    rel +
    '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="' +
    x +
    '" y="' +
    y +
    '"/><a:ext cx="' +
    w +
    '" cy="' +
    h +
    '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
  setXml(pkg, part, xml.replace("</p:spTree>", shape + "</p:spTree>"));
  if (checkPackage(pkg).length)
    throw new JobFailure(
      jobError("VALIDATION_FAILED", "Unable to verify slide relationships."),
    );
  return {
    outputs: [
      {
        name: stem(base.name) + "-illustrated.pptx",
        mime: PPTX_MIME,
        bytes: writePkg(pkg),
      },
    ],
    notes: [
      ...(merged?.notes ?? []),
      "Editable picture added at bottom right on slide " +
        slide +
        ". Check for overlap with existing shapes.",
    ],
  };
}
