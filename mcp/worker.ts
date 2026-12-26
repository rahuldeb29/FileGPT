import { open, lstat, realpath } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { JobFailure } from "@/core/contracts/job";
import { nativeOps } from "@/core/docs/native";
import { sniffUniversal } from "@/core/docs/kinds";
import { registry } from "@/core/registry/registry";
import { runDocOp, type RunInput } from "@/engines/run";
import { nodePlatform } from "./platform";
import { image } from "./image";
import { fileName } from "./access";
import { securePdf } from "@/engines/security";
import { qpdf } from "./qpdf";
import { docOp } from "@/core/docs/ops";
import type { MediaSettings } from "@/core/docs/media";

export type Request = {
  root: string;
  files: string[];
  steps: { id: string; params: Record<string, unknown> }[];
};
const limit = 50 * 1024 * 1024;
async function processFiles({ root, files, steps }: Request) {
  let total = 0;
  let inputs: RunInput[] = [];
  for (const name of files) {
    const path = join(root, fileName.parse(name));
    const before = await lstat(path);
    if (
      !before.isFile() ||
      before.nlink !== 1 ||
      (await realpath(path)) !== path
    )
      throw Error("ACCESS_DENIED");
    const file = await open(path, "r");
    try {
      const stat = await file.stat();
      if (
        stat.ino !== before.ino ||
        stat.dev !== before.dev ||
        stat.nlink !== 1
      )
        throw Error("ACCESS_DENIED");
      if ((total += stat.size) > limit) throw Error("LIMIT");
      const bytes = new Uint8Array(stat.size);
      for (let pos = 0; pos < bytes.length;) {
        const { bytesRead } = await file.read(
          bytes,
          pos,
          bytes.length - pos,
          pos,
        );
        if (!bytesRead) throw Error("INPUT_CHANGED");
        pos += bytesRead;
      }
      inputs.push({ name, bytes, kind: sniffUniversal(bytes, name) });
    } finally {
      await file.close();
    }
  }
  if (!steps.length)
    return {
      inspection: inputs.map(({ name, kind, bytes }) => ({
        name,
        kind,
        size: bytes.length,
      })),
    };
  for (const { id, params } of steps) {
    const op = nativeOps.find((o) => o.id === id);
    if (!op || inputs.length < op.min || inputs.length > op.max)
      throw Error("INVALID_OPERATION");
    const parsed = (
      op.params instanceof z.ZodObject ? op.params.strict() : op.params
    ).safeParse(params);
    if (!parsed.success) throw Error("INVALID_PARAMS");
    const outputs = [];
    if (id === "pdf-protect" || id === "pdf-unlock") {
      if (inputs[0].kind !== "pdf") throw Error("UNSUPPORTED_FORMAT");
      outputs.push(...(await securePdf(id, inputs[0], params, qpdf)).outputs);
    } else if (id === "image-background") {
      if (inputs.some((i) => !docOp(id)?.accepts.includes(i.kind)))
        throw Error("UNSUPPORTED_FORMAT");
      const { cutout } = await import("./background");
      outputs.push(
        ...(await cutout(inputs, parsed.data as Parameters<typeof cutout>[1])),
      );
    } else if (docOp(id)?.runtime === "media") {
      const input = inputs[0];
      if (!docOp(id)?.accepts.includes(input.kind))
        throw Error("UNSUPPORTED_FORMAT");
      const { media } = await import("./media");
      const settings = parsed.data as MediaSettings;
      const bytes = await media(input.bytes, settings);
      const name = "converted." + settings.format;
      if (sniffUniversal(bytes, name) !== settings.format)
        throw Error("VALIDATION_FAILED");
      outputs.push({ name, bytes });
    } else if (["pdf-to-word", "pdf-to-text", "pdf-to-excel"].includes(id)) {
      const { readPdf } = await import("./pdf");
      outputs.push(
        await readPdf(
          inputs[0],
          id,
          String(params.pages ?? ""),
          String(params.mode ?? "layout"),
        ),
      );
    } else if (registry.get(id)) {
      for (const input of inputs) outputs.push(await image(id, input, params));
    } else {
      outputs.push(
        ...(await runDocOp(id, inputs, params, nodePlatform)).outputs,
      );
    }
    if (
      outputs.length > 100 ||
      outputs.reduce((s, o) => s + o.bytes.length, 0) > limit
    )
      throw Error("LIMIT");
    if (
      id !== "pdf-compress" &&
      params.preset === "custom" &&
      outputs.some((o) => o.bytes.length > Number(params.targetKB) * 1024)
    )
      throw Error("TARGET_UNREACHABLE");
    inputs = outputs.map(({ name, bytes }) => ({
      name,
      bytes,
      kind: sniffUniversal(bytes, name),
    }));
  }
  return { outputs: inputs };
}
process.once("message", (data: Request) =>
  processFiles(data).then(
    (result) => process.send!(result),
    (error) =>
      process.send!({
        code:
          error instanceof JobFailure
            ? error.error.code
            : [
                  "INPUT_CHANGED",
                  "ACCESS_DENIED",
                  "LIMIT",
                  "INVALID_OPERATION",
                  "INVALID_PARAMS",
                  "TARGET_UNREACHABLE",
                  "UNSUPPORTED_FORMAT",
                  "IMAGE_TOO_LARGE",
                  "VALIDATION_FAILED",
                ].includes(error.message)
              ? error.message
              : "PROCESSING_FAILED",
      }),
  ),
);
