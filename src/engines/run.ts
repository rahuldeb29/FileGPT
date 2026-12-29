/**
 * Document-operation dispatcher. Parses params with the registry schema, runs the engine,
 * then validates every output independently (signature, structure, page/slide counts)
 * before anything is offered for download. Engines are imported lazily so each tool only
 * loads the libraries it needs.
 */
import {
  JobFailure,
  jobError,
  type ValidationCheck,
  type ValidationReport,
} from "@/core/contracts/job";
import { sniffUniversal, type UKind } from "@/core/docs/kinds";
import { docOp } from "@/core/docs/ops";
import { DOC_STRONGEST, PDF_STRONGEST } from "@/core/compress/levels";
import { formatBytes } from "@/core/limits";
import type {
  EngineInput,
  EngineResult,
  Progress,
  ValidatedResult,
} from "./types";

/** Capabilities that need a platform (canvas in the browser worker, sharp in tests). */
export interface Platform {
  openOfficeZip?: import("./officeCompress").OfficeImageCodec["openOfficeZip"];
  inflateGzip?(bytes: Uint8Array): Promise<Uint8Array | undefined>;
  inflateZip?(bytes: Uint8Array): Promise<Record<string, Uint8Array> | undefined>;
  /** The browser can present a validated file alongside an unmet Office target. */
  retainOfficeOutput?: boolean;
  /** Pictures the platform can encode at the same time. */
  parallel?: number;
  qpdf?: import("./security").Qpdf;
  toPng(bytes: Uint8Array, mime: string): Promise<Uint8Array>;
  recodeJpeg(
    bytes: Uint8Array,
    quality: number,
    maxDim: number | null,
    raw?: { width: number; height: number; channels: 1 | 3 },
    /** Twice as fast for a slightly larger file. For searches that encode many times. */
    sequential?: boolean,
  ): Promise<{ bytes: Uint8Array; width: number; height: number } | null>;
  /**
   * About how many bytes `recodeJpeg` would return, measured on a small part of the picture.
   * It only chooses which level to encode next. Null = can't be sampled.
   */
  sampleJpeg?(
    bytes: Uint8Array,
    quality: number,
    maxDim: number | null,
    raw: { width: number; height: number; channels: 1 | 3 } | undefined,
    /** How many of the picture's own pixels to look at. */
    pixels: number,
  ): Promise<number | null>;
  /** The picture's own pixels, for work that looks at them. Null = can't be decoded. */
  readPixels?(
    bytes: Uint8Array,
  ): Promise<import("./scanLayers").Samples | null>;
  transformImage(
    bytes: Uint8Array,
    kind: "jpeg" | "png" | "webp",
    rotate: number,
    flip: "none" | "horizontal" | "vertical",
    crop?: { left: number; top: number; width: number; height: number },
  ): Promise<Uint8Array>;
  /** Lossless PNG optimisation (downscaled first when maxDim is set). Null = leave as is. */
  optimisePng(
    bytes: Uint8Array,
    maxDim: number | null,
  ): Promise<{ bytes: Uint8Array; width: number; height: number } | null>;
}

/**
 * One real compression pass at a fixed level, for estimates: the size it reports is the size
 * the compressor produces at that level (never larger than the input, as in the real run).
 */
export async function measureCompressLevel(
  kind: "pdf" | "pptx" | "docx" | "xlsx",
  input: EngineInput,
  level: { quality: number | null; maxDim: number | null },
  platform: Platform,
): Promise<{ bytes: number; images: number; recoded: number }> {
  const r =
    kind === "pdf"
      ? await (
          await import("./pdf")
        ).compressOnce(input, level, platform.recodeJpeg, platform.qpdf, {
          parallel: platform.parallel,
          pixels: platform.readPixels,
        })
      : await (
          await import("./officeCompress")
        ).compressOfficeOnce(input, kind, level, platform);
  return {
    bytes: Math.min(r.bytes.length, input.bytes.length),
    images: r.images,
    recoded: r.recoded,
  };
}

