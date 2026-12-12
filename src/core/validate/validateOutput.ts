import type { ImageFormat } from "../contracts/file";
import type { ValidationCheck, ValidationReport } from "../contracts/job";
import { readDimensions } from "../detect/dimensions";
import { FORMATS, sniffKind } from "../detect/signatures";
import { formatBytes } from "../limits";

export interface OutputExpectation {
  readonly format: ImageFormat;
  readonly width?: number;
  readonly height?: number;
  readonly maxBytes?: number;
}

/**
 * Structural validation of an encoded output. Runs before any download is offered.
 * The worker adds a "decodes" check on top by actually decoding the bytes.
 */
export function validateOutput(
  bytes: Uint8Array,
  expect: OutputExpectation,
): ValidationReport {
  const checks: ValidationCheck[] = [];
  const label = FORMATS[expect.format].label;

  checks.push({
    name: "Not empty",
    passed: bytes.length > 0,
    detail:
      bytes.length > 0 ? formatBytes(bytes.length) : "The output has no bytes.",
  });

  const kind = sniffKind(bytes);
  checks.push({
    name: "Format signature",
    passed: kind === expect.format,
    detail:
      kind === expect.format
        ? `Valid ${label} signature`
        : `Expected ${label}, found ${FORMATS[kind].label}`,
  });

  const dims =
    kind === expect.format ? readDimensions(expect.format, bytes) : null;
  if (expect.width !== undefined && expect.height !== undefined) {
    const ok =
      dims !== null &&
      dims.width === expect.width &&
      dims.height === expect.height;
    checks.push({
      name: "Dimensions",
      passed: ok,
      detail: dims
        ? `${dims.width}×${dims.height}${ok ? "" : ` (expected ${expect.width}×${expect.height})`}`
        : "Could not read dimensions from the header.",
    });
  } else {
    checks.push({
      name: "Header readable",
      passed: dims !== null,
      detail: dims
        ? `${dims.width}×${dims.height}`
        : "Could not read dimensions from the header.",
    });
  }

  if (expect.maxBytes !== undefined) {
    const ok = bytes.length <= expect.maxBytes;
    checks.push({
      name: "Within target size",
      passed: ok,
      detail: `${formatBytes(bytes.length)} ${ok ? "≤" : ">"} ${formatBytes(expect.maxBytes)}`,
    });
  }

  return { ok: checks.every((c) => c.passed), checks };
}

export function withCheck(
  report: ValidationReport,
  check: ValidationCheck,
): ValidationReport {
  const checks = [...report.checks, check];
  return { ok: checks.every((c) => c.passed), checks };
}
