import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
} from "pdf-lib";
const name = PDFName.of;
export type Show = {
  ref: PDFRef;
  start: number;
  end: number;
  resource: string;
  operator: string;
};
export type Span = { id: string; advance: number };
export const showId = (s: Show) => s.ref.objectNumber + ":" + s.start;
function content(doc: PDFDocument, i: number) {
  const c = doc.getPage(i).node.lookup(name("Contents"));
  const entries =
    c instanceof PDFArray
      ? c.asArray()
      : [doc.getPage(i).node.get(name("Contents"))];
  return entries.map((r) => (r instanceof PDFRef ? r : null));
}
function read(doc: PDFDocument, ref: PDFRef) {
  const raw = doc.context.lookup(ref);
  if (!(raw instanceof PDFRawStream)) throw Error("Unknown page stream.");
  const data = decodePDFRawStream(raw).decode();
  if (data.length > 6000000)
    throw Error("Page stream is too large to rewrite.");
  let source = "";
  // Latin-1 TextDecoder would remap bytes 80..9f. Maintain byte offsets exactly.
  for (let n = 0; n < data.length; n += 8192)
    source += String.fromCharCode(...data.subarray(n, n + 8192));
  return source;
}
// Only index text-show operands in page content. Strings can contain literal
// operators, escaped parentheses, octal escapes and arbitrary binary bytes.
export function shows(doc: PDFDocument, page: number) {
  const result: Show[] = [];
  let resource = "";
  const stack: string[] = [];
  try {
    const refs = content(doc, page);
    const shared = new Set<number>();
    if (doc.getPageCount() > 1)
      for (let i = 0; i < doc.getPageCount(); i++)
        if (i !== page)
          for (const r of content(doc, i)) if (r) shared.add(r.objectNumber);
    for (const ref of refs) {
      if (
        !ref ||
        shared.has(ref.objectNumber) ||
        refs.filter((r) => r === ref).length !== 1
      )
        return [];
      const s = read(doc, ref);
      let start = -1,
        font = "",
        depth = 0;
      for (let i = 0; i < s.length;) {
        const ch = s[i],
          at = i++;
        if (/[\0\t\n\f\r ]/.test(ch)) continue;
        if (ch === "%") {
          while (i < s.length && !/[\r\n]/.test(s[i])) i++;
          continue;
        }
        if (ch === "(") {
          let level = 1;
          while (i < s.length && level) {
            const c = s[i++];
            if (c === "\\") i++;
            else if (c === "(") level++;
            else if (c === ")") level--;
          }
          if (level) return [];
          if (!depth) start = at;
          continue;
        }
        if (ch === "<" && s[i] !== "<") {
          i = s.indexOf(">", i) + 1;
          if (!i) return [];
          if (!depth) start = at;
          continue;
        }
        if (ch === "[" || ch === "<") {
          if (!depth) start = at;
          depth++;
          if (ch === "<") i++;
          continue;
        }
        if (ch === "]" || ch === ">") {
          if (--depth < 0) return [];
          if (ch === ">") i++;
          continue;
        }
        while (i < s.length && !/[\0\t\n\f\r ()<>\[\]\/%]/.test(s[i])) i++;
        if (depth) continue;
        const token = s.slice(at, i);
        if (ch === "/") {
          font = token.slice(1);
          continue;
        }
        if (/^[-+.\d]/.test(ch)) continue;
        if (["BI", "ID", "EI", "'", '"'].includes(token)) return [];
        if (token === "q") stack.push(resource);
        if (token === "Q") resource = stack.pop() ?? "";
        if (token === "Tf") resource = font;
        if (token === "Tj" || token === "TJ") {
          if (start < 0 || !resource) return [];
          result.push({ ref, start, end: i, resource, operator: token });
        }
        start = -1;
      }
      if (depth) return [];
    }
  } catch {
    return [];
  }
  return result;
}

export function fontResource(doc: PDFDocument, page: number, key: string) {
  return doc
    .getPage(page)
    .node.Resources()
    ?.lookupMaybe(name("Font"), PDFDict)
    ?.lookupMaybe(name(key), PDFDict);
}
// Retain the original text matrix advance so later relative shows stay put.
// Replacements are painted separately in page space, using the original resource
// when its character map covers the replacement.
export function eraseShows(doc: PDFDocument, page: number, spans: Span[]) {
  if (!spans.length) return;
  const index = new Map(shows(doc, page).map((r) => [showId(r), r]));
  const edits = new Map<
    PDFRef,
    { start: number; end: number; advance: number }[]
  >();
  for (const { id, advance } of spans) {
    const r = index.get(id);
    if (!r || !Number.isFinite(advance))
      throw Error("This text run cannot be isolated safely.");
    index.delete(id);
    const list = edits.get(r.ref) ?? [];
    list.push({ ...r, advance });
    edits.set(r.ref, list);
  }
  for (const [ref, list] of edits) {
    const original = read(doc, ref);
    let cursor = 0;
    const pieces: string[] = [];
    for (const r of list.sort((a, b) => a.start - b.start)) {
      pieces.push(
        original.slice(cursor, r.start),
        "[" + (-r.advance).toFixed(5) + "] TJ",
      );
      cursor = r.end;
    }
    pieces.push(original.slice(cursor));
    doc.context.assign(
      ref,
      doc.context.flateStream(
        Uint8Array.from(pieces.join(""), (c) => c.charCodeAt(0)),
      ),
    );
  }
}