/** Compression level for a document compression preset (see COMPRESS_PRESETS). */
export function compressLevel(
  p: Record<string, unknown>,
  presets: Record<
    "lossless" | "high" | "balanced" | "max",
    { quality: number | null; maxDim: number | null }
  >,
): { quality: number | null; maxDim: number | null } {
  const preset = String(p.preset ?? "balanced");
  if (preset === "quality") {
    const maxDim = Number(p.maxDim ?? 0);
    return {
      quality: Number(p.quality ?? 70),
      maxDim: maxDim > 0 ? maxDim : null,
    };
  }
  return presets[preset as keyof typeof presets] ?? presets.balanced;
}

export interface RunInput extends EngineInput {
  readonly kind: UKind;
}

function parseSlidePlan(
  spec: string,
  counts: number[],
): { file: number; slide: number }[] | null {
  const text = spec.trim();
  if (!text) return null;
  const plan: { file: number; slide: number }[] = [];
  for (const part of text.split(/[,;]\s*(?=\d+\s*:)/)) {
    const m = /^(\d+)\s*:\s*(.+)$/.exec(part.trim());
    if (!m)
      throw new JobFailure(
        jobError(
          "INVALID_PARAMS",
          `"${part.trim()}" should look like 1:2-4 (file 1, slides 2 to 4).`,
          { field: "slides" },
        ),
      );
    const file = Number(m[1]) - 1;
    if (file < 0 || file >= counts.length)
      throw new JobFailure(
        jobError("INVALID_PARAMS", `There is no file ${m[1]}.`, {
          field: "slides",
        }),
      );
    for (const r of m[2]!.split(",")) {
      const range = r.trim().toLowerCase();
      if (range === "all" || range === "") {
        for (let s = 0; s < counts[file]!; s++) plan.push({ file, slide: s });
        continue;
      }
      const rm = /^(\d+)(?:\s*-\s*(\d*))?$/.exec(range);
      if (!rm)
        throw new JobFailure(
          jobError("INVALID_PARAMS", `"${r.trim()}" isn't a slide range.`, {
            field: "slides",
          }),
        );
      const from = Number(rm[1]);
      const to =
        rm[2] === undefined
          ? from
          : rm[2] === ""
            ? counts[file]!
            : Number(rm[2]);
      if (from < 1 || to > counts[file]! || to < from)
        throw new JobFailure(
          jobError(
            "INVALID_PARAMS",
            `File ${file + 1} has ${counts[file]} slides; "${r.trim()}" is out of range.`,
            { field: "slides" },
          ),
        );
      for (let s = from; s <= to; s++) plan.push({ file, slide: s - 1 });
    }
  }
  return plan;
}

