/**
 * Data engine: CSV, TSV, JSON, XML and YAML conversion, formatting, validation and cleaning.
 * Parsing is defensive: XML documents that declare entities are refused (no entity expansion,
 * no external fetches), YAML alias expansion is capped by the parser.
 */
import Papa from "papaparse";
import { XMLBuilder, XMLParser, XMLValidator } from "fast-xml-parser";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { JobFailure, jobError } from "@/core/contracts/job";
import { stem, type EngineInput, type EngineResult } from "./types";

export type Row = Record<string, unknown>;

function text(input: EngineInput): string {
  return new TextDecoder("utf-8").decode(input.bytes).replace(/^﻿/, "");
}
const enc = (s: string) => new TextEncoder().encode(s);
const out = (name: string, mime: string, s: string) => ({
  name,
  mime,
  bytes: enc(s),
});
const fail = (message: string, details?: Record<string, string | number>) =>
  new JobFailure(jobError("PARSE_FAILED", message, details));

/* ---------------------------------------------------------------- parsing */

export function parseDelimited(
  src: string,
  delimiter: "" | "," | "\t" | ";",
  header: boolean,
): { rows: Row[] | string[][]; fields: string[]; errors: string[] } {
  const res = Papa.parse<Row | string[]>(src, {
    header,
    delimiter,
    skipEmptyLines: "greedy",
    dynamicTyping: false,
  });
  const errors = res.errors
    .slice(0, 5)
    .map((e) => `Row ${(e.row ?? 0) + 1}: ${e.message}`);
  if (res.data.length === 0) throw fail("No rows found. Is the file empty?");
  return {
    rows: res.data as Row[] | string[][],
    fields: res.meta.fields ?? [],
    errors,
  };
}

/** Numbers and booleans become typed values when the whole cell is unambiguous. */
export function typed(value: string): unknown {
  const v = value.trim();
  if (v === "") return value;
  if (/^-?(0|[1-9]\d{0,14})(\.\d+)?([eE][+-]?\d+)?$/.test(v)) return Number(v);
  if (v === "true" || v === "false") return v === "true";
  return value;
}

export function parseJson(src: string): unknown {
  try {
    return JSON.parse(src);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const pos = /position (\d+)/.exec(msg);
    if (pos) {
      const before = src.slice(0, Number(pos[1]));
      const line = before.split("\n").length;
      const col = before.length - before.lastIndexOf("\n");
      throw fail(
        `Invalid JSON at line ${line}, column ${col}: ${msg.replace(/ in JSON at position \d+.*$/, "")}.`,
        { line, column: col },
      );
    }
    throw fail(`Invalid JSON: ${msg}`);
  }
}

function guardXml(src: string): void {
  if (/<!ENTITY/i.test(src))
    throw fail(
      "This XML declares entities. FileForge refuses entity declarations to prevent expansion attacks.",
    );
  const valid = XMLValidator.validate(src);
  if (valid !== true)
    throw fail(`Invalid XML at line ${valid.err.line}: ${valid.err.msg}`, {
      line: valid.err.line,
    });
}

/** Turn JSON into a list of flat rows: arrays of objects as-is; one object becomes one row. */
export function toRows(value: unknown): Row[] {
  const list = Array.isArray(value) ? value : [value];
  return list.map((item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? flatten(item as Row)
      : { value: item },
  );
}

function flatten(obj: Row, prefix = "", outRow: Row = {}): Row {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v))
      flatten(v as Row, key, outRow);
    else outRow[key] = Array.isArray(v) ? JSON.stringify(v) : v;
  }
  return outRow;
}

export function columnsOf(rows: readonly Row[]): string[] {
  const cols: string[] = [];
  const seen = new Set<string>();
  for (const r of rows)
    for (const k of Object.keys(r))
      if (!seen.has(k)) {
        seen.add(k);
        cols.push(k);
      }
  return cols;
}

