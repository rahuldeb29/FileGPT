import { JobFailure, jobError } from "../contracts/job";

/**
 * Page-range parsing shared by every page-based tool. Ranges are 1-based and inclusive:
 *   "1-3, 5, 8-"  →  pages 1,2,3,5 and 8 to the end.   "all" or "" → every page.
 */
export function parseRanges(spec: string, total: number): number[][] {
  const text = spec.trim().toLowerCase();
  if (total < 1)
    throw new JobFailure(
      jobError("CORRUPT_FILE", "This document has no pages."),
    );
  if (text === "" || text === "all")
    return [Array.from({ length: total }, (_, i) => i)];
  const groups: number[][] = [];
  for (const raw of text.split(/[,;]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const m = /^(\d+)?\s*(?:(-)\s*(\d+)?)?$/.exec(part);
    if (!m || (!m[1] && !m[3]))
      throw invalid(
        `"${part}" isn't a page or range. Use numbers like 1-3, 5, 8-.`,
      );
    const from = m[1] ? Number(m[1]) : 1;
    const to = m[2] ? (m[3] ? Number(m[3]) : total) : from;
    if (from < 1 || to < 1) throw invalid("Page numbers start at 1.");
    if (from > total || to > total)
      throw invalid(
        `This document has ${total} page${total === 1 ? "" : "s"}; "${part}" is out of range.`,
      );
    if (to < from)
      throw invalid(`"${part}" runs backwards. Write the lower page first.`);
    groups.push(Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i));
  }
  if (groups.length === 0) throw invalid("Enter at least one page or range.");
  return groups;
}

/** Flattened, order-preserving, de-duplicated page list. */
export function parsePages(spec: string, total: number): number[] {
  return [...new Set(parseRanges(spec, total).flat())];
}

function invalid(message: string): JobFailure {
  return new JobFailure(
    jobError("INVALID_PARAMS", message, { field: "pages" }),
  );
}
