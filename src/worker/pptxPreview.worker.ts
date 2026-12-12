/**
 * Builds PowerPoint slide preview models off the main thread (unzip + XML parsing).
 * One worker per presentation load; the page terminates it after the reply.
 */
import { toJobError } from "@/core/contracts/job";
import { buildPptxPreview, type PptxPreview } from "@/engines/pptxPreview";

export type PptxPreviewRequest = { bytes: Uint8Array; name: string };
export type PptxPreviewResponse =
  | { ok: true; preview: PptxPreview }
  | { ok: false; error: ReturnType<typeof toJobError> };

interface Scope {
  postMessage(message: PptxPreviewResponse, transfer?: Transferable[]): void;
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<PptxPreviewRequest>) => void,
  ): void;
}
const scope = self as unknown as Scope;

scope.addEventListener("message", (event) => {
  try {
    const preview = buildPptxPreview(event.data.bytes, event.data.name);
    // Media views point into the unzipped package; copy so each transfers on its own buffer.
    const media = Object.fromEntries(
      Object.entries(preview.media).map(([k, v]) => [
        k,
        { mime: v.mime, bytes: v.bytes.slice() },
      ]),
    );
    scope.postMessage(
      { ok: true, preview: { ...preview, media } },
      Object.values(media).map((m) => m.bytes.buffer as ArrayBuffer),
    );
  } catch (err) {
    scope.postMessage({ ok: false, error: toJobError(err) });
  }
});
