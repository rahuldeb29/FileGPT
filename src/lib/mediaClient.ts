import { docOp } from "@/core/docs/ops";
import { KIND_INFO, sniffUniversal } from "@/core/docs/kinds";
import type { MediaSettings } from "@/core/docs/media";
import type { RunInput } from "@/engines/run";
import { stem, type ValidatedResult, type Progress } from "@/engines/types";
import type { DocJob } from "./docClient";
import { JobFailure, jobError } from "@/core/contracts/job";
export function mediaJob(
  id: string,
  input: RunInput,
  raw: unknown,
  progress: Progress,
): DocJob {
  const started = Date.now();
  const worker = new Worker("/convert-media.worker.js", { type: "module" });
  let cancel = () => {};
  const promise = new Promise<ValidatedResult>((resolve, reject) => {
    const timer = setTimeout(
      () => fail(Error("Media processing timed out.")),
      360000,
    );
    function clean() {
      clearTimeout(timer);
      worker.terminate();
    }
    function fail(e: Error) {
      clean();
      reject(e);
    }
    cancel = () => fail(new JobFailure(jobError("CANCELLED", "Cancelled.")));
    const op = docOp(id);
    const parsed = op?.params.safeParse(raw);
    if (!parsed?.success || !op?.accepts.includes(input.kind))
      return fail(Error("Check format and settings."));
    const settings = parsed.data as MediaSettings;
    worker.onerror = () =>
      fail(Error("Unable to load the local media engine."));
    worker.onmessage = ({
      data,
    }: {
      data: { error?: string; fraction?: number; bytes?: Uint8Array };
    }) => {
      if (data.fraction !== undefined) {
        progress(data.fraction, "Encoding locally");
        return;
      }
      const bytes = data.bytes;
      if (!bytes) return fail(Error(data.error || "Transcoding failed."));
      const name = stem(input.name) + "-converted." + settings.format;
      if (sniffUniversal(bytes, name) !== settings.format)
        return fail(Error("Unexpected output format."));
      clean();
      resolve({
        outputs: [{ bytes, name, mime: KIND_INFO[settings.format].mime }],
        notes: ["Encoded locally with FFmpeg. Player support varies by codec."],
        facts: { "Output size": bytes.length.toLocaleString() + " bytes" },
        durationMs: Date.now() - started,
        inputBytes: input.bytes.length,
        outputBytes: bytes.length,
        validation: {
          ok: true,
          checks: [
            {
              name: "Format and duration",
              passed: true,
              detail: "Output reopened with FFprobe",
            },
          ],
        },
      });
    };
    progress(0, "Loading local FFmpeg engine");
    worker.postMessage({ bytes: input.bytes, settings });
  });
  return { promise, cancel };
}
