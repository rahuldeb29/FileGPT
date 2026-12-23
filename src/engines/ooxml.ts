/**
 * Minimal OOXML package toolkit: parts, relationships, content types. String-level XML
 * handling on purpose — it runs in workers (no DOMParser) and never resolves entities or
 * fetches external targets (TargetMode="External" relationships are copied verbatim).
 */
import {
  deflateSync,
  strFromU8,
  strToU8,
  unzipSync,
  zipSync,
  type Zippable,
} from "fflate";
import { JobFailure, jobError } from "@/core/contracts/job";
import { checkZipBounds } from "./archive";

export type Pkg = Map<string, Uint8Array>;

export function readPkg(bytes: Uint8Array, name: string): Pkg {
  try {
    checkZipBounds(bytes);
    return new Map(Object.entries(unzipSync(bytes)));
  } catch (err) {
    if (err instanceof JobFailure) throw err;
    throw new JobFailure(
      jobError(
        "CORRUPT_FILE",
        `"${name}" couldn't be opened as an Office document. It may be damaged or password-protected.`,
      ),
    );
  }
}

/** `level` is the deflate level for parts that compress (9 = smallest, slower). */
export function writePkg(pkg: Pkg, opts: { level?: 6 | 9 } = {}): Uint8Array {
  const files: Zippable = {};
  // [Content_Types].xml first, as Office writes it.
  const order = [...pkg.keys()].sort((a, b) =>
    a === "[Content_Types].xml" ? -1 : b === "[Content_Types].xml" ? 1 : 0,
  );
  for (const k of order) {
    const level = zipLevel(k, pkg.get(k)!);
    files[k] = [pkg.get(k)!, { level: level === 0 ? 0 : (opts.level ?? 6) }];
  }
  return zipSync(files);
}

/**
 * Deflate level for a package part or archive entry. JPEG, video and nested archives don't
 * shrink, so they're stored. PNG, GIF and WAV often do (Office writes PNGs with weak internal
 * compression), so they're deflated when that saves at least 5%.
 */
const deflatable = new WeakMap<Uint8Array, 0 | 6>();
export function zipLevel(name: string, bytes: Uint8Array): 0 | 6 {
  if (/\.(jpe?g|webp|mp4|m4a|mp3|zip|gz|7z|docx|pptx|xlsx)$/i.test(name))
    return 0;
  if (/\.(png|gif|wav)$/i.test(name)) {
    let level = deflatable.get(bytes);
    if (level === undefined) {
      level =
        deflateSync(bytes, { level: 6 }).length < bytes.length * 0.95 ? 6 : 0;
      deflatable.set(bytes, level);
    }
    return level;
  }
  return 6;
}

export const getXml = (pkg: Pkg, path: string): string | null =>
  pkg.has(path) ? strFromU8(pkg.get(path)!) : null;
export const setXml = (pkg: Pkg, path: string, xml: string): void =>
  void pkg.set(path, strToU8(xml));

export function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g))
    out[m[1]!] = m[2]!;
  return out;
}

export function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) =>
      String.fromCodePoint(parseInt(h, 16)),
    )
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
}
export function encodeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface Rel {
  id: string;
  type: string;
  target: string;
  external: boolean;
}

export function relsPathFor(part: string): string {
  const i = part.lastIndexOf("/");
  return i < 0
    ? `_rels/${part}.rels`
    : `${part.slice(0, i)}/_rels/${part.slice(i + 1)}.rels`;
}

export function readRels(pkg: Pkg, part: string): Rel[] {
  const xml = getXml(pkg, relsPathFor(part));
  if (!xml) return [];
  return [...xml.matchAll(/<Relationship\b([^>]*?)\/?>/g)].map((m) => {
    const a = attrs(m[1]!);
    return {
      id: a.Id ?? "",
      type: a.Type ?? "",
      target: a.Target ?? "",
      external: a.TargetMode === "External",
    };
  });
}

