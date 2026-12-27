/** Says what a validated plan will do. Every label the person sees comes from the plan itself. */
import { docOp } from "../docs/ops";
import { isImageFormat } from "../contracts/file";
import { formatBytes } from "../limits";
import type { Plan, Position, Step } from "../plan";
import { formatName, planStage, stagesOf, type Artifact } from "../workflow";

const nth = (n: Position) =>
  n === "last" ? "the last" : n < 0 ? `${-n} from the end` : String(n);
const span = (a: Position, b: Position = a) =>
  a === b ? nth(a) : `${nth(a)}–${nth(b)}`;
export const sizeText = (kb: number) => formatBytes(Math.round(kb * 1024));

function names(
  files: readonly Artifact[],
  step: Step,
  accept?: (a: Artifact) => boolean,
) {
  const chosen = (
    step.on
      ? files.filter(
          (f) => step.on!.includes(f.id) || step.on!.includes(f.group ?? ""),
        )
      : files
  ).filter((f) => !accept || accept(f));
  if (!chosen.length) return "the file";
  if (chosen.some((f) => f.many)) return "each result";
  if (chosen.length === 1) return chosen[0]!.name;
  const kinds = new Set(chosen.map((f) => f.kind));
  return kinds.size === 1
    ? `${chosen.length} ${formatName(chosen[0]!.kind)} files`
    : `${chosen.length} files`;
}

/** One short sentence for a step, given the files that exist when it starts. */
export function describeStep(step: Step, files: readonly Artifact[]): string {
  const deck = files.find(
    (f) =>
      (!step.on || step.on.includes(f.id)) &&
      (f.kind === "pptx" || f.kind === "pdf"),
  );
  const one = deck?.kind === "pptx" ? "slide" : "page";
  const pages = (a: Position | "selected", b?: Position) =>
    a === "selected"
      ? `the selected ${one}s`
      : b !== undefined && b !== a
        ? `${one}s ${span(a, b)}`
        : a === "last"
          ? `the last ${one}`
          : `${one} ${nth(a)}`;
  const all = names(files, step);
  switch (step.op) {
    case "place": {
      const image =
        typeof step.image === "number"
          ? (files.filter((f) => isImageFormat(f.kind))[step.image - 1]?.name ??
            `image ${step.image}`)
          : step.image.startsWith("@")
            ? step.image.slice(1)
            : "the image";
      const where =
        step.page === undefined
          ? ""
          : step.relative
            ? ` ${step.relative} ${pages(step.page)}`
            : step.mode === "new"
              ? ` as ${pages(step.page)}`
              : ` ${step.mode === "move" ? "to" : "on"} ${pages(step.page)}`;
      const corner =
        step.anchor && step.anchor !== "auto" ? `, ${step.anchor}` : "";
      return (
        {
          new: `Insert ${image}`,
          insert: `Place ${image}`,
          move: `Move ${image}`,
          delete: `Remove ${image}`,
          rotate: `Rotate ${image}`,
          smaller: `Make ${image} smaller`,
          larger: `Make ${image} larger`,
          left: `Move ${image} left`,
          right: `Move ${image} right`,
        }[step.mode] +
        where +
        corner
      );
    }
    case "slideImage":
      return `Place ${names(files, step, (f) => isImageFormat(f.kind))} on slide ${step.slide}`;
    case "compress":
      return (
        (step.targetKB
          ? `Compress ${all} below ${sizeText(step.targetKB)}`
          : `Compress ${all}${{ lossless: " without losing quality", light: ", keeping high quality", auto: "", strong: " as small as possible" }[step.level ?? "auto"]}`) +
        (step.preserveResolution ? " without changing resolution" : "")
      );
    case "resize":
      return `Resize ${all} to ${
        step.width && step.height
          ? `${step.width} × ${step.height} px`
          : step.width
            ? `${step.width} px wide`
            : `${step.height} px high`
      }`;
    case "convert":
      return `Convert ${all} to ${formatName(step.format)}`;
    case "pdf":
      return `Convert ${names(files, step, (f) => f.kind !== "pdf")} to PDF`;
    case "imagesPdf":
      return `Combine ${all} into one PDF`;
    case "merge":
      return `Merge ${all}`;
    case "zip":
      return `Put ${all} in a ZIP`;
    case "word":
      return `Convert ${all} to Word`;
    case "scanWord":
      return `Read the text in ${all} and create a Word file`;
    case "background":
      return `Remove the background from ${all}`;
    case "metadata":
      return `Remove metadata from ${all}`;
    case "extract":
      return `Extract pages ${step.pages.replace(/-/g, "–").replace(/,/g, ", ")}`;
    case "retain":
      return (
        `Keep only ${one}${step.ranges.length > 1 || step.ranges[0]![0] !== step.ranges[0]![1] ? "s" : ""} ` +
        step.ranges.map(([a, b]) => span(a, b)).join(", ")
      );
    case "trim":
      return `Remove the ${step.edge} ${step.count === 1 ? one : `${step.count} ${one}s`}`;
    case "keep":
      return `Leave ${pages(step.at)} where it is`;
    case "swap":
      return `Swap ${one}s ${nth(step.a)} and ${nth(step.b)}`;
    case "alternate":
      return `Alternate the ${one}s of both files`;
    case "copy":
      return `Copy ${pages(step.from)} to position ${nth(step.to)}`;
    case "move":
      return `Move ${pages(step.from, step.until)} to ${step.to === "last" ? "the end" : `position ${nth(step.to)}`}`;
    case "remove":
      return `Remove ${pages(step.start, step.end)}`;
    case "found": {
      if (step.find !== "titled") return `Remove ${step.find} ${one}s · ${all}`;
      const it = `the ${one} titled “${step.title}”`;
      return step.to === undefined
        ? `Remove ${it}`
        : `Move ${it} ${step.as === "to" || !step.as ? `to ${step.to === "last" ? "the end" : `position ${nth(step.to)}`}` : `${step.as} ${pages(step.to)}`}`;
    }
    case "blank":
      return (
        `Add ${step.count === 1 ? `a blank ${one}` : `${step.count} blank ${one}s`} ` +
        (step.after === 0 ? "at the beginning" : `after ${pages(step.after)}`)
      );
    case "reverse":
      return `Reverse the ${one} order`;
    case "undo":
      return "Undo the last change";
    case "redo":
      return "Redo the change";
    case "tool":
      return `${docOp(step.id)?.name ?? step.id} · ${all}`;
  }
}

/** The plan as a list of sentences, following files as earlier steps rename and join them. */
export function describePlan(plan: Plan, files: readonly Artifact[]): string[] {
  let current = [...files];
  return stagesOf(plan).flatMap((steps) => {
    const said = steps.map((s) => describeStep(s, current));
    try {
      current = planStage(current, steps).files;
    } catch {
      // Plans without files attached can still be described.
    }
    return said;
  });
}
