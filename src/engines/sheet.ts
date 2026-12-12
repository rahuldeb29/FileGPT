/**
 * Spreadsheet engine (ExcelJS). Workbook merging copies cell values, formulas, styles,
 * merged ranges, column widths, row heights and frozen panes. Charts, images, pivot tables
 * and macros are not copied; every result says so.
 */
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { JobFailure, jobError } from "@/core/contracts/job";
import { columnsOf, parseJson, toRows, typed, type Row } from "./data";
import {
  stem,
  type EngineInput,
  type EngineOutput,
  type EngineResult,
  type Progress,
} from "./types";

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const noop: Progress = () => {};

export async function loadWorkbook(
  input: EngineInput,
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(input.bytes.slice().buffer as ArrayBuffer);
  } catch {
    throw new JobFailure(
      jobError(
        "CORRUPT_FILE",
        `"${input.name}" couldn't be read as an XLSX workbook. Password-protected and legacy .xls files aren't supported.`,
      ),
    );
  }
  return wb;
}

async function saveWorkbook(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

/** Plain value of a cell: formula results, rich text and hyperlinks resolved to what the user sees. */
export function plainValue(
  v: ExcelJS.CellValue,
): string | number | boolean | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v !== "object") return v as string | number | boolean;
  if ("result" in v)
    return plainValue((v as { result?: ExcelJS.CellValue }).result ?? null);
  if ("richText" in v)
    return (v as ExcelJS.CellRichTextValue).richText
      .map((t) => t.text)
      .join("");
  if ("text" in v) return String((v as { text: unknown }).text);
  if ("error" in v) return String((v as ExcelJS.CellErrorValue).error);
  return null;
}

function sheetMatrix(
  ws: ExcelJS.Worksheet,
): (string | number | boolean | null)[][] {
  const rows: (string | number | boolean | null)[][] = [];
  const width = ws.actualColumnCount ? ws.columnCount : 0;
  ws.eachRow({ includeEmpty: true }, (row, r) => {
    const vals: (string | number | boolean | null)[] = [];
    for (let c = 1; c <= width; c++)
      vals.push(plainValue(row.getCell(c).value));
    rows[r - 1] = vals;
  });
  for (let i = 0; i < rows.length; i++) rows[i] ??= [];
  return rows;
}

function hasFormulas(wb: ExcelJS.Workbook): boolean {
  let found = false;
  wb.eachSheet((ws) =>
    ws.eachRow((row) =>
      row.eachCell((c) => {
        if (c.type === ExcelJS.ValueType.Formula) found = true;
      }),
    ),
  );
  return found;
}

/** Copy one worksheet into another workbook, keeping values, formulas and formatting. */
function copySheet(
  src: ExcelJS.Worksheet,
  dst: ExcelJS.Workbook,
  name: string,
): void {
  const t = dst.addWorksheet(name, {
    properties: { ...src.properties },
    views: src.views?.map((v) => ({ ...v })),
  });
  src.columns?.forEach((col, i) => {
    const tc = t.getColumn(i + 1);
    if (col.width) tc.width = col.width;
    if (col.hidden) tc.hidden = true;
  });
  src.eachRow({ includeEmpty: true }, (row, r) => {
    const tr = t.getRow(r);
    if (row.height) tr.height = row.height;
    row.eachCell({ includeEmpty: true }, (cell, c) => {
      const tc = tr.getCell(c);
      tc.value = cell.value;
      tc.style = JSON.parse(JSON.stringify(cell.style ?? {}));
    });
  });
  const merges = (src.model as { merges?: string[] }).merges ?? [];
  for (const range of merges) t.mergeCells(range);
}

function uniqueSheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[\\/?*[\]:]/g, "_").slice(0, 31) || "Sheet";
  let candidate = base;
  for (let n = 2; used.has(candidate.toLowerCase()); n++)
    candidate = `${base.slice(0, 31 - String(n).length - 1)} ${n}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

export async function mergeWorkbooks(
  inputs: readonly EngineInput[],
  progress: Progress = noop,
): Promise<EngineResult> {
  if (inputs.length < 2)
    throw new JobFailure(
      jobError("INVALID_PARAMS", "Add at least two workbooks to merge."),
    );
  const out = new ExcelJS.Workbook();
  const used = new Set<string>();
  const renamed: string[] = [];
  let sheets = 0;
  for (let i = 0; i < inputs.length; i++) {
    const wb = await loadWorkbook(inputs[i]!);
    wb.eachSheet((ws) => {
      const name = uniqueSheetName(ws.name, used);
      if (name !== ws.name)
        renamed.push(`"${ws.name}" from ${inputs[i]!.name} → "${name}"`);
      copySheet(ws, out, name);
      sheets++;
    });
    progress((i + 1) / inputs.length, `Workbook ${i + 1} of ${inputs.length}`);
  }
  const notes = [
    `Merged ${inputs.length} workbooks into ${sheets} worksheets, in the order shown.`,
    "Values, formulas, cell formatting, merged cells, column widths and frozen panes are kept. Charts, images, pivot tables, defined names and macros are not copied.",
  ];
  if (renamed.length)
    notes.push(
      `Renamed to avoid duplicate sheet names: ${renamed.join("; ")}. Formulas that refer to a renamed sheet by name may need updating.`,
    );
  return {
    outputs: [
      {
        name: `${stem(inputs[0]!.name)}-merged.xlsx`,
        mime: XLSX_MIME,
        bytes: await saveWorkbook(out),
      },
    ],
    notes,
    facts: { Worksheets: sheets, Files: inputs.length },
  };
}

/** Append rows from every sheet of every workbook into one sheet, matching columns by header. */
export async function consolidate(
  inputs: readonly EngineInput[],
  opts: { sourceColumn: boolean; dedupe: boolean },
): Promise<EngineResult> {
  const rows: Row[] = [];
  let anyFormulas = false;
  for (const input of inputs) {
    const wb = await loadWorkbook(input);
    anyFormulas ||= hasFormulas(wb);
    wb.eachSheet((ws) => {
      const m = sheetMatrix(ws).filter((r) =>
        r.some((v) => v !== null && v !== ""),
      );
      if (m.length === 0) return;
      const header = m[0]!.map((h, i) =>
        h === null || h === "" ? `Column ${i + 1}` : String(h),
      );
      for (const r of m.slice(1)) {
        const row: Row = opts.sourceColumn
          ? { Source: `${input.name} › ${ws.name}` }
          : {};
        header.forEach((h, i) => (row[h] = r[i] ?? null));
        rows.push(row);
      }
    });
  }
  let data = rows;
  let dupes = 0;
  if (opts.dedupe) {
    const seen = new Set<string>();
    data = rows.filter((r) => {
      const key = JSON.stringify(
        Object.entries(r).filter(([k]) => k !== "Source"),
      );
      if (seen.has(key)) return (dupes++, false);
      return (seen.add(key), true);
    });
  }
  const cols = columnsOf(data);
  const out = new ExcelJS.Workbook();
  const ws = out.addWorksheet("Consolidated");
  ws.addRow(cols).font = { bold: true };
  for (const r of data) ws.addRow(cols.map((c) => r[c] ?? null));
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const notes = [
    `${data.length} rows from ${inputs.length} workbook${inputs.length === 1 ? "" : "s"}, matched by header into ${cols.length} columns. Columns missing from a sheet are left blank.`,
  ];
  if (opts.dedupe)
    notes.push(`${dupes} duplicate row${dupes === 1 ? "" : "s"} removed.`);
  if (anyFormulas)
    notes.push("Formulas were replaced by their last calculated values.");
  return {
    outputs: [
      {
        name: "consolidated.xlsx",
        mime: XLSX_MIME,
        bytes: await saveWorkbook(out),
      },
    ],
    notes,
    facts: { Rows: data.length, Columns: cols.length },
  };
}

export async function xlsxToDelimited(
  input: EngineInput,
  opts: { sheet: string; to: "csv" | "json" },
): Promise<EngineResult> {
  const wb = await loadWorkbook(input);
  const wanted = opts.sheet.trim();
  const sheets = wb.worksheets.filter(
    (ws) => !wanted || ws.name.toLowerCase() === wanted.toLowerCase(),
  );
  if (sheets.length === 0)
    throw new JobFailure(
      jobError(
        "INVALID_PARAMS",
        `No sheet named "${wanted}". Sheets: ${wb.worksheets.map((w) => w.name).join(", ")}.`,
        { field: "sheet" },
      ),
    );
  const outputs: EngineOutput[] = [];
  const base = stem(input.name);
  if (opts.to === "csv") {
    for (const ws of sheets) {
      const csv = Papa.unparse(
        sheetMatrix(ws).map((r) => r.map((v) => v ?? "")),
        { newline: "\r\n" },
      );
      outputs.push({
        name: sheets.length === 1 ? `${base}.csv` : `${base}-${ws.name}.csv`,
        mime: "text/csv",
        bytes: new TextEncoder().encode(csv + "\r\n"),
      });
    }
  } else {
    const obj: Record<string, Row[]> = {};
    for (const ws of sheets) {
      const m = sheetMatrix(ws).filter((r) =>
        r.some((v) => v !== null && v !== ""),
      );
      const header = (m[0] ?? []).map((h, i) =>
        h === null || h === "" ? `Column ${i + 1}` : String(h),
      );
      obj[ws.name] = m
        .slice(1)
        .map((r) =>
          Object.fromEntries(header.map((h, i) => [h, r[i] ?? null])),
        );
    }
    const value = sheets.length === 1 ? obj[sheets[0]!.name] : obj;
    outputs.push({
      name: `${base}.json`,
      mime: "application/json",
      bytes: new TextEncoder().encode(JSON.stringify(value, null, 2) + "\n"),
    });
  }
  const notes = [
    `Exported ${sheets.length} sheet${sheets.length === 1 ? "" : "s"}: ${sheets.map((s) => s.name).join(", ")}.`,
  ];
  if (hasFormulas(wb))
    notes.push(
      "Formulas are exported as their last calculated values; formatting, charts and other workbook features are not part of CSV/JSON.",
    );
  return { outputs, notes, facts: { Sheets: sheets.length } };
}

export async function tableToXlsx(
  input: EngineInput,
  from: "csv" | "tsv" | "json",
): Promise<EngineResult> {
  const src = new TextDecoder().decode(input.bytes).replace(/^﻿/, "");
  let header: string[];
  let body: unknown[][];
  if (from === "json") {
    const rows = toRows(parseJson(src));
    header = columnsOf(rows);
    body = rows.map((r) => header.map((h) => r[h] ?? null));
  } else {
    const res = Papa.parse<string[]>(src, {
      delimiter: from === "tsv" ? "\t" : "",
      skipEmptyLines: "greedy",
    });
    if (res.data.length === 0)
      throw new JobFailure(jobError("PARSE_FAILED", "No rows found."));
    header = res.data[0]!;
    body = res.data.slice(1).map((r) => r.map(typed));
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow(header).font = { bold: true };
  for (const r of body) ws.addRow(r as ExcelJS.CellValue[]);
  ws.views = [{ state: "frozen", ySplit: 1 }];
  header.forEach((h, i) => {
    const longest = Math.max(
      String(h).length,
      ...body.slice(0, 200).map((r) => String(r[i] ?? "").length),
    );
    ws.getColumn(i + 1).width = Math.min(60, Math.max(8, longest + 2));
  });
  return {
    outputs: [
      {
        name: `${stem(input.name)}.xlsx`,
        mime: XLSX_MIME,
        bytes: await saveWorkbook(wb),
      },
    ],
    notes: [
      `${body.length} rows, ${header.length} columns. Numbers and true/false are stored as typed cells; the header row is bold and frozen.`,
    ],
    facts: { Rows: body.length, Columns: header.length },
  };
}

/** Pick, reorder and rename worksheets. `order` is a comma list of sheet names (empty = all); `rename` is "Old=New" lines. */
export async function organizeSheets(
  input: EngineInput,
  opts: { order: string; rename: string },
): Promise<EngineResult> {
  const wb = await loadWorkbook(input);
  const byName = new Map(wb.worksheets.map((w) => [w.name.toLowerCase(), w]));
  const names = opts.order
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const missing = names.filter((n) => !byName.has(n.toLowerCase()));
  if (missing.length)
    throw new JobFailure(
      jobError(
        "INVALID_PARAMS",
        `No sheet named ${missing.map((m) => `"${m}"`).join(", ")}. Sheets: ${wb.worksheets.map((w) => w.name).join(", ")}.`,
        { field: "order" },
      ),
    );
  const chosen = names.length
    ? names.map((n) => byName.get(n.toLowerCase())!)
    : wb.worksheets;
  const renames = new Map<string, string>();
  for (const line of opts.rename.split(/\r?\n|;/)) {
    const [a, b] = line.split("=").map((s) => s?.trim());
    if (a && b) renames.set(a.toLowerCase(), b);
  }
  const out = new ExcelJS.Workbook();
  const used = new Set<string>();
  for (const ws of chosen)
    copySheet(
      ws,
      out,
      uniqueSheetName(renames.get(ws.name.toLowerCase()) ?? ws.name, used),
    );
  return {
    outputs: [
      {
        name: `${stem(input.name)}-sheets.xlsx`,
        mime: XLSX_MIME,
        bytes: await saveWorkbook(out),
      },
    ],
    notes: [
      `Kept ${chosen.length} of ${wb.worksheets.length} sheets in this order: ${out.worksheets.map((w) => w.name).join(", ")}.`,
      "Charts, images, pivot tables, defined names and macros are not copied.",
    ],
    facts: { Worksheets: chosen.length },
  };
}

export async function workbookInfo(
  input: EngineInput,
): Promise<{ sheets: { name: string; rows: number; columns: number }[] }> {
  const wb = await loadWorkbook(input);
  return {
    sheets: wb.worksheets.map((w) => ({
      name: w.name,
      rows: w.actualRowCount,
      columns: w.actualColumnCount,
    })),
  };
}
