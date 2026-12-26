/**
 * Removes empty or repeated rows from a workbook in place. Only row numbers change, so styles,
 * charts, pictures and everything else in the file stay as they were. Every reference that points
 * below a removed row moves with it: formulas, merges, filters, tables, names and charts.
 */
import { JobFailure, jobError } from "@/core/contracts/job";
import {
  attrs,
  decodeXml,
  encodeXml,
  getXml,
  readContentTypes,
  readPkg,
  readRels,
  resolveTarget,
  setXml,
  writeContentTypes,
  writePkg,
  writeRels,
  type Pkg,
} from "./ooxml";
import { stem, type EngineInput, type EngineResult } from "./types";

const refuse = (message: string) =>
  new JobFailure(jobError("OPERATION_NOT_APPLICABLE", message));

/** Where a row went. `gone` lists the removed rows in order. */
class Moves {
  constructor(readonly gone: readonly number[]) {}
  /** Removed rows above `row`, not counting itself. */
  private above(row: number) {
    let lo = 0,
      hi = this.gone.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.gone[mid]! < row) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  removed(row: number) {
    return this.gone[this.above(row)] === row;
  }
  first(row: number) {
    return row - this.above(row);
  }
  last(row: number) {
    return row - this.above(row + 1);
  }
}

const REF =
  /"(?:[^"]|"")*"|((?:'(?:[^']|'')+'|[A-Za-z_\u0080-\uffff][\w.\u0080-\uffff]*)!)?(?:(\$?[A-Za-z]{1,3})(\$?)(\d{1,7})(?::(\$?[A-Za-z]{1,3})(\$?)(\d{1,7}))?|(\$?)(\d{1,7}):(\$?)(\d{1,7}))(?![\w(.!])/g;
interface Found {
  readonly sheet: string | null;
  /** Column, dollar sign and row of both ends. */
  readonly a: readonly [string, string, number];
  readonly b: readonly [string, string, number] | null;
}
/** Calls `change` for every cell reference outside text and other workbooks. */
function eachRef(formula: string, change: (ref: Found) => string | null) {
  return formula.replace(REF, (...m) => {
    const all = m[0] as string,
      at = m[12] as number,
      before = at ? formula[at - 1]! : "";
    if (all[0] === '"' || /[\w.$\]!:\u0080-\uffff]/.test(before)) return all;
    const prefix = m[1] as string | undefined;
    const sheet = prefix
      ? prefix.slice(0, -1).replace(/^'|'$/g, "").replace(/''/g, "'")
      : null;
    const whole = m[4] === undefined;
    const next = change({
      sheet,
      a: whole
        ? ["", m[8] as string, Number(m[9])]
        : [m[2] as string, m[3] as string, Number(m[4])],
      b: whole
        ? ["", m[10] as string, Number(m[11])]
        : m[7] === undefined
          ? null
          : [m[5] as string, m[6] as string, Number(m[7])],
    });
    return next === null ? all : (prefix ?? "") + next;
  });
}
const written = (a: Found["a"], b: Found["b"]) =>
  a[0] + a[1] + a[2] + (b ? ":" + b[0] + b[1] + b[2] : "");

function moved({ a, b }: Found, moves: Moves): string {
  if (!b)
    return moves.removed(a[2])
      ? "#REF!"
      : written([a[0], a[1], moves.first(a[2])], null);
  const top = moves.first(a[2]),
    end = moves.last(b[2]);
  return top > end ? "#REF!" : written([a[0], a[1], top], [b[0], b[1], end]);
}
/** A plain reference or a list of them, as in `sqref`. Ranges that vanished are left out. */
const area = (list: string, moves: Moves) =>
  list
    .split(/\s+/)
    .map((ref) => eachRef(ref, (f) => moved(f, moves)))
    .filter((ref) => ref && !ref.includes("#REF!"))
    .join(" ");