async function execute(
  id: string,
  inputs: readonly RunInput[],
  p: Record<string, unknown>,
  platform: Platform,
  progress: Progress,
): Promise<EngineResult> {
  const one = inputs[0]!;
  /**
   * A search for a size limit encodes every picture several times, so it uses the quick way. The
   * strongest level is always encoded in full: it decides whether a limit can be met at all.
   */
  const floor = (id === "pdf-compress" ? PDF_STRONGEST : DOC_STRONGEST)
    .quality!;
  const search: Platform["recodeJpeg"] =
    p.effort === "maximum"
      ? platform.recodeJpeg
      : (bytes, quality, maxDim, raw) =>
          platform.recodeJpeg(bytes, quality, maxDim, raw, quality > floor);
  switch (id) {
    case "docx-to-pdf":
    case "pptx-to-pdf":
    case "xlsx-to-pdf":
      return (await import("./printOffice")).printOffice(
        one,
        one.kind,
        (await import("@/core/docs/print")).sheetPrint.parse(p),
        progress,
      );
    case "pdf-merge":
      return (await import("./pdf")).mergePdfs(inputs, progress);
    case "pdf-split":
      return (await import("./pdf")).splitPdf(
        one,
        p.mode as "ranges",
        String(p.pages ?? ""),
        Number(p.every ?? 1),
        progress,
      );
    case "pdf-organize": {
      const pdf = await import("./pdf");
      const plan = p.plan as import("./pdf").PagePlanEntry[] | undefined;
      return pdf.organizePdf(
        inputs,
        plan,
        progress,
        p.name ? String(p.name) : undefined,
      );
    }
    case "pdf-extract-pages":
      return (await import("./pdf")).extractPages(
        one,
        String(p.pages),
        progress,
      );
    case "pdf-delete-pages":
      return (await import("./pdf")).deletePages(
        one,
        String(p.pages),
        progress,
      );
    case "pdf-rotate":
      return (await import("./pdf")).rotatePages(
        one,
        Number(p.angle),
        String(p.pages ?? ""),
        progress,
      );
    case "pdf-compress": {
      const pdf = await import("./pdf");
      return p.preset === "custom"
        ? pdf.compressPdf(
            one,
            {
              qpdf: platform.qpdf,
              parallel: platform.parallel,
              downsample: p.downsample !== false,
              effort: p.effort as import("@/core/compress/targetSize").Effort,
              targetBytes: Math.max(1, Math.floor(Number(p.targetKB) * 1024)),
              sample: platform.sampleJpeg,
              pixels: platform.readPixels,
            },
            search,
            progress,
          )
        : pdf.compressPdf(
            one,
            {
              qpdf: platform.qpdf,
              parallel: platform.parallel,
              downsample: p.downsample !== false,
              level: compressLevel(p, pdf.PDF_PRESETS),
              pixels: platform.readPixels,
            },
            platform.recodeJpeg,
            progress,
          );
    }
    case "pptx-compress":
    case "docx-compress":
    case "xlsx-compress": {
      const oc = await import("./officeCompress");
      const kind = id.slice(0, 4) as "pptx" | "docx" | "xlsx";
      return oc.compressOffice(
        one,
        kind,
        p.preset === "custom"
          ? {
              effort: p.effort as import("@/core/compress/targetSize").Effort,
              targetBytes: Math.round(Number(p.targetKB) * 1024),
              retainOutput: platform.retainOfficeOutput,
            }
          : { level: compressLevel(p, oc.OFFICE_PRESETS) },
        p.preset === "custom" ? { ...platform, recodeJpeg: search } : platform,
        progress,
      );
    }
    case "pdf-page-numbers":
      return (await import("./pdf")).addPageNumbers(one, p as never);
    case "pdf-watermark":
      return (await import("./pdf")).addWatermark(one, p as never);
    case "pdf-remove-metadata":
      return (await import("./pdf")).removePdfMetadata(one);
    case "images-to-pdf":
      return (await import("./pdf")).imagesToPdf(
        inputs,
        p as never,
        platform.toPng,
        progress,
      );
    case "image-remove-metadata": {
      const { stripImageMetadata } = await import("./imagemeta");
      const results = inputs.map((i) =>
        stripImageMetadata(i, i.kind as "jpeg"),
      );
      return merged(results);
    }
    case "image-crop": {
      const kind = one.kind as "jpeg" | "png" | "webp";
      const { left, top, width, height, rotate } = p as Record<string, number>;
      const bytes = await platform.transformImage(
        one.bytes,
        kind,
        rotate,
        "none",
        { left, top, width, height },
      );
      const ext = kind === "jpeg" ? "jpg" : kind;
      return {
        outputs: [
          {
            name: one.name.replace(/\.[^.]+$/, "") + "-crop." + ext,
            mime: "image/" + kind,
            bytes,
          },
        ],
        notes: [width + " × " + height + " pixels"],
      };
    }
    case "image-rotate": {
      const outputs = [];
      for (let i = 0; i < inputs.length; i++) {
        const f = inputs[i]!;
        const kind = f.kind as "jpeg" | "png" | "webp";
        const bytes = await platform.transformImage(
          f.bytes,
          kind,
          Number(p.rotate),
          p.flip as "none",
        );
        const ext = kind === "jpeg" ? "jpg" : kind;
        outputs.push({
          name: `${f.name.replace(/\.[^.]+$/, "")}-rotated.${ext}`,
          mime: `image/${kind}`,
          bytes,
        });
        progress((i + 1) / inputs.length, `Image ${i + 1} of ${inputs.length}`);
      }
      return {
        outputs,
        notes: [
          `${outputs.length} image${outputs.length === 1 ? "" : "s"} transformed. PNG stays lossless; JPG and WebP are re-encoded at quality 92.`,
        ],
      };
    }
    case "docx-merge":
      return (await import("./office")).mergeDocx(inputs, p as never, progress);
    case "docx-to-text":
      return (await import("./office")).docxText(one);
    case "txt-to-docx":
      return (await import("./office")).txtToDocx(one);
    case "docx-extract-images":
      return (await import("./office")).extractOfficeMedia(one, "docx");
    case "docx-clean":
      return (await import("./office")).cleanOffice(one, "docx", {
        comments: Boolean(p.comments),
      });
    case "docx-find-replace":
      return (await import("./office")).findReplaceDocx(one, p as never);
    case "pptx-image":
      return (await import("./office")).placeOnSlide(
        inputs,
        Number(p.slide),
        progress,
      );
    case "pptx-merge": {
      const office = await import("./office");
      const { readPkg } = await import("./ooxml");
      const counts = inputs.map(
        (i) => office.slideParts(readPkg(i.bytes, i.name)).length,
      );
      const plan =
        (p.plan as import("./office").SlideRef[] | undefined) ??
        parseSlidePlan(String(p.slides ?? ""), counts);
      return office.mergePptx(
        inputs,
        plan,
        progress,
        p.name ? String(p.name) : undefined,
      );
    }
    case "pptx-to-text":
      return (await import("./office")).pptxText(one, Boolean(p.notes));
    case "pptx-extract-images":
      return (await import("./office")).extractOfficeMedia(one, "pptx");
    case "pptx-clean":
      return (await import("./office")).cleanOffice(one, "pptx", {
        comments: false,
      });
    case "xlsx-clean":
      return (await import("./office")).cleanOffice(one, "xlsx", {
        comments: false,
      });
    case "xlsx-remove-rows":
      return (await import("./sheetRows")).removeRows(one, p as never);
    case "xlsx-merge":
      return (await import("./sheet")).mergeWorkbooks(inputs, progress);
    case "xlsx-consolidate":
      return (await import("./sheet")).consolidate(inputs, p as never);
    case "xlsx-to-csv":
      return (await import("./sheet")).xlsxToDelimited(one, {
        sheet: String(p.sheet ?? ""),
        to: "csv",
      });
    case "xlsx-to-json":
      return (await import("./sheet")).xlsxToDelimited(one, {
        sheet: String(p.sheet ?? ""),
        to: "json",
      });
    case "csv-to-xlsx":
      return (await import("./sheet")).tableToXlsx(
        one,
        one.kind === "tsv" ? "tsv" : "csv",
      );
    case "json-to-xlsx":
      return (await import("./sheet")).tableToXlsx(one, "json");
    case "xlsx-organize":
      return (await import("./sheet")).organizeSheets(one, p as never);
    case "zip-create":
      return (await import("./archive")).createZip(
        inputs,
        Number(p.level ?? 6),
      );
    case "archive-extract": {
      const archive = await import("./archive");
      return archive.extractArchive(
        one,
        one.kind as "zip" | "gz" | "tar",
        one.kind === "gz" ? await platform.inflateGzip?.(one.bytes) : undefined,
        one.kind === "zip" ? await platform.inflateZip?.(one.bytes) : undefined,
      );
    }
    case "zip-merge":
      return (await import("./archive")).mergeZips(inputs);
    case "csv-to-json":
      return (await import("./data")).csvToJson(one, p as never);
    case "json-to-csv":
      return (await import("./data")).jsonToCsv(one, p.delimiter as ",");
    case "tsv-to-csv":
      return (await import("./data")).delimitedConvert(one, ",");
    case "csv-to-tsv":
      return (await import("./data")).delimitedConvert(one, "\t");
    case "json-to-xml":
      return (await import("./data")).jsonToXml(one, String(p.root ?? "root"));
    case "xml-to-json":
      return (await import("./data")).xmlToJson(one);
    case "yaml-to-json":
      return (await import("./data")).yamlToJson(one);
    case "json-to-yaml":
      return (await import("./data")).jsonToYaml(one);
    case "json-format":
      return (await import("./data")).formatJson(
        one,
        p.indent as "2",
        Boolean(p.sortKeys),
      );
    case "csv-clean":
      return (await import("./data")).cleanCsv(one, p as never);
    default:
      throw new JobFailure(
        jobError("UNKNOWN_OPERATION", `"${id}" isn't a worker operation.`),
      );
  }
}