export function rowsToDelimited(
  rows: readonly Row[],
  delimiter: "," | "\t" = ",",
  columns = columnsOf(rows),
): string {
  return Papa.unparse(
    {
      fields: columns,
      data: rows.map((r) =>
        columns.map((c) => (r[c] === undefined || r[c] === null ? "" : r[c])),
      ),
    },
    { delimiter, newline: "\r\n" },
  );
}

/* ---------------------------------------------------------------- operations */

export function csvToJson(
  input: EngineInput,
  opts: { header: boolean; types: boolean; delimiter: "" | "," | "\t" | ";" },
): EngineResult {
  const { rows, errors } = parseDelimited(
    text(input),
    opts.delimiter,
    opts.header,
  );
  const data = opts.types
    ? (rows as (Row | string[])[]).map((r) =>
        Array.isArray(r)
          ? r.map(typed)
          : Object.fromEntries(
              Object.entries(r).map(([k, v]) => [
                k,
                typeof v === "string" ? typed(v) : v,
              ]),
            ),
      )
    : rows;
  return {
    outputs: [
      out(
        `${stem(input.name)}.json`,
        "application/json",
        JSON.stringify(data, null, 2) + "\n",
      ),
    ],
    notes: [
      `Converted ${rows.length} rows.`,
      ...(errors.length ? [`Parser warnings: ${errors.join("; ")}`] : []),
    ],
    facts: { Rows: rows.length },
  };
}

export function jsonToCsv(
  input: EngineInput,
  delimiter: "," | "\t",
): EngineResult {
  const rows = toRows(parseJson(text(input)));
  const cols = columnsOf(rows);
  const ext = delimiter === "\t" ? "tsv" : "csv";
  return {
    outputs: [
      out(
        `${stem(input.name)}.${ext}`,
        delimiter === "\t" ? "text/tab-separated-values" : "text/csv",
        rowsToDelimited(rows, delimiter, cols) + "\r\n",
      ),
    ],
    notes: [
      `${rows.length} rows, ${cols.length} columns. Nested objects become dotted column names; arrays are written as JSON text.`,
    ],
    facts: { Rows: rows.length, Columns: cols.length },
  };
}

export function delimitedConvert(
  input: EngineInput,
  to: "," | "\t",
): EngineResult {
  const from = to === "," ? "\t" : ",";
  const { rows } = parseDelimited(text(input), from, false);
  const data = rows as string[][];
  const s = Papa.unparse(data, { delimiter: to, newline: "\r\n" });
  const ext = to === "," ? "csv" : "tsv";
  return {
    outputs: [
      out(
        `${stem(input.name)}.${ext}`,
        to === "," ? "text/csv" : "text/tab-separated-values",
        s + "\r\n",
      ),
    ],
    notes: [`Converted ${data.length} rows.`],
    facts: { Rows: data.length },
  };
}

export function jsonToXml(input: EngineInput, root: string): EngineResult {
  const value = parseJson(text(input));
  const tag = /^[A-Za-z_][\w.-]*$/.test(root) ? root : "root";
  const builder = new XMLBuilder({
    format: true,
    indentBy: "  ",
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    arrayNodeName: "item",
    suppressEmptyNode: true,
  });
  const body = builder.build({
    [tag]: Array.isArray(value) ? { item: value } : value,
  });
  return {
    outputs: [
      out(
        `${stem(input.name)}.xml`,
        "application/xml",
        `<?xml version="1.0" encoding="UTF-8"?>\n${body}`,
      ),
    ],
    notes: [
      "Object keys become elements; keys starting with @_ become attributes; array items become <item> elements.",
    ],
  };
}

export function xmlToJson(input: EngineInput): EngineResult {
  const src = text(input);
  guardXml(src);
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    processEntities: true,
    htmlEntities: false,
    parseTagValue: true,
    trimValues: true,
  });
  const value = parser.parse(src);
  return {
    outputs: [
      out(
        `${stem(input.name)}.json`,
        "application/json",
        JSON.stringify(value, null, 2) + "\n",
      ),
    ],
    notes: [
      "Attributes are prefixed with @_. Repeated elements become arrays. Comments and processing instructions are dropped.",
    ],
  };
}

