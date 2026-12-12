import type { ValidationReport } from "@/core/contracts/job";

/** One input file handed to an engine. Engines never mutate input bytes. */
export interface EngineInput {
  readonly name: string;
  readonly bytes: Uint8Array;
}

export interface EngineOutput {
  readonly name: string;
  readonly mime: string;
  readonly bytes: Uint8Array;
}

export interface EngineResult {
  readonly outputs: EngineOutput[];
  /** Plain-language facts about what happened (what was kept, removed, approximated). */
  readonly notes: string[];
  /** Small key/value facts shown in the result panel (pages, sheets, quality…). */
  readonly facts?: Record<string, string | number>;
}

export interface ValidatedResult extends EngineResult {
  readonly validation: ValidationReport;
  readonly durationMs: number;
  readonly inputBytes: number;
  readonly outputBytes: number;
}

export type Progress = (fraction: number, message: string) => void;

export function stem(name: string): string {
  const base = name.split(/[\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  return (dot > 0 ? base.slice(0, dot) : base) || "file";
}

/** Make names unique within one result: "a.pdf", "a (2).pdf"… */
export function uniqueNames<T extends { name: string }>(items: T[]): T[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const key = item.name.toLowerCase();
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n === 1) return item;
    const dot = item.name.lastIndexOf(".");
    const name =
      dot > 0
        ? `${item.name.slice(0, dot)} (${n})${item.name.slice(dot)}`
        : `${item.name} (${n})`;
    return { ...item, name };
  });
}
