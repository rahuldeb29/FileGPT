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

const CHUNK_SIZE = 256 * 1024;

// Keep detection identical for whole-table and streaming consumers. A partial
// row can defeat delimiter detection, and Papa's own sample can split CRLF.
function dialect(src: string, delimiter: string) {
  if (src.length > CHUNK_SIZE) {
    const end = src.lastIndexOf("\n", CHUNK_SIZE - 1) + 1;
    if (end) {
      const sample = Papa.parse(src.slice(0, end), {
        delimiter,
        preview: 10,
        skipEmptyLines: "greedy",
      });
      if (!sample.errors.length)
        return {
          delimiter: sample.meta.delimiter,
          newline: sample.meta.linebreak as "\r" | "\n" | "\r\n",
        };
    }
  }
  return { delimiter };
}

export function parseDelimited(
  src: string,
  delimiter: "" | "," | "\t" | ";",
  header: boolean,
): { rows: Row[] | string[][]; fields: string[]; errors: string[] } {
  const res = Papa.parse<Row | string[]>(src, {
    header,
    ...dialect(src, delimiter),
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
      "This XML declares entities. FileGPT refuses entity declarations to prevent expansion attacks.",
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
  header = true,
): string {
  return Papa.unparse(
    {
      fields: columns,
      data: rows.map((r) =>
        columns.map((c) => (r[c] === undefined || r[c] === null ? "" : r[c])),
      ),
    },
    { header, delimiter, newline: "\r\n" },
  );
}

// Keep UTF-16 projections bounded. The final download owns one exact buffer.
const BATCH_ROWS = 4096;
function joinBlocks(blocks: Uint8Array[]) {
  if (blocks.length === 1) return blocks[0]!;
  const output = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0));
  let offset = 0;
  for (const block of blocks) {
    output.set(block, offset);
    offset += block.length;
  }
  return output;
}

function encodeRows<T>(
  rows: readonly T[],
  serialize: (batch: readonly T[], first: boolean) => string,
): Uint8Array {
  if (rows.length <= BATCH_ROWS) return enc(serialize(rows, true));
  const blocks: Uint8Array[] = [];
  for (let i = 0; i < rows.length; i += BATCH_ROWS) {
    blocks.push(enc(serialize(rows.slice(i, i + BATCH_ROWS), i === 0)));
  }
  return joinBlocks(blocks);
}

// Papa carries incomplete records, escaped quotes and newlines between
// synchronous chunks. Its string overload only declares the shared options.
function parseChunks<T>(
  src: string,
  header: boolean,
  delimiter: string,
  chunk: (result: Papa.ParseResult<T>) => void,
) {
  const config = {
    header,
    ...dialect(src, delimiter),
    skipEmptyLines: "greedy" as const,
    dynamicTyping: false,
    chunkSize: CHUNK_SIZE,
    chunk,
  };
  Papa.parse<T>(src, config);
}

/* ---------------------------------------------------------------- operations */

