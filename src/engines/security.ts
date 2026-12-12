import { protect, unlock } from "@/core/docs/security";
import { PDFDocument } from "pdf-lib";
import { jobError, JobFailure } from "@/core/contracts/job";
import { stem, type EngineInput, type ValidatedResult } from "./types";
export type Qpdf = (args: string[], bytes: Uint8Array) => Promise<Uint8Array>;
export async function securePdf(
  id: string,
  input: EngineInput,
  params: unknown,
  run: Qpdf,
): Promise<ValidatedResult> {
  const started = Date.now();
  const encrypt = id === "pdf-protect";
  const settings = encrypt
    ? protect.parse(params)
    : { ...unlock.parse(params), decrypt: true };
  const source = await PDFDocument.load(input.bytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });
  if (source.isEncrypted === encrypt)
    throw new JobFailure(
      jobError(
        "INVALID_PARAMS",
        encrypt ? "Unlock this PDF first." : "This PDF is already unlocked.",
      ),
    );
  const args =
    "print" in settings
      ? [
          "--object-streams=disable",
          "--encrypt",
          settings.password,
          settings.owner ?? crypto.randomUUID(),
          "256",
          "--print=" + (settings.print ? "full" : "none"),
          "--modify=" + (settings.modify ? "all" : "none"),
          "--extract=" + (settings.copy ? "y" : "n"),
          "--",
        ]
      : ["--password=" + settings.password, "--decrypt"];
  let bytes: Uint8Array;
  try {
    bytes = await run([...args, "/in.pdf", "/out.pdf"], input.bytes);
  } catch {
    throw new JobFailure(
      jobError(
        "INVALID_PARAMS",
        encrypt
          ? "Unable to encrypt this PDF."
          : "Incorrect password or unsupported encryption.",
      ),
    );
  }
  const doc = await PDFDocument.load(bytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });
  if (
    doc.isEncrypted !== encrypt ||
    (encrypt && doc.getPageCount() !== source.getPageCount()) ||
    !doc.getPageCount()
  )
    throw new JobFailure(
      jobError("VALIDATION_FAILED", "PDF security validation failed."),
    );
  return {
    outputs: [
      {
        bytes,
        name:
          stem(input.name) + (encrypt ? "-protected" : "-unlocked") + ".pdf",
        mime: "application/pdf",
      },
    ],
    notes: [encrypt ? "Protected with AES-256." : "Password removed."],
    validation: {
      ok: true,
      checks: [
        {
          name: "Encryption state and page count",
          passed: true,
          detail: doc.getPageCount() + " pages",
        },
      ],
    },
    durationMs: Date.now() - started,
    inputBytes: input.bytes.length,
    outputBytes: bytes.length,
  };
}