function merged(results: EngineResult[]): EngineResult {
  return {
    outputs: results.flatMap((r) => r.outputs),
    notes:
      results.length === 1
        ? results[0]!.notes
        : [
            ...new Set(results.flatMap((r) => r.notes.slice(-1))),
            ...results.map((r, i) => `File ${i + 1}: ${r.notes[0]}`),
          ],
  };
}

const EXPECTED: Record<string, UKind> = {
  pdf: "pdf",
  docx: "docx",
  pptx: "pptx",
  xlsx: "xlsx",
  zip: "zip",
  jpg: "jpeg",
  jpeg: "jpeg",
  png: "png",
  webp: "webp",
};

/** Independent output validation. Throws VALIDATION_FAILED if any output fails. */
export async function validateOutputs(
  id: string,
  result: EngineResult,
): Promise<ValidationReport> {
  const checks: ValidationCheck[] = [];
  if (result.outputs.length === 0)
    throw new JobFailure(
      jobError("VALIDATION_FAILED", "The operation produced no files."),
    );
  const passthrough = id === "archive-extract" || id.endsWith("extract-images");
  let total = 0;
  for (const o of result.outputs) {
    total += o.bytes.length;
    if (passthrough) continue;
    const ext = o.name.split(".").pop()!.toLowerCase();
    const label = o.name.length > 40 ? `…${o.name.slice(-38)}` : o.name;
    if (o.bytes.length === 0) {
      checks.push({
        name: `${label}: not empty`,
        passed: false,
        detail: "The file has no bytes.",
      });
      continue;
    }
    const expected = EXPECTED[ext];
    if (expected) {
      const kind = sniffUniversal(o.bytes, o.name);
      checks.push({
        name: `${label}: format`,
        passed: kind === expected,
        detail:
          kind === expected
            ? `Valid ${ext.toUpperCase()} structure`
            : `Expected ${ext.toUpperCase()}, found ${kind}`,
      });
      if (kind !== expected) continue;
    }
    if (ext === "pdf") {
      try {
        const { PDFDocument } = await import("pdf-lib");
        const doc = await PDFDocument.load(o.bytes, { updateMetadata: false });
        checks.push({
          name: `${label}: opens`,
          passed: doc.getPageCount() > 0,
          detail: `${doc.getPageCount()} page${doc.getPageCount() === 1 ? "" : "s"}`,
        });
      } catch {
        checks.push({
          name: `${label}: opens`,
          passed: false,
          detail: "The PDF could not be re-opened.",
        });
      }
    } else if (ext === "docx" || ext === "pptx" || ext === "xlsx") {
      const { readPkg, checkPackage } = await import("./ooxml");
      const problems = checkPackage(readPkg(o.bytes, o.name));
      checks.push({
        name: `${label}: package integrity`,
        passed: problems.length === 0,
        detail: problems.length
          ? problems[0]!
          : "All relationships and content types resolve",
      });
    } else if (ext === "json") {
      try {
        JSON.parse(new TextDecoder().decode(o.bytes));
        checks.push({
          name: `${label}: parses`,
          passed: true,
          detail: "Valid JSON",
        });
      } catch {
        checks.push({
          name: `${label}: parses`,
          passed: false,
          detail: "The JSON output doesn't parse.",
        });
      }
    } else if (["csv", "tsv", "txt", "xml", "yaml"].includes(ext)) {
      let ok = true;
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(o.bytes);
      } catch {
        ok = false;
      }
      checks.push({
        name: `${label}: text`,
        passed: ok,
        detail: ok ? "Valid UTF-8 text" : "Not valid UTF-8",
      });
    }
  }
  if (passthrough)
    checks.push({
      name: "Extracted as stored",
      passed: true,
      detail: `${result.outputs.length} file${result.outputs.length === 1 ? "" : "s"}, ${formatBytes(total)}, byte-for-byte`,
    });
  const ok = checks.every((c) => c.passed);
  if (!ok) {
    const failed = checks.find((c) => !c.passed)!;
    throw new JobFailure(
      jobError(
        "VALIDATION_FAILED",
        `Output check failed (${failed.name}: ${failed.detail}). Nothing was offered for download.`,
      ),
    );
  }
  // Keep the report compact for many-file results.
  return {
    ok,
    checks:
      checks.length > 8
        ? [
            ...checks.slice(0, 6),
            {
              name: `${checks.length - 6} more checks`,
              passed: true,
              detail: "All passed",
            },
          ]
        : checks,
  };
}

