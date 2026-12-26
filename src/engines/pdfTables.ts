/**
 * Tables on PDF pages as Excel sheets. Finding them is the Word converter's work: ruled tables by
 * their lines, plain ones by columns that line up. Nothing is guessed on pages without text.
 */
import ExcelJS from "exceljs";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { JobFailure, jobError } from "@/core/contracts/job";
import { analyzePage } from "./pdfAnalysis";
import {
  stem,
  type EngineInput,
  type EngineOutput,
  type Progress,
} from "./types";
import type { Target } from "./word/fonts";
import { layoutPage, type Node, type TableNode } from "./word/layout";
import { readContent, type Word } from "./word/page";

/** Only the positions of the words matter here, so every font is measured alike. */
const PLAIN: Target = {
  family: "Times New Roman",
  bold: false,
  italic: false,
  exact: true,
  kern: false,
  space: 0.25,
};

interface Cell {
  readonly row: number;
  readonly col: number;
  readonly rows: number;
  readonly cols: number;
  readonly text: string;
  readonly bold: boolean;
}
export interface FoundTable {
  readonly page: number;
  rows: number;
  readonly columns: number;
  /** Column edges in points, to recognise the same table on the next page. */
  readonly edges: readonly number[];
  readonly cells: Cell[];
  /** The last page it continues on. */
  until: number;
}

function textOf(words: readonly Word[]) {
  const lines: Word[][] = [];
  for (const w of [...words].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.at(-1);
    if (line && Math.abs(line[0]!.y - w.y) < w.size * 0.5) line.push(w);
    else lines.push([w]);
  }
  return lines
    .map((line) =>
      line
        .sort((a, b) => a.x - b.x)
        .map((w) => w.text)
        .join(" "),
    )
    .join("\n")
    .trim();
}

function* tablesIn(nodes: readonly Node[]): Generator<TableNode> {
  for (const n of nodes)
    if (n.kind === "table") yield n;
    else if (n.kind === "columns")
      for (const c of n.cols) yield* tablesIn(c.nodes);
}

/** A number as people print it, with its Excel format, or null for text such as codes and dates. */
export function printedNumber(
  text: string,
): { value: number; format?: string } | null {
  const m =
    /^(\()?([-−])?([$€£₹])?\s?(\d{1,3}(?:,\d{2,3})*|\d+)(\.\d+)?(%)?(\))?$/.exec(
      text,
    );
  if (!m || !!m[1] !== !!m[7]) return null;
  const digits = m[4]!.replace(/,/g, "");
  // 007 and long numbers are codes. Excel would change them.
  if ((digits.length > 1 && digits[0] === "0") || digits.length > 15)
    return null;
  const places = (m[5]?.length ?? 1) - 1;
  const value = Number(digits + (m[5] ?? "")) * (m[1] || m[2] ? -1 : 1);
  const decimals = places ? "." + "0".repeat(places) : "";
  if (m[6]) return { value: value / 100, format: "0" + decimals + "%" };
  const grouped = m[4]!.includes(",");
  if (!m[3] && !grouped && !places) return { value };
  return {
    value,
    format: (m[3] ? `"${m[3]}"` : "") + (grouped ? "#,##0" : "0") + decimals,
  };
}

const rowText = (t: FoundTable, row: number) =>
  JSON.stringify(
    t.cells.filter((c) => c.row === row).map((c) => [c.col, c.text]),
  );

