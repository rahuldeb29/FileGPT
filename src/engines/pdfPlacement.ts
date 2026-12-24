/**
 * How large every picture is shown. A photo that fills two inches of a page needs far fewer pixels
 * than one that fills the page, and only the drawing instructions tell them apart.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
  type PDFObject,
} from "pdf-lib";

export interface Shown {
  /** The largest size it is drawn at, in inches along its own sides. */
  readonly width: number;
  readonly height: number;
}
type Matrix = readonly [number, number, number, number, number, number];

const N = PDFName.of;
/** Limits on the work for one document. Past them nothing is claimed about any picture. */
const MOST_BYTES = 24_000_000;
const MOST_DRAWS = 50_000;
const SPACE = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) SPACE[c] = 1;
const BREAK = SPACE.slice();
for (const c of "()<>[]{}/%") BREAK[c.charCodeAt(0)] = 1;

const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];
const text = (s: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...s.subarray(from, to));

/** Calls back for `q`, `Q`, `cm` and `Do`, and steps over strings and inline pictures. */
function scan(
  s: Uint8Array,
  on: (operator: string, numbers: number[], name: string) => void,
) {
  let numbers: number[] = [],
    name = "";
  for (let i = 0; i < s.length;) {
    const c = s[i]!;
    if (SPACE[c]) i++;
    else if (c === 37) while (i < s.length && s[i] !== 10 && s[i] !== 13) i++;
    else if (c === 40) {
      for (let depth = 0; i < s.length; i++) {
        if (s[i] === 92) i++;
        else if (s[i] === 40) depth++;
        else if (s[i] === 41 && --depth === 0) break;
      }
      i++;
    } else if (c === 60 && s[i + 1] !== 60) {
      while (i < s.length && s[i] !== 62) i++;
      i++;
    } else {
      const from = i++;
      if (BREAK[c] && c !== 47) continue;
      while (i < s.length && !BREAK[s[i]!]) i++;
      if (c === 47) name = text(s, from + 1, Math.min(i, from + 256));
      else if (c < 58) {
        // Path data can be millions of numbers. Only the last six can matter.
        if (numbers.length === 6) numbers.shift();
        numbers.push(Number(text(s, from, Math.min(i, from + 40))));
      } else {
        const token = i - from > 2 ? "" : text(s, from, i);
        if (token === "ID") {
          // The end marker of an inline picture stands alone between white space.
          i++;
          while (
            i < s.length &&
            !(
              SPACE[s[i - 1]!] &&
              s[i] === 69 &&
              s[i + 1] === 73 &&
              (i + 2 >= s.length || BREAK[s[i + 2]!])
            )
          )
            i++;
          i += 2;
        } else if (["q", "Q", "cm", "Do"].includes(token))
          on(token, numbers, name);
        numbers = [];
      }
    }
  }
}

function matrixOf(value: PDFObject | undefined): Matrix {
  if (value instanceof PDFArray && value.size() === 6) {
    const m = value.asArray().map((_, i) => {
      const v = value.lookup(i);
      return v instanceof PDFNumber ? v.asNumber() : NaN;
    });
    if (m.every(Number.isFinite)) return m as unknown as Matrix;
  }
  return [1, 0, 0, 1, 0, 0];
}

/**
 * The size of every picture whose uses are all drawn by page content. A picture that is also part
 * of an annotation, a pattern or a font is left out, because its size there is not followed.
 */
export function shownSizes(doc: PDFDocument): Map<PDFRef, Shown> {
  const found = new Map<PDFRef, Shown>();
  const visited = new Set<PDFDict>();
  const streams = new Map<PDFRawStream, Uint8Array>();
  let bytes = 0,
    draws = 0;
  const decoded = (stream: PDFRawStream) => {
    let data = streams.get(stream);
    if (!data) {
      data = decodePDFRawStream(stream).decode();
      streams.set(stream, data);
    }
    // Counted at every use: a form drawn many times is also read many times.
    if ((bytes += data.length) > MOST_BYTES) throw Error("too much content");
    return data;
  };
  const walk = (
    data: Uint8Array,
    resources: PDFDict | undefined,
    start: Matrix,
    unit: number,
    depth: number,
  ) => {
    if (depth > 12) throw Error("nested too deeply");
    const objects = resources?.lookup(N("XObject"));
    if (objects instanceof PDFDict) visited.add(objects);
    let matrix = start;
    const saved: Matrix[] = [];
    scan(data, (operator, numbers, name) => {
      if (operator === "q") saved.push(matrix);
      else if (operator === "Q") matrix = saved.pop() ?? matrix;
      else if (operator === "cm") {
        if (numbers.length === 6)
          matrix = times(numbers as unknown as Matrix, matrix);
      } else if (objects instanceof PDFDict) {
        if (++draws > MOST_DRAWS) throw Error("too many drawings");
        const ref = objects.get(N(name)),
          target = objects.lookup(N(name));
        if (!(target instanceof PDFRawStream)) return;
        const kind = target.dict.lookup(N("Subtype"));
        if (kind === N("Image") && ref instanceof PDFRef) {
          const [a, b, c, d] = matrix;
          const old = found.get(ref);
          found.set(ref, {
            width: Math.max(old?.width ?? 0, Math.hypot(a, b) * unit),
            height: Math.max(old?.height ?? 0, Math.hypot(c, d) * unit),
          });
        } else if (kind === N("Form")) {
          const own = target.dict.lookup(N("Resources"));
          walk(
            decoded(target),
            own instanceof PDFDict ? own : resources,
            times(matrixOf(target.dict.lookup(N("Matrix"))), matrix),
            unit,
            depth + 1,
          );
        }
      }
    });
  };
  try {
    for (const page of doc.getPages()) {
      const contents = page.node.Contents();
      const parts =
        contents instanceof PDFArray
          ? contents.asArray().map((_, i) => contents.lookup(i))
          : [contents];
      const data = parts.map((p) =>
        p instanceof PDFRawStream ? decoded(p) : new Uint8Array(),
      );
      // The parts are one stream. White space keeps the operators at a seam apart.
      const all = new Uint8Array(data.reduce((n, d) => n + d.length + 1, 0));
      let at = 0;
      for (const d of data) {
        all.set(d, at);
        at += d.length;
        all[at++] = 32;
      }
      const unit = page.node.lookup(N("UserUnit"));
      walk(
        all,
        page.node.Resources(),
        [1, 0, 0, 1, 0, 0],
        (unit instanceof PDFNumber ? unit.asNumber() : 1) / 72,
        0,
      );
    }
  } catch {
    return new Map();
  }
  // Any other list of pictures belongs to something that was not followed.
  const elsewhere = (o: PDFObject | undefined) => {
    if (o instanceof PDFRawStream) elsewhere(o.dict);
    else if (o instanceof PDFArray) o.asArray().forEach(elsewhere);
    else if (o instanceof PDFDict)
      for (const [key, value] of o.entries()) {
        const list = key === N("XObject") ? o.lookup(key) : undefined;
        if (!(list instanceof PDFDict)) elsewhere(value);
        else if (!visited.has(list))
          for (const ref of list.values())
            if (ref instanceof PDFRef) found.delete(ref);
      }
  };
  for (const [, o] of doc.context.enumerateIndirectObjects()) elsewhere(o);
  return found;
}