export function yamlToJson(input: EngineInput): EngineResult {
  let value: unknown;
  try {
    value = parseYaml(text(input), { maxAliasCount: 100 });
  } catch (err) {
    throw fail(
      `Invalid YAML: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`,
    );
  }
  return {
    outputs: [
      out(
        `${stem(input.name)}.json`,
        "application/json",
        JSON.stringify(value, null, 2) + "\n",
      ),
    ],
    notes: [
      "Comments and anchors are not representable in JSON and are dropped; aliases are expanded.",
    ],
  };
}

export function jsonToYaml(input: EngineInput): EngineResult {
  const value = parseJson(text(input));
  return {
    outputs: [
      out(`${stem(input.name)}.yaml`, "application/yaml", stringifyYaml(value)),
    ],
    notes: ["Converted. Key order is preserved."],
  };
}

export function formatJson(
  input: EngineInput,
  indent: "2" | "4" | "tab" | "minify",
  sortKeys: boolean,
): EngineResult {
  let value = parseJson(text(input));
  if (sortKeys) value = sortDeep(value);
  const s =
    indent === "minify"
      ? JSON.stringify(value)
      : JSON.stringify(value, null, indent === "tab" ? "\t" : Number(indent));
  return {
    outputs: [
      out(
        `${stem(input.name)}${indent === "minify" ? ".min" : ""}.json`,
        "application/json",
        s + (indent === "minify" ? "" : "\n"),
      ),
    ],
    notes: [
      "The JSON is valid.",
      indent === "minify"
        ? "Whitespace removed."
        : `Re-indented with ${indent === "tab" ? "tabs" : `${indent} spaces`}.`,
    ],
  };
}

function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.keys(v as Row)
        .sort()
        .map((k) => [k, sortDeep((v as Row)[k])]),
    );
  return v;
}

export function cleanCsv(
  input: EngineInput,
  opts: { trim: boolean; dropEmpty: boolean; dedupe: boolean; columns: string },
): EngineResult {
  const { rows, fields } = parseDelimited(text(input), "", true);
  let data = rows as Row[];
  const before = data.length;
  const wanted = opts.columns
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
  const missing = wanted.filter((c) => !fields.includes(c));
  if (missing.length)
    throw new JobFailure(
      jobError(
        "INVALID_PARAMS",
        `No column named ${missing.map((m) => `"${m}"`).join(", ")}. Columns are: ${fields.join(", ")}.`,
        { field: "columns" },
      ),
    );
  const cols = wanted.length ? wanted : fields;
  if (opts.trim)
    data = data.map((r) =>
      Object.fromEntries(
        Object.entries(r).map(([k, v]) => [
          k.trim(),
          typeof v === "string" ? v.trim() : v,
        ]),
      ),
    );
  if (opts.dropEmpty)
    data = data.filter((r) =>
      cols.some((c) => String(r[c] ?? "").trim() !== ""),
    );
  let dupes = 0;
  if (opts.dedupe) {
    const seen = new Set<string>();
    data = data.filter((r) => {
      const key = JSON.stringify(cols.map((c) => r[c] ?? ""));
      if (seen.has(key)) return (dupes++, false);
      seen.add(key);
      return true;
    });
  }
  const notes = [`${before} rows in, ${data.length} rows out.`];
  if (opts.dedupe)
    notes.push(`${dupes} duplicate row${dupes === 1 ? "" : "s"} removed.`);
  if (wanted.length) notes.push(`Kept columns: ${cols.join(", ")}.`);
  return {
    outputs: [
      out(
        `${stem(input.name)}-clean.csv`,
        "text/csv",
        rowsToDelimited(data, ",", cols) + "\r\n",
      ),
    ],
    notes,
    facts: { "Rows in": before, "Rows out": data.length, Columns: cols.length },
  };
}