const columnNumber = (name: string) =>
  [...name.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
function columnName(n: number) {
  let name = "";
  for (; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}
/** A formula filled down or across: relative parts move, parts with a dollar sign stay. */
function filled(formula: string, rows: number, columns: number) {
  const shift = ([column, fixed, row]: Found["a"]): Found["a"] => [
    column && !column.startsWith("$")
      ? columnName(columnNumber(column) + columns)
      : column,
    fixed,
    fixed ? row : row + rows,
  ];
  return eachRef(formula, ({ a, b }) => written(shift(a), b && shift(b)));
}

interface Cell {
  readonly tag: string;
  readonly column: number;
  readonly body: string;
  /** What the cell shows, for comparing rows. */
  readonly value: string;
  readonly formula: string | null;
}
interface Row {
  readonly number: number;
  readonly tag: string;
  readonly cells: Cell[];
}

const attribute = (tag: string, name: string, value: string) =>
  new RegExp(`\\s${name}="[^"]*"`).test(tag)
    ? tag.replace(new RegExp(`(\\s${name}=")[^"]*"`), (_, a) => a + value + '"')
    : `${tag} ${name}="${value}"`;

function readRows(data: string, strings: readonly string[]): Row[] {
  const rows: Row[] = [];
  const shared = new Map<
    string,
    { text: string; row: number; column: number }
  >();
  let last = 0;
  for (const m of data.matchAll(
    /<row\b((?:"[^"]*"|[^">])*?)(?:\/>|>([\s\S]*?)<\/row>)/g,
  )) {
    const number = Number(attrs(m[1]!).r ?? last + 1);
    last = number;
    const cells: Cell[] = [];
    let at = 0;
    for (const c of (m[2] ?? "").matchAll(
      /<c\b((?:"[^"]*"|[^">])*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
    )) {
      const tag = c[1]!,
        found = attrs(tag);
      let body = c[2] ?? "";
      const column = found.r
        ? columnNumber(found.r.replace(/\d+$/, ""))
        : at + 1;
      at = column;
      const f = /<f\b((?:"[^"]*"|[^">])*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(body);
      let formula = f ? decodeXml(f[2] ?? "") : null;
      if (f) {
        const kind = attrs(f[1]!);
        if (kind.t === "dataTable")
          throw refuse(
            "This workbook has a what-if data table. Its rows can’t be removed safely here.",
          );
        if (kind.t === "shared") {
          // Copies of a filled formula depend on their distance to the first one, which changes.
          if (formula)
            shared.set(kind.si!, { text: formula, row: number, column });
          const from = shared.get(kind.si!);
          if (!from) throw refuse("A formula in this workbook can’t be read.");
          formula = filled(from.text, number - from.row, column - from.column);
          body = body.replace(f[0], () => `<f>${encodeXml(formula!)}</f>`);
        }
      }
      const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
      const value =
        found.t === "s"
          ? (strings[Number(raw)] ?? "")
          : found.t === "inlineStr"
            ? textOf(body)
            : (raw ?? "");
      cells.push({ tag, column, body, value: value.trim(), formula });
    }
    rows.push({ number, tag: m[1]!, cells });
  }
  return rows;
}
const textOf = (xml: string) =>
  [
    ...xml
      .replace(/<rPh\b[\s\S]*?<\/rPh>/g, "")
      .matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g),
  ]
    .map((t) => decodeXml(t[1]!))
    .join("");

/** Rows that hold a picture or chart, or part of a tall merged cell. They are never removed. */
function occupied(pkg: Pkg, part: string, xml: string) {
  const held = new Set<number>();
  const hold = (from: number, to: number) => {
    for (let r = from; r <= Math.min(to, from + 5000); r++) held.add(r);
  };
  for (const m of xml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g))
    eachRef(m[1]!, ({ a, b }) => {
      if (b && b[2] > a[2]) hold(a[2], b[2]);
      return null;
    });
  for (const rel of readRels(pkg, part)) {
    if (!rel.type.endsWith("/drawing")) continue;
    const drawing = getXml(pkg, resolveTarget(part, rel.target)) ?? "";
    for (const m of drawing.matchAll(
      /<(\w+:)?(?:twoCellAnchor|oneCellAnchor)\b[\s\S]*?<\/(?:\w+:)?(?:twoCellAnchor|oneCellAnchor)>/g,
    )) {
      const at = [...m[0].matchAll(/<(?:\w+:)?row>(\d+)</g)].map(
        (r) => Number(r[1]) + 1,
      );
      if (at.length) hold(at[0]!, at[1] ?? at[0]!);
    }
  }
  return held;
}

