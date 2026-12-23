"use client";

import { useId, type ReactNode } from "react";
import type { DetectedFile } from "@/core/contracts/file";
import type { OperationDefinition } from "@/core/contracts/operation";
import { FORMATS } from "@/core/detect/signatures";
import { formatBytes } from "@/core/limits";
import { extensionFor } from "@/core/naming";
import { compactParams, type ParamValues } from "@/core/registry/defaults";
import { toolForOperation } from "../catalog";
import { FormatTag } from "./FormatTag";
import { ParamsForm } from "./ParamsForm";

export type CompressPreset = "high" | "balanced" | "max" | "custom";
export type SizeUnit = "KB" | "MB";

/** Presets are real targets for the compress-to-size engine, as a share of the original size. */
export const PRESETS: Record<
  Exclude<CompressPreset, "custom">,
  { label: string; detail: string; ratio: number; allowResize: boolean }
> = {
  high: {
    label: "High quality",
    detail: "About 20% smaller. Keeps dimensions.",
    ratio: 0.8,
    allowResize: false,
  },
  balanced: {
    label: "Balanced",
    detail: "About half the size.",
    ratio: 0.5,
    allowResize: true,
  },
  max: {
    label: "Maximum compression",
    detail: "About a quarter of the size. May reduce dimensions.",
    ratio: 0.25,
    allowResize: true,
  },
};

export function presetPatch(
  preset: Exclude<CompressPreset, "custom">,
  inputBytes: number,
): ParamValues {
  const p = PRESETS[preset];
  return {
    targetKB: Math.max(1, Math.round((inputBytes / 1024) * p.ratio)),
    allowResize: p.allowResize,
  };
}

interface ConfigurationPanelProps {
  op: OperationDefinition;
  detected: DetectedFile;
  values: ParamValues;
  onPatch(patch: ParamValues): void;
  errorField?: string | undefined;
  disabled: boolean;
  preset: CompressPreset;
  onPreset(p: CompressPreset): void;
  unit: SizeUnit;
  onUnit(u: SizeUnit): void;
  fileStem: string;
  onFileStem(v: string): void;
  /** Replaces the generic settings for image compression (CompressionWorkspace). */
  compressControls?: ReactNode;
}

/** Settings for the chosen operation, the output name, and the run button. */
export function ConfigurationPanel(props: ConfigurationPanelProps) {
  const { op, detected, values, onPatch, errorField, disabled } = props;
  const tool = toolForOperation(op.id);
  const parsed = op.params.safeParse(compactParams(values));
  const output = parsed.success
    ? op.outputFormat(detected.format, parsed.data)
    : null;
  const nameId = useId();

  const fields = op.id === "compress-target" ? [] : op.fields;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h3 className="text-xl font-bold tracking-tight text-ink">
          {tool.name}
        </h3>
        {op.id !== "compress-target" && (
          <p className="mt-1 text-sm leading-relaxed text-muted">{tool.lead}</p>
        )}
      </div>

      <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-5">
        <legend className="sr-only">{tool.name} settings</legend>
        {op.id === "compress-target" &&
          (props.compressControls ?? <CompressionOptions {...props} />)}
        <ParamsForm
          fields={fields}
          values={values}
          onChange={(name, value) => onPatch({ [name]: value })}
          errorField={errorField}
          single
        />

        <div>
          <label htmlFor={nameId} className="text-sm font-medium text-ink">
            File name <span className="font-normal text-muted">(optional)</span>
          </label>
          <div className="mt-1.5 flex items-stretch overflow-hidden rounded-lg border border-line-strong bg-surface focus-within:border-ember">
            <input
              id={nameId}
              type="text"
              value={props.fileStem}
              onChange={(e) => props.onFileStem(e.currentTarget.value)}
              placeholder="Automatic"
              data-testid="file-stem"
              className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none"
            />
            <span className="flex items-center border-l border-line bg-paper px-3 font-mono text-xs text-muted">
              .{output ? extensionFor(output) : "…"}
            </span>
          </div>
        </div>
      </fieldset>

      <div className="sticky bottom-0 -mx-4 mt-1 border-t border-line bg-surface/95 px-4 pt-4 pb-4 backdrop-blur-sm sm:-mx-5 sm:px-5 lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
        {output && (
          <p className="mb-3 flex items-center gap-2 text-sm text-muted">
            <FormatTag format={detected.format} />
            <span aria-hidden>→</span>
            <FormatTag format={output} />
            <span className="sr-only">
              {detected.label} to {FORMATS[output].label}
            </span>
            <span className="ml-auto text-xs">on this device</span>
          </p>
        )}
        <button
          type="submit"
          disabled={disabled}
          data-testid="run"
          className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-ember px-6 text-lg font-semibold text-on-ember shadow-card transition-colors hover:bg-ember-hover disabled:opacity-60"
        >
          {tool.name}
        </button>
      </div>
    </div>
  );
}

