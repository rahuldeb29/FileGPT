import { detectDoc } from "./detectDoc";
import { runDocJob } from "./docClient";
import { WorkerClient, createProcessingWorker } from "./workerClient";
import { isImageFormat } from "@/core/contracts/file";
import { docOp, opAcceptsFiles } from "@/core/docs/ops";
import { registry } from "@/core/registry/registry";
import { planSchema, type Plan } from "@/core/assistant";
import { LIMITS } from "@/core/limits";
import { executionSchema } from "@/core/execution";
import { DOC_OPS } from "@/core/docs/ops";
const operations = executionSchema(
  [...DOC_OPS, ...registry.list()].map((o) => o.id),
);

export async function execute(files: File[], plan: Plan, signal?: AbortSignal) {
  const client = new WorkerClient(createProcessingWorker);
  let current: ReturnType<typeof runDocJob> | undefined;
  const stop = () => {
    client.cancel();
    current?.cancel();
  };
  const documentJob = (...args: Parameters<typeof runDocJob>) => {
    signal?.throwIfAborted();
    current = runDocJob(...args);
    return current.promise;
  };
  signal?.addEventListener("abort", stop, { once: true });
  try {
    const validated = planSchema.parse(plan);
    const mixed = validated.some((s) => s.op === "place");
    if (mixed) docOp("pdf-compose")!.params.parse({ plan: validated });
    for (const step of validated) {
      signal?.throwIfAborted();
      if (
        !files.length ||
        files.length > 50 ||
        files.reduce((a, f) => a + f.size, 0) > LIMITS.maxDocTotalBytes
      )
        throw Error("Check file count and combined size.");
      const inputs = await Promise.all(
        files.map(async (f) => {
          const d = await detectDoc(f);
          if (!d.ok) throw Error(f.name + " · " + d.message);
          return { name: f.name, bytes: d.bytes, kind: d.kind };
        }),
      );
      signal?.throwIfAborted();
      const kind = inputs[0].kind;
      const picture = validated.find((s) => s.op === "slideImage");
      if (picture) {
        const decks = inputs.filter((i) => i.kind === "pptx").length;
        const merge =
          validated.length === 2 &&
          validated[0].op === "merge" &&
          validated[1] === picture;
        if (
          (decks > 1 && !merge) ||
          (validated.length !== 1 && !merge) ||
          !opAcceptsFiles(
            docOp("pptx-image")!,
            inputs.map((i) => i.kind),
          )
        )
          throw Error(
            "Choose one JPEG or PNG and specify whether to merge the decks before insertion.",
          );
        const result = await documentJob(
          "pptx-image",
          inputs,
          { slide: picture.slide },
          () => {},
        );
        return result.outputs.map(
          (o) => new File([o.bytes.slice().buffer], o.name, { type: o.mime }),
        );
      }
      if (mixed) {
        const result = await documentJob(
          "pdf-compose",
          inputs,
          { plan: validated },
          () => {},
        );
        return result.outputs.map(
          (o) => new File([o.bytes.slice().buffer], o.name, { type: o.mime }),
        );
      }
      if (
        step.op !== "zip" &&
        step.op !== "pdf" &&
        !inputs.every(
          (i) =>
            i.kind === kind || (isImageFormat(kind) && isImageFormat(i.kind)),
        )
      )
        throw Error("Choose files of the same type.");
      if (step.op === "pdf") {
        const converted: File[] = [];
        for (const [index, i] of inputs.entries()) {
          if (i.kind === "pdf") {
            converted.push(files[index]);
            continue;
          }
          const id = ["jpeg", "png", "webp", "gif", "bmp"].includes(i.kind)
            ? "images-to-pdf"
            : i.kind + "-to-pdf";
          const op = docOp(id);
          if (!op || !opAcceptsFiles(op, [i.kind]))
            throw Error("Cannot convert " + i.name + " to PDF.");
          const step = operations.step.parse({ id, params: {} });
          const result = await documentJob(
            id,
            [i],
            op.params.parse(step.params),
            () => {},
          );
          for (const o of result.outputs)
            converted.push(
              new File([o.bytes as BlobPart], o.name, { type: o.mime }),
            );
        }
        files = converted;
      } else if (
        step.op === "resize" ||
        step.op === "convert" ||
        (step.op === "compress" && isImageFormat(kind))
      ) {
        const operation =
          step.op === "resize"
            ? "resize"
            : step.op === "compress"
              ? "compress-target"
              : (("convert-" + step.format) as
                  "convert-jpeg" | "convert-webp" | "convert-png");
        const params = registry.get(operation)!.params.parse(
          operations.step.parse({
            id: operation,
            params:
              step.op === "resize"
                ? { width: step.width }
                : step.op === "compress"
                  ? { targetKB: step.targetKB }
                  : {},
          }).params,
        );
        const next: File[] = [];
        for (const i of inputs) {
          if (!isImageFormat(i.kind))
            throw Error("Choose JPEG, PNG or WebP images.");
          signal?.throwIfAborted();
          const out = await client.run({
            operation,
            params,
            input: {
              name: i.name,
              format: i.kind,
              bytes: i.bytes.slice().buffer,
            },
          });
          next.push(new File([out.bytes], out.filename, { type: out.mime }));
        }
        files = next;
      } else {
        const id =
          step.op === "extract"
            ? "pdf-extract-pages"
            : step.op === "word" || step.op === "scanWord"
              ? "pdf-to-word"
              : step.op === "strongPdf"
                ? "pdf-compress"
                : step.op === "merge"
                  ? kind + "-merge"
                  : step.op === "metadata"
                    ? (isImageFormat(kind) ? "image" : "pdf") +
                      "-remove-metadata"
                    : step.op === "zip"
                      ? "zip-create"
                      : step.op === "background"
                        ? "image-background"
                        : step.op === "compress"
                          ? kind + "-compress"
                          : "";
        const op = docOp(id);
        if (!op)
          throw Error(
            "Use the PDF or PowerPoint organizer for page and slide commands.",
          );
        const params = op.params.parse(
          operations.step.parse({
            id,
            params:
              step.op === "compress"
                ? { preset: "custom", targetKB: step.targetKB }
                : step.op === "extract"
                  ? { pages: step.pages }
                  : step.op === "scanWord"
                    ? { mode: "ocr" }
                    : step.op === "strongPdf"
                      ? { preset: "max" }
                      : {},
          }).params,
        );
        const next: File[] = [];
        for (const group of op.maxFiles === 1
          ? inputs.map((i) => [i])
          : [inputs]) {
          if (
            !opAcceptsFiles(
              op,
              group.map((i) => i.kind),
            )
          )
            throw Error("Check the file types and count for " + op.name + ".");
          const result = await documentJob(id, group, params, () => {});
          for (const out of result.outputs)
            next.push(
              new File([out.bytes.slice().buffer], out.name, {
                type: out.mime,
              }),
            );
        }
        files = next;
      }
      if (
        step.op === "compress" &&
        files.some((f) => f.size > step.targetKB * 1024)
      )
        throw Error("Could not reach the requested limit. Try a larger size.");
    }
    return files;
  } finally {
    signal?.removeEventListener("abort", stop);
    client.dispose();
  }
}