export function writeRels(pkg: Pkg, part: string, rels: readonly Rel[]): void {
  const body = rels
    .map(
      (r) =>
        `<Relationship Id="${encodeXml(r.id)}" Type="${encodeXml(r.type)}" Target="${encodeXml(r.target)}"${r.external ? ' TargetMode="External"' : ""}/>`,
    )
    .join("");
  setXml(
    pkg,
    relsPathFor(part),
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`,
  );
}

/** Absolute part name (no leading slash) for a relationship target. */
export function resolveTarget(fromPart: string, target: string): string {
  const t = decodeXml(target).split("#")[0]!;
  if (t.startsWith("/")) return normalise(t.slice(1));
  const dir = fromPart.includes("/")
    ? fromPart.slice(0, fromPart.lastIndexOf("/"))
    : "";
  return normalise(dir ? `${dir}/${t}` : t);
}

function normalise(path: string): string {
  const out: string[] = [];
  for (const seg of path.split("/")) {
    if (seg === "..") out.pop();
    else if (seg && seg !== ".") out.push(seg);
  }
  return out.join("/");
}

export function relativeTarget(fromPart: string, toPart: string): string {
  const from = fromPart.split("/").slice(0, -1);
  const to = toPart.split("/");
  let i = 0;
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
  return [...Array(from.length - i).fill(".."), ...to.slice(i)].join("/");
}

export function nextRelId(rels: readonly Rel[]): string {
  let n = rels.length + 1;
  const ids = new Set(rels.map((r) => r.id));
  while (ids.has(`rId${n}`)) n++;
  return `rId${n}`;
}

/** A free part name in the same folder: ppt/slides/slide3.xml → ppt/slides/slide7.xml. */
export function freePartName(pkg: Pkg, wanted: string): string {
  if (!pkg.has(wanted)) return wanted;
  const m = /^(.*?)(\d*)(\.[^./]+)$/.exec(wanted);
  const [base, , ext] = m ? [m[1]!, m[2], m[3]!] : [wanted, "", ""];
  for (let n = 1; ; n++) {
    const candidate = `${base}${n}${ext}`;
    if (!pkg.has(candidate)) return candidate;
  }
}

/* ---------------------------------------------------------------- content types */

export interface ContentTypes {
  defaults: Map<string, string>;
  overrides: Map<string, string>;
}

export function readContentTypes(pkg: Pkg): ContentTypes {
  const xml = getXml(pkg, "[Content_Types].xml") ?? "";
  const defaults = new Map<string, string>();
  const overrides = new Map<string, string>();
  for (const m of xml.matchAll(/<Default\b([^>]*?)\/?>/g)) {
    const a = attrs(m[1]!);
    if (a.Extension && a.ContentType)
      defaults.set(a.Extension.toLowerCase(), a.ContentType);
  }
  for (const m of xml.matchAll(/<Override\b([^>]*?)\/?>/g)) {
    const a = attrs(m[1]!);
    if (a.PartName && a.ContentType)
      overrides.set(a.PartName.replace(/^\//, ""), a.ContentType);
  }
  return { defaults, overrides };
}

export function writeContentTypes(pkg: Pkg, ct: ContentTypes): void {
  const d = [...ct.defaults]
    .map(
      ([e, t]) =>
        `<Default Extension="${encodeXml(e)}" ContentType="${encodeXml(t)}"/>`,
    )
    .join("");
  const o = [...ct.overrides]
    .filter(([p]) => pkg.has(p))
    .map(
      ([p, t]) =>
        `<Override PartName="/${encodeXml(p)}" ContentType="${encodeXml(t)}"/>`,
    )
    .join("");
  setXml(
    pkg,
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${d}${o}</Types>`,
  );
}

export function contentTypeOf(
  ct: ContentTypes,
  part: string,
): string | undefined {
  return (
    ct.overrides.get(part) ??
    ct.defaults.get(part.split(".").pop()!.toLowerCase())
  );
}

/* ---------------------------------------------------------------- integrity */

/** Remove parts no relationship chain from the package root reaches. */
export function pruneUnreachable(pkg: Pkg): number {
  const reachable = new Set<string>(["[Content_Types].xml"]);
  const stack = [""];
  const seen = new Set<string>();
  while (stack.length) {
    const part = stack.pop()!;
    if (seen.has(part)) continue;
    seen.add(part);
    const relsPath = part === "" ? "_rels/.rels" : relsPathFor(part);
    if (pkg.has(relsPath)) reachable.add(relsPath);
    const rels = part === "" ? readRootRels(pkg) : readRels(pkg, part);
    for (const r of rels) {
      if (r.external) continue;
      const target =
        part === ""
          ? normalise(r.target.replace(/^\//, ""))
          : resolveTarget(part, r.target);
      if (pkg.has(target)) {
        reachable.add(target);
        stack.push(target);
      }
    }
  }
  let removed = 0;
  for (const k of [...pkg.keys()])
    if (!reachable.has(k)) {
      pkg.delete(k);
      removed++;
    }
  return removed;
}

function readRootRels(pkg: Pkg): Rel[] {
  const xml = getXml(pkg, "_rels/.rels") ?? "";
  return [...xml.matchAll(/<Relationship\b([^>]*?)\/?>/g)].map((m) => {
    const a = attrs(m[1]!);
    return {
      id: a.Id ?? "",
      type: a.Type ?? "",
      target: a.Target ?? "",
      external: a.TargetMode === "External",
    };
  });
}

/** Structural check: every internal relationship target exists and every part has a content type. */
export function checkPackage(pkg: Pkg): string[] {
  const problems: string[] = [];
  const ct = readContentTypes(pkg);
  for (const part of pkg.keys()) {
    if (
      part.endsWith(".rels") ||
      part === "[Content_Types].xml" ||
      part.endsWith("/")
    )
      continue;
    if (!contentTypeOf(ct, part)) problems.push(`No content type for ${part}`);
    for (const r of readRels(pkg, part)) {
      if (!r.external && !pkg.has(resolveTarget(part, r.target)))
        problems.push(`${part} → missing ${r.target}`);
    }
  }
  return problems;
}