export interface RowCleaning {
  readonly empty: boolean;
  readonly duplicates: boolean;
}
export function removeRows(
  input: EngineInput,
  want: RowCleaning,
): EngineResult {
  const pkg = readPkg(input.bytes, input.name);
  const main = "xl/workbook.xml";
  const book = getXml(pkg, main);
  if (!book)
    throw refuse("This workbook stores its sheets in an unusual place.");
  const links = readRels(pkg, main);
  const sheets = [...book.matchAll(/<sheet\b[^>]*>/g)].flatMap((m) => {
    const a = attrs(m[0]);
    const rel = links.find((l) => l.id === a["r:id"]);
    return rel?.type.endsWith("/worksheet")
      ? [
          {
            name: decodeXml(a.name ?? ""),
            part: resolveTarget(main, rel.target),
          },
        ]
      : [];
  });
  if (!sheets.length) throw refuse("No worksheets were found in this file.");
  const stringPart = links.find((l) => l.type.endsWith("/sharedStrings"));
  const strings = [
    ...(
      (stringPart && getXml(pkg, resolveTarget(main, stringPart.target))) ??
      ""
    ).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g),
  ].map((m) => textOf(m[1] ?? ""));

  const read = sheets.map(({ name, part }) => {
    const xml = getXml(pkg, part) ?? "";
    const data = /<sheetData\b[^>]*?(?:\/>|>([\s\S]*?)<\/sheetData>)/.exec(xml);
    if (!data) throw refuse(`The sheet “${name}” can’t be read.`);
    return { name, part, xml, data, rows: readRows(data[1] ?? "", strings) };
  });
  // A row that a formula elsewhere names on its own has a role, even when it is empty.
  const named = new Map(
    sheets.map((s) => [s.name.toLowerCase(), new Set<number>()]),
  );
  const names = [...book.matchAll(/<definedName\b[^>]*>([^<]*)</g)].map((m) =>
    decodeXml(m[1]!),
  );
  const note = (formula: string, sheet: string, row: number) =>
    eachRef(formula, (ref) => {
      if (ref.b && ref.b[2] !== ref.a[2]) return null;
      const target = (ref.sheet ?? sheet).toLowerCase();
      if (target !== sheet.toLowerCase() || ref.a[2] !== row)
        named.get(target)?.add(ref.a[2]);
      return null;
    });
  for (const s of read)
    for (const r of s.rows)
      for (const c of r.cells) if (c.formula) note(c.formula, s.name, r.number);
  for (const n of names) note(n, "", 0);

  let empty = 0,
    repeated = 0,
    kept = 0;
  const changed: string[] = [];
  const moves = new Map<string, Moves>();
  for (const s of read) {
    const held = occupied(pkg, s.part, s.xml);
    const single = named.get(s.name.toLowerCase())!;
    const filledRows = s.rows.filter((r) =>
      r.cells.some((c) => c.value || c.formula),
    );
    const gone: number[] = [];
    const drop = (row: number) => {
      if (held.has(row) || single.has(row)) {
        kept++;
        return false;
      }
      gone.push(row);
      return true;
    };
    if (want.empty) {
      let next = 1;
      for (const { number } of filledRows) {
        // A long gap would list a million rows. Nobody fills a sheet that way on purpose.
        if (number - next > 200_000)
          throw refuse(
            `The sheet “${s.name}” has a gap of ${number - next} rows.`,
          );
        for (; next < number; next++) if (drop(next)) empty++;
        next = number + 1;
      }
    }
    if (want.duplicates) {
      const seen = new Set<string>();
      for (const r of filledRows) {
        const key = JSON.stringify(
          r.cells
            .filter((c) => c.value || c.formula)
            .map((c) => [c.column, c.value || c.formula]),
        );
        if (!seen.has(key)) seen.add(key);
        else if (drop(r.number)) repeated++;
      }
    }
    if (!gone.length) continue;
    const rels = readRels(pkg, s.part);
    if (rels.some((r) => r.type.endsWith("/pivotTable")))
      throw refuse(
        `The sheet “${s.name}” holds a pivot table. Remove its rows in Excel, so the table can be refreshed.`,
      );
    gone.sort((a, b) => a - b);
    moves.set(s.name.toLowerCase(), new Moves(gone));
    changed.push(s.name);
  }
  const what =
    want.empty && want.duplicates
      ? "empty or repeated"
      : want.empty
        ? "empty"
        : "repeated";
  if (!moves.size)
    return {
      outputs: [{ name: input.name, mime: XLSX, bytes: input.bytes.slice() }],
      notes: [
        kept
          ? `No ${what} rows were removed. ${kept} ${kept === 1 ? "is" : "are"} used by a formula, a merged cell or a picture.`
          : `No ${what} rows were found, so the workbook is unchanged.`,
      ],
    };

  const adjust = (formula: string, own: string) =>
    eachRef(formula, (ref) => {
      const m = moves.get((ref.sheet ?? own).toLowerCase());
      return m ? moved(ref, m) : null;
    });
  const inside = (xml: string, own: string, tags: string) =>
    xml.replace(
      new RegExp(`(<(${tags})\\b[^>]*>)([^<]+)(</\\2>)`, "g"),
      (_, open: string, _t: string, text: string, close: string) =>
        open + encodeXml(adjust(decodeXml(text), own)) + close,
    );
  for (const s of read) {
    const m = moves.get(s.name.toLowerCase());
    const rows = s.rows
      .filter((r) => !m?.removed(r.number))
      .map((r) => {
        const number = m ? m.first(r.number) : r.number;
        const cells = r.cells.map((c) => {
          const body = c.formula
            ? inside(c.body, s.name, "f").replace(
                /(<f\b[^>]*\bref=")([^"]+)"/,
                (_, a: string, ref: string) =>
                  a + (m ? area(ref, m) : ref) + '"',
              )
            : c.body;
          const tag = attribute(c.tag, "r", columnName(c.column) + number);
          return `<c${tag}>${body}</c>`;
        });
        return `<row${attribute(r.tag, "r", String(number))}>${cells.join("")}</row>`;
      });
    const start = s.data.index,
      head = s.xml.slice(0, start),
      tail = s.xml.slice(start + s.data[0].length);
    const around = (xml: string) => {
      let out = inside(xml, s.name, "formula|formula1|formula2|xm:f");
      if (!m) return out;
      out = out
        .replace(
          /\s(ref|sqref|activeCell|topLeftCell)="([^"]*)"/g,
          (_, name: string, ref: string) => {
            const next = area(ref, m);
            return ` ${name}="${next || "A1"}"`;
          },
        )
        .replace(
          /<xm:sqref>([^<]*)<\/xm:sqref>/g,
          (_, ref: string) => `<xm:sqref>${area(ref, m) || "A1"}</xm:sqref>`,
        )
        .replace(/<rowBreaks\b[\s\S]*?<\/rowBreaks>/, (b) =>
          b.replace(
            /\bid="(\d+)"/g,
            (_, id: string) => `id="${m.last(Number(id))}"`,
          ),
        );
      return out;
    };
    setXml(
      pkg,
      s.part,
      around(head) + `<sheetData>${rows.join("")}</sheetData>` + around(tail),
    );
    if (!m) continue;
    for (const rel of readRels(pkg, s.part)) {
      const part = resolveTarget(s.part, rel.target);
      const xml = getXml(pkg, part);
      if (!xml) continue;
      if (/\/(?:table|comments|threadedComment)$/.test(rel.type))
        setXml(
          pkg,
          part,
          inside(
            xml,
            s.name,
            "calculatedColumnFormula|totalsRowFormula",
          ).replace(
            /\sref="([^"]*)"/g,
            (_, ref: string) => ` ref="${area(ref, m) || "A1"}"`,
          ),
        );
      else if (rel.type.endsWith("/vmlDrawing"))
        setXml(
          pkg,
          part,
          xml.replace(
            /<x:Row>(\d+)<\/x:Row>/g,
            (_, r: string) => `<x:Row>${m.first(Number(r) + 1) - 1}</x:Row>`,
          ),
        );
      else if (rel.type.endsWith("/drawing"))
        setXml(
          pkg,
          part,
          xml.replace(
            /<((?:\w+:)?row)>(\d+)</g,
            (_, tag: string, r: string) =>
              `<${tag}>${m.first(Number(r) + 1) - 1}<`,
          ),
        );
    }
  }
  for (const [part] of pkg)
    if (/^xl\/(?:charts|chartsheets)\/[^/]+\.xml$/.test(part))
      setXml(pkg, part, inside(getXml(pkg, part)!, "", "c:f|f|cx:f"));
    else if (/pivotCacheDefinition\d*\.xml$/.test(part))
      setXml(
        pkg,
        part,
        getXml(pkg, part)!.replace(/<worksheetSource\b[^>]*>/, (tag) => {
          const a = attrs(tag),
            m = moves.get(decodeXml(a.sheet ?? "").toLowerCase());
          return m && a.ref
            ? tag.replace(`ref="${a.ref}"`, `ref="${area(a.ref, m)}"`)
            : tag;
        }),
      );
  // Excel rebuilds the calculation order and every result when it opens the file.
  let next = inside(book, "", "definedName");
  next = /<calcPr\b/.test(next)
    ? next.replace(/<calcPr\b[^>]*?(\/?)>/, (tag, end: string) =>
        tag.includes("fullCalcOnLoad")
          ? tag
          : tag.slice(0, end ? -2 : -1) + ` fullCalcOnLoad="1"${end}>`,
      )
    : next;
  setXml(pkg, main, next);
  if (pkg.delete("xl/calcChain.xml")) {
    writeRels(
      pkg,
      main,
      links.filter((l) => !l.type.endsWith("/calcChain")),
    );
    const types = readContentTypes(pkg);
    types.overrides.delete("/xl/calcChain.xml");
    types.overrides.delete("xl/calcChain.xml");
    writeContentTypes(pkg, types);
  }
  const count = (n: number, kind: string) =>
    `${n} ${kind} row${n === 1 ? "" : "s"}`;
  const formulas = read.some((s) =>
    s.rows.some((r) => r.cells.some((c) => c.formula)),
  );
  return {
    outputs: [
      {
        name: `${stem(input.name)}-cleaned.xlsx`,
        mime: XLSX,
        bytes: writePkg(pkg),
      },
    ],
    notes: [
      `Removed ${[empty && count(empty, "empty"), repeated && count(repeated, "repeated")].filter(Boolean).join(" and ")} from ${changed.map((n) => `“${n}”`).join(", ")}.`,
      ...(kept
        ? [
            `${count(kept, what)} stayed, because a formula, a merged cell or a picture uses ${kept === 1 ? "it" : "them"}.`,
          ]
        : []),
      ...(formulas
        ? [
            "Formulas follow the rows they refer to. Excel recalculates them when the file opens.",
          ]
        : []),
      ...(read.some((s) =>
        s.rows.some((r) =>
          r.cells.some(
            (c) => c.formula && /\b(?:INDIRECT|OFFSET)\(/i.test(c.formula),
          ),
        ),
      )
        ? [
            "This workbook builds some references from text or offsets (INDIRECT, OFFSET). Check those cells.",
          ]
        : []),
    ],
    facts: { "Empty rows removed": empty, "Repeated rows removed": repeated },
  };
}
const XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
