import type { JobRequest } from "@/core/contracts/job";
import type { Plan } from "@/core/plan";
import { registry } from "@/core/registry/registry";
import {
  computeResize,
  resizeParams,
  convertWebpParams,
  convertJpegParams,
} from "@/core/registry/operations";
import { planStage, type Artifact } from "@/core/workflow";

// A separable filter can transiently need a wide source and tall target
// (or vice versa). Reserve for both axes before the worker decodes.
export function resizeWorkPixels(
  width: number,
  height: number,
  params: unknown,
) {
  const dst = computeResize({ width, height }, resizeParams.parse(params));
  return Math.max(width, dst.width) * Math.max(height, dst.height);
}

export function imageTrial():
  Pick<JobRequest, "trial" | "sequentialJpeg"> | undefined {
  try {
    if (typeof window === "undefined") return;
    const value = window.sessionStorage.getItem("filegpt.imageTrial");
    if (value === "rust" || value === "reuse" || value === "baseline")
      return {
        trial: value,
        sequentialJpeg:
          window.sessionStorage.getItem("filegpt.jpegTrial") === "sequential",
      };
  } catch {
    // Storage may be disabled. Keep the established path.
  }
}

// A lossy intermediate, an explicit page selection or a later stage can
// change semantics. Only fuse a single lossless intermediate and final save.
export function fusePngResize(source: Artifact, stages: Plan[]) {
  if (
    source.kind !== "png" ||
    stages.length !== 2 ||
    stages.some((s) => s.length !== 1)
  )
    return;
  const [first, last] = stages;
  const save = last![0]!;
  if (
    first![0]!.op !== "resize" ||
    save.op !== "convert" ||
    save.pages ||
    (save.format !== "webp" && save.format !== "jpeg")
  )
    return;
  const resized = planStage([source], first!);
  const { stage } = planStage(resized.files, last!);
  const a = resized.stage.tasks[0]!,
    b = stage.tasks[0]!;
  if (a.engine !== "image" || a.id !== "resize" || b.engine !== "image") return;
  const settings =
    b.id === "convert-webp"
      ? convertWebpParams.parse(b.params)
      : convertJpegParams.parse(b.params);
  if ("lossless" in settings && settings.lossless) return;
  const checked = registry.parseParams("resize", "png", {
    ...resizeParams.parse(a.params),
    ...settings,
    format: save.format,
  });
  if (!checked.ok || checked.output !== save.format) return;
  return { task: { ...a, params: checked.params, output: b.output }, stage };
}