export function csvToJson(
  input: EngineInput,
  opts: { header: boolean; types: boolean; delimiter: "" | "," | "\t" | ";" },
): EngineResult {
  const blocks: Uint8Array[] = [];
  const errors: string[] = [];
  let count = 0;
  function append(batch: (Row | string[])[], last: boolean) {
    // Only mutate parse results owned by this conversion. Keep Papa's
    // __parsed_extra arrays intact, even for numeric-looking cells.
    if (opts.types) {
      for (const row of batch) {
        if (Array.isArray(row)) {
          const cells: unknown[] = row;
          for (let i = 0; i < row.length; i++) cells[i] = typed(row[i]!);
        } else {
          for (const key of Object.keys(row)) {
            const value = row[key];
            if (typeof value === "string") row[key] = typed(value);
          }
        }
      }
    }
    const json = JSON.stringify(batch, null, 2);
    blocks.push(
      enc((count ? ",\n" : "[\n") + json.slice(2, -2) + (last ? "\n]\n" : "")),
    );
    count += batch.length;
  }
  const src = text(input);
  let closed = false;
  parseChunks<Row | string[]>(
    src,
    opts.header,
    opts.delimiter,
    ({ data, errors: warnings, meta }) => {
      for (const warning of warnings) {
        if (errors.length === 5) break;
        errors.push(`Row ${(warning.row ?? 0) + 1}: ${warning.message}`);
      }
      for (let i = 0; i < data.length; i += BATCH_ROWS) {
        const end = i + BATCH_ROWS;
        closed = end >= data.length && meta.cursor === src.length;
        append(data.length <= BATCH_ROWS ? data : data.slice(i, end), closed);
      }
    },
  );
  if (!count) throw fail("No rows found. Is the file empty?");
  if (!closed) blocks.push(enc("\n]\n"));
  const bytes = joinBlocks(blocks);
  return {
    outputs: [
      { name: `${stem(input.name)}.json`, mime: "application/json", bytes },
    ],
    notes: [
      `Converted ${count} rows.`,
      ...(errors.length ? [`Parser warnings: ${errors.join("; ")}`] : []),
    ],
    facts: { Rows: count },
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
      {
        name: `${stem(input.name)}.${ext}`,
        mime: delimiter === "\t" ? "text/tab-separated-values" : "text/csv",
        bytes: encodeRows(
          rows,
          (batch, first) =>
            rowsToDelimited(batch, delimiter, cols, first) + "\r\n",
        ),
      },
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
  const blocks: Uint8Array[] = [];
  let count = 0;
  parseChunks<string[]>(text(input), false, from, ({ data }) => {
    if (!data.length) return;
    blocks.push(
      enc(Papa.unparse(data, { delimiter: to, newline: "\r\n" }) + "\r\n"),
    );
    count += data.length;
  });
  if (!count) throw fail("No rows found. Is the file empty?");
  const ext = to === "," ? "csv" : "tsv";
  return {
    outputs: [
      {
        name: `${stem(input.name)}.${ext}`,
        mime: to === "," ? "text/csv" : "text/tab-separated-values",
        bytes: joinBlocks(blocks),
      },
    ],
    notes: [`Converted ${count} rows.`],
    facts: { Rows: count },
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
  const blocks: Uint8Array[] = [];
  const seen = new Set<string>();
  let before = 0,
    after = 0,
    dupes = 0;
  const wanted = opts.columns
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
  let cols: string[] = [];
  parseChunks<Row>(text(input), true, "", ({ data, meta }) => {
    if (!data.length) return;
    if (!before) {
      const fields = meta.fields ?? [];
      const missing = wanted.filter((c) => !fields.includes(c));
      if (missing.length)
        throw new JobFailure(
          jobError(
            "INVALID_PARAMS",
            `No column named ${missing.map((m) => `"${m}"`).join(", ")}. Columns are: ${fields.join(", ")}.`,
            { field: "columns" },
          ),
        );
      cols = wanted.length ? wanted : fields;
      blocks.push(enc(Papa.unparse([cols]) + "\r\n"));
    }
    before += data.length;
    const batch: unknown[][] = [];
    for (const row of data) {
      const values = cols.map((c) => {
        const v = row[c] ?? "";
        return opts.trim && typeof v === "string" ? v.trim() : v;
      });
      if (opts.dropEmpty && values.every((v) => !String(v).trim())) continue;
      if (opts.dedupe) {
        const key = JSON.stringify(values);
        if (seen.has(key)) {
          dupes++;
          continue;
        }
        seen.add(key);
      }
      batch.push(values);
    }
    if (batch.length) blocks.push(enc(Papa.unparse(batch) + "\r\n"));
    after += batch.length;
  });
  if (!before) throw fail("No rows found. Is the file empty?");
  const notes = [`${before} rows in, ${after} rows out.`];
  if (opts.dedupe)
    notes.push(`${dupes} duplicate row${dupes === 1 ? "" : "s"} removed.`);
  if (wanted.length) notes.push(`Kept columns: ${cols.join(", ")}.`);
  return {
    outputs: [
      {
        name: `${stem(input.name)}-clean.csv`,
        mime: "text/csv",
        bytes: joinBlocks(blocks),
      },
    ],
    notes,
    facts: { "Rows in": before, "Rows out": after, Columns: cols.length },
  };
}
