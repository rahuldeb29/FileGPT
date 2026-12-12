import type { DetectedFile } from "../contracts/file";
import type { OperationDefinition } from "../contracts/operation";

export type ParamValues = Record<string, unknown>;

/** Sensible starting values for an operation's form, given the loaded file. */
export function initialParams(
  op: OperationDefinition,
  file: DetectedFile,
): ParamValues {
  switch (op.id) {
    case "resize":
      return {
        mode: "fit",
        width: Math.max(1, Math.round(file.width / 2)),
        height: undefined,
        format: "same",
        quality: 85,
        background: "#ffffff",
      };
    case "compress-target":
      return {
        mode: "target",
        targetKB: Math.max(1, Math.round(file.size / 1024 / 2)),
        quality: 75,
        scale: 100,
        minQuality: 30,
        format: "same",
        allowResize: true,
        background: "#ffffff",
      };
    default: {
      const parsed = op.params.safeParse({});
      return parsed.success ? { ...(parsed.data as ParamValues) } : {};
    }
  }
}

/** Remove keys whose value is undefined or an empty string, so zod sees them as absent. */
export function compactParams(values: ParamValues): ParamValues {
  const out: ParamValues = {};
  for (const [k, v] of Object.entries(values)) {
    if (
      v === undefined ||
      v === "" ||
      (typeof v === "number" && Number.isNaN(v))
    )
      continue;
    out[k] = v;
  }
  return out;
}

/** True when a field's showWhen condition holds for the current values. */
export function isFieldVisible(
  showWhen: { field: string; in: readonly (string | boolean)[] } | undefined,
  values: ParamValues,
): boolean {
  if (!showWhen) return true;
  return showWhen.in.includes(values[showWhen.field] as string | boolean);
}
