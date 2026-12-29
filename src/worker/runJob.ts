import {
  JobFailure,
  jobError,
  type JobProgress,
  type JobRequest,
  type JobResult,
} from "@/core/contracts/job";
import type { OperationId } from "@/core/contracts/operation";
import { FORMATS } from "@/core/detect/signatures";
import { LIMITS } from "@/core/limits";
import { outputFileName } from "@/core/naming";
import { registry } from "@/core/registry/registry";
import { validateOutput, withCheck } from "@/core/validate/validateOutput";
import { decode } from "./codecs";
import { RUNNERS } from "./runners";

/** Full pipeline for one job: params → decode → run → validate → result. */
export async function runJob(
  job: JobRequest,
  onProgress: (p: JobProgress) => void,
): Promise<JobResult> {
  const started = performance.now();
  const parsed = registry.parseParams(
    job.operation,
    job.input.format,
    job.params,
  );
  if (!parsed.ok) throw new JobFailure(parsed.error);

  const inputBytes = job.input.bytes.byteLength;
  onProgress({ stage: "decoding", fraction: 0.05 });
  const bitmap = await decode(job.input.bytes, job.input.format);
  try {
    if (bitmap.width * bitmap.height > LIMITS.maxPixels) {
      throw new JobFailure(
        jobError(
          "IMAGE_TOO_LARGE",
          "This image has too many pixels to process safely.",
        ),
      );
    }
    const runner = RUNNERS[parsed.op.id as OperationId];
    const profile = job.trial
      ? { decodeMs: performance.now() - started }
      : undefined;
    const out = await runner(bitmap, parsed.params as never, parsed.output, {
      trial: job.trial,
      sequentialJpeg: !!job.trial && job.sequentialJpeg === true,
      profile,
      progress: (stage, fraction, message) =>
        onProgress(
          message === undefined
            ? { stage, fraction }
            : { stage, fraction, message },
        ),
    });

    const validating = performance.now();
    onProgress({ stage: "validating", fraction: 0.95 });
    let report = validateOutput(new Uint8Array(out.bytes), {
      format: parsed.output,
      width: out.width,
      height: out.height,
      ...(out.maxBytes !== undefined ? { maxBytes: out.maxBytes } : {}),
    });
    report = withCheck(
      report,
      await decodesCleanly(out.bytes, parsed.output, out.width, out.height),
    );
    if (!report.ok) {
      const failed = report.checks
        .filter((c) => !c.passed)
        .map((c) => c.name)
        .join(", ");
      throw new JobFailure(
        jobError(
          "VALIDATION_FAILED",
          `The output failed validation (${failed}). Nothing was saved.`,
        ),
      );
    }

    const info = FORMATS[parsed.output];
    return {
      bytes: out.bytes,
      format: parsed.output,
      mime: info.mime,
      width: out.width,
      height: out.height,
      filename: outputFileName(
        job.input.name,
        parsed.op.id,
        parsed.output,
        out,
      ),
      validation: report,
      stats: {
        ...(profile
          ? {
              profile: {
                ...profile,
                validateMs: performance.now() - validating,
              },
            }
          : {}),
        inputBytes,
        outputBytes: out.bytes.byteLength,
        inputWidth: bitmap.width,
        inputHeight: bitmap.height,
        durationMs: Math.round(performance.now() - started),
        ...(out.quality !== undefined ? { quality: out.quality } : {}),
        ...(out.attempts !== undefined ? { attempts: out.attempts } : {}),
        ...(out.downscaled !== undefined ? { downscaled: out.downscaled } : {}),
      },
    };
  } finally {
    bitmap.close();
  }
}

async function decodesCleanly(
  bytes: ArrayBuffer,
  format: JobResult["format"],
  width: number,
  height: number,
) {
  try {
    const bmp = await createImageBitmap(
      new Blob([bytes], { type: FORMATS[format].mime }),
    );
    const ok = bmp.width === width && bmp.height === height;
    const detail = `Decoded to ${bmp.width}×${bmp.height}`;
    bmp.close();
    return { name: "Decodes", passed: ok, detail };
  } catch {
    return {
      name: "Decodes",
      passed: false,
      detail: "The browser could not decode the output.",
    };
  }
}