function CompressionOptions({
  detected,
  values,
  onPatch,
  preset,
  onPreset,
  unit,
  onUnit,
  errorField,
}: ConfigurationPanelProps) {
  const id = useId();
  const kb = typeof values.targetKB === "number" ? values.targetKB : undefined;
  const shown =
    kb === undefined
      ? ""
      : unit === "MB"
        ? String(Math.round((kb / 1024) * 100) / 100)
        : String(kb);
  const choose = (p: CompressPreset) => {
    onPreset(p);
    if (p !== "custom") onPatch(presetPatch(p, detected.size));
  };
  return (
    <div className="flex flex-col gap-3">
      <div
        role="radiogroup"
        aria-label="Compression level"
        className="flex flex-col gap-1.5"
      >
        {(Object.keys(PRESETS) as Exclude<CompressPreset, "custom">[]).map(
          (p) => (
            <PresetOption
              key={p}
              id={p}
              checked={preset === p}
              onChoose={choose}
              title={PRESETS[p].label}
              detail={`${PRESETS[p].detail} Target ≈ ${formatBytes(detected.size * PRESETS[p].ratio)}.`}
            />
          ),
        )}
        <PresetOption
          id="custom"
          checked={preset === "custom"}
          onChoose={choose}
          title="Custom size"
          detail="Name the largest file size you can accept."
        />
      </div>
      {preset === "custom" && (
        <div>
          <label htmlFor={id} className="text-sm font-medium text-ink">
            Target size
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id={id}
              type="number"
              inputMode="decimal"
              min={unit === "MB" ? 0.01 : 1}
              step={unit === "MB" ? 0.01 : 1}
              value={shown}
              aria-invalid={errorField === "targetKB" || undefined}
              onChange={(e) => {
                const raw = e.currentTarget.value;
                const n = Number(raw);
                onPatch({
                  targetKB:
                    raw === "" || Number.isNaN(n)
                      ? undefined
                      : unit === "MB"
                        ? Math.round(n * 1024)
                        : n,
                });
              }}
              className={`min-w-0 flex-1 rounded-lg border bg-surface px-3 py-2 text-sm text-ink tabular-nums focus:border-ember focus:outline-none ${errorField === "targetKB" ? "border-bad" : "border-line-strong"}`}
            />
            <select
              aria-label="Unit"
              value={unit}
              onChange={(e) => onUnit(e.currentTarget.value as SizeUnit)}
              className="rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink focus:border-ember focus:outline-none"
            >
              <option value="KB">KB</option>
              <option value="MB">MB</option>
            </select>
          </div>
          <p className="mt-1.5 text-xs text-muted">
            The result will be at or under this size. Original:{" "}
            {formatBytes(detected.size)}.
          </p>
        </div>
      )}
    </div>
  );
}

function PresetOption({
  id,
  checked,
  onChoose,
  title,
  detail,
}: {
  id: CompressPreset;
  checked: boolean;
  onChoose(p: CompressPreset): void;
  title: string;
  detail: string;
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ember ${checked ? "border-ember bg-ember-soft" : "border-line hover:border-line-strong"}`}
    >
      <input
        type="radio"
        name="compress-preset"
        checked={checked}
        onChange={() => onChoose(id)}
        data-testid={`preset-${id}`}
        className="mt-1 accent-[var(--ember)]"
      />
      <span>
        <span className="block text-sm font-semibold text-ink">{title}</span>
        <span className="block text-xs leading-relaxed text-muted">
          {detail}
        </span>
      </span>
    </label>
  );
}