export async function pdfTables(
  input: EngineInput,
  reader: PDFDocumentProxy,
  pages: readonly number[],
  progress: Progress,
  signal: AbortSignal,
  notes: string[] = [],
): Promise<{ file: EngineOutput; tables: FoundTable[] }> {
  const tables: FoundTable[] = [];
  const unread: number[] = [];
  for (const [n, i] of pages.entries()) {
    signal.throwIfAborted();
    progress((0.9 * n) / pages.length, `Looking for tables on page ${i + 1}`);
    const a = await analyzePage(input.bytes, reader, i);
    if (a.kind === "scan" || a.kind === "unsupported") {
      unread.push(i + 1);
      continue;
    }
    const content = await readContent(reader, i, a.faces);
    if (content.unsupported || !content.words.length) {
      if (content.unsupported || content.images.length) unread.push(i + 1);
      continue;
    }
    const layout = layoutPage(content, () => PLAIN, false);
    let first = true;
    for (const node of [...tablesIn(layout.nodes)].sort(
      (x, y) => x.top - y.top,
    )) {
      const { xs, ys } = node.grid;
      const found: FoundTable = {
        page: i + 1,
        until: i + 1,
        rows: ys.length - 1,
        columns: xs.length - 1,
        edges: xs,
        cells: node.grid.cells.flatMap((c) => {
          const text = textOf(c.words);
          return text || c.rows > 1 || c.cols > 1
            ? [
                {
                  row: c.row,
                  col: c.col,
                  rows: c.rows,
                  cols: c.cols,
                  text,
                  bold:
                    c.words.length > 0 &&
                    c.words.every((w) => /bold|black|heavy/i.test(w.font)),
                },
              ]
            : [];
        }),
      };
      const filled = found.cells.filter((c) => c.text).length;
      // A box around a paragraph or a form field has a grid too.
      if (found.columns < 2 || found.rows < 2 || filled < 4) continue;
      const last = tables.at(-1);
      const continues =
        first &&
        last?.until === i &&
        last.columns === found.columns &&
        last.edges.every((x, k) => Math.abs(x - found.edges[k]!) < 4);
      first = false;
      if (!continues) {
        tables.push(found);
        continue;
      }
      // Its heading is often printed again on every page.
      const skip = rowText(found, 0) === rowText(last, 0) ? 1 : 0;
      for (const c of found.cells)
        if (c.row >= skip)
          last.cells.push({ ...c, row: c.row - skip + last.rows });
      last.rows += found.rows - skip;
      last.until = i + 1;
    }
  }
  const list = (pages: readonly number[]) =>
    `${pages.length === 1 ? "Page" : "Pages"} ${pages.slice(0, 12).join(", ")}${pages.length > 12 ? " and more" : ""}`;
  if (!tables.length)
    throw new JobFailure(
      jobError(
        "OPERATION_NOT_APPLICABLE",
        unread.length
          ? `No tables were found. ${list(unread)} ${unread.length === 1 ? "is a scan" : "are scans"} without text. Use OCR PDF first, then try again.`
          : "No tables were found in these pages.",
      ),
    );
  progress(0.93, "Writing the workbook");
  const wb = new ExcelJS.Workbook();
  const perPage = new Map<number, number>();
  for (const t of tables) {
    const nth = (perPage.get(t.page) ?? 0) + 1;
    perPage.set(t.page, nth);
    const ws = wb.addWorksheet(`Page ${t.page}${nth > 1 ? ` (${nth})` : ""}`);
    const widths = new Array<number>(t.columns).fill(8);
    for (const c of t.cells) {
      const cell = ws.getCell(c.row + 1, c.col + 1);
      const number = printedNumber(c.text);
      cell.value = number ? number.value : c.text;
      if (number?.format) cell.numFmt = number.format;
      cell.alignment = { vertical: "top", wrapText: c.text.includes("\n") };
      if (c.bold || c.row === 0) cell.font = { bold: true };
      if (c.cols === 1)
        widths[c.col] = Math.max(
          widths[c.col]!,
          ...c.text.split("\n").map((l) => l.length + 2),
        );
      if (c.rows > 1 || c.cols > 1)
        ws.mergeCells(c.row + 1, c.col + 1, c.row + c.rows, c.col + c.cols);
    }
    widths.forEach((w, k) => (ws.getColumn(k + 1).width = Math.min(60, w)));
  }
  notes.push(
    `${tables.length === 1 ? "One table" : `${tables.length} tables`}, each on its own sheet, named after the page. Compare the numbers with the PDF before you use them.`,
  );
  if (unread.length)
    notes.push(
      `${list(unread)} ${unread.length === 1 ? "has" : "have"} no readable text, so tables there were not read. Use OCR PDF first.`,
    );
  return {
    tables,
    file: {
      name: `${stem(input.name)}-tables.xlsx`,
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      bytes: new Uint8Array(await wb.xlsx.writeBuffer()),
    },
  };
}