/** Run a registered document operation end to end: params → engine → validation. */
export async function runDocOp(
  id: string,
  inputs: readonly RunInput[],
  rawParams: unknown,
  platform: Platform,
  progress: Progress = () => {},
): Promise<ValidatedResult> {
  const op = docOp(id);
  if (!op)
    throw new JobFailure(
      jobError("UNKNOWN_OPERATION", `Unknown operation "${id}".`),
    );
  if (inputs.length < op.minFiles)
    throw new JobFailure(
      jobError(
        "INVALID_PARAMS",
        `${op.name} needs at least ${op.minFiles} files.`,
      ),
    );
  if (inputs.length > op.maxFiles)
    throw new JobFailure(
      jobError(
        "INVALID_PARAMS",
        `${op.name} takes at most ${op.maxFiles} file${op.maxFiles === 1 ? "" : "s"}.`,
      ),
    );
  for (const i of inputs) {
    if (op.accepts.length && !op.accepts.includes(i.kind)) {
      throw new JobFailure(
        jobError(
          "OPERATION_NOT_APPLICABLE",
          `${op.name} can't process "${i.name}" (${i.kind.toUpperCase()}).`,
        ),
      );
    }
  }
  const parsed = op.params.safeParse(rawParams ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new JobFailure(
      jobError("INVALID_PARAMS", issue?.message ?? "Invalid settings.", {
        field: issue?.path.join(".") || "params",
      }),
    );
  }
  const started = Date.now();
  const result = await execute(
    id,
    inputs,
    parsed.data as Record<string, unknown>,
    platform,
    progress,
  );
  progress(1, "Checking the result");
  const validation = await validateOutputs(id, result);
  return {
    ...result,
    validation,
    durationMs: Date.now() - started,
    inputBytes: inputs.reduce((s, i) => s + i.bytes.length, 0),
    outputBytes: result.outputs.reduce((s, o) => s + o.bytes.length, 0),
  };
}
