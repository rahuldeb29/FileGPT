"use client";

import { useId, useState, type ReactNode } from "react";
import {
  bytesAtQuality,
  parseTargetSize,
  reduction,
  usefulPresets,
  type SizeUnit,
} from "@/core/compress/estimate";
import type { DetectedFile, ImageFormat } from "@/core/contracts/file";
import { FORMATS } from "@/core/detect/signatures";
import { formatBytes } from "@/core/limits";
import type { ParamValues } from "@/core/registry/defaults";
import {
  probeKey,
  type CompressInput,
  type ImageEstimate,
} from "../hooks/useImageEstimate";
import { AlertIcon } from "./icons";

/* -------------------------------------------------------------- shared pieces */

export const segClass = (on: boolean) =>
  `flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${on ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink"}`;

/** "Quality" / "Target size" switch. */
export function ModeSwitch<M extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: M;
  options: readonly { id: M; label: string }[];
  onChange(m: M): void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex gap-1 rounded-xl bg-paper p-1"
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          data-testid={`mode-${o.id}`}
          onClick={() => onChange(o.id)}
          className={segClass(value === o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Free-form maximum size with a KB/MB unit and presets that make sense for this file.
 * Keeps the typed text so "0.5" MB or "200" KB can be entered naturally.
 */
export function TargetSizeInput({
  bytes,
  onBytes,
  unit,
  onUnit,
  originalBytes,
  minBytes,
  invalid,
  help,
}: {
  bytes: number | undefined;
  onBytes(bytes: number | undefined): void;
  unit: SizeUnit;
  onUnit(u: SizeUnit): void;
  originalBytes: number;
  minBytes: number | null;
  invalid?: boolean;
  help?: ReactNode;
}) {
  const id = useId();
  const fromBytes = (b: number | undefined, u: SizeUnit) =>
    b === undefined
      ? ""
      : String(Math.round((b / (u === "MB" ? 1024 * 1024 : 1024)) * 100) / 100);
  const [raw, setRaw] = useState<{ text: string; for: string }>({
    text: fromBytes(bytes, unit),
    for: `${bytes}|${unit}`,
  });
  // Show what the user typed while it still means the stored value; otherwise the value.
  const text =
    raw.for === `${bytes}|${unit}` ? raw.text : fromBytes(bytes, unit);
  const presets = usefulPresets(originalBytes, minBytes);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        Target size
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          aria-invalid={invalid || undefined}
          data-testid="target-size"
          onChange={(e) => {
            const t = e.currentTarget.value;
            const b = parseTargetSize(t, unit) ?? undefined;
            setRaw({ text: t, for: `${b}|${unit}` });
            onBytes(b);
          }}
          className={`h-11 min-w-0 flex-1 rounded-lg border bg-surface px-3 text-base text-ink tabular-nums focus:border-ember focus:outline-none ${invalid ? "border-bad" : "border-line-strong"}`}
        />
        <select
          aria-label="Unit"
          value={unit}
          data-testid="target-unit"
          onChange={(e) => {
            const u = e.currentTarget.value as SizeUnit;
            onUnit(u);
            // Keep the number the user typed; it now means the other unit.
            const b = parseTargetSize(text, u) ?? undefined;
            setRaw({ text, for: `${b}|${u}` });
            onBytes(b);
          }}
          className="h-11 rounded-lg border border-line-strong bg-surface px-3 text-sm font-semibold text-ink focus:border-ember focus:outline-none"
        >
          <option value="KB">KB</option>
          <option value="MB">MB</option>
        </select>
      </div>
      {presets.length > 0 && (
        <div
          className="flex flex-wrap gap-1.5"
          aria-label="Quick sizes"
          role="group"
        >
          {presets.map((kb) => {
            const b = kb * 1024;
            const on = bytes !== undefined && Math.abs(bytes - b) < 2;
            return (
              <button
                key={kb}
                type="button"
                data-testid={`target-preset-${kb}`}
                aria-pressed={on}
                onClick={() => {
                  const u: SizeUnit = kb >= 1024 ? "MB" : "KB";
                  onUnit(u);
                  setRaw({ text: fromBytes(b, u), for: `${b}|${u}` });
                  onBytes(b);
                }}
                className={`h-8 rounded-full border px-3 text-xs font-semibold tabular-nums transition-colors ${on ? "border-ember bg-ember-soft text-ember-text" : "border-line-strong text-ink-soft hover:border-ink/40"}`}
              >
                {kb >= 1024 ? `${kb / 1024} MB` : `${kb} KB`}
              </button>
            );
          })}
        </div>
      )}
      {help}
    </div>
  );
}

/** Original → estimated, with a clear "estimate" or "measured" label. */
export function SizeEstimate({
  original,
  estimate,
  label,
  kind,
  busy,
  detail,
  pendingText = "Checking…",
}: {
  original: number;
  estimate: number | null;
  label: string;
  kind: "exact" | "estimate";
  busy: boolean;
  detail?: ReactNode;
  pendingText?: string;
}) {
  const pct = estimate !== null ? reduction(original, estimate) : null;
  return (
    <div
      className="rounded-xl border border-line bg-paper p-3.5"
      data-testid="size-estimate"
      aria-live="polite"
      aria-busy={busy || undefined}
    >
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted">Original</p>
          <p className="font-semibold text-ink-soft tabular-nums">
            {formatBytes(original)}
          </p>
        </div>
        <span aria-hidden className="pb-0.5 text-muted">
          →
        </span>
        <div className="text-right">
          <p className="text-xs text-muted">
            <span data-testid="estimate-kind">
              {estimate !== null && kind === "exact" ? "Measured size" : label}
            </span>
          </p>
          <p
            className="text-lg font-bold text-ink tabular-nums"
            data-testid="estimated-size"
            data-bytes={estimate ?? ""}
          >
            {estimate === null ? (
              <span className="text-muted">{pendingText}</span>
            ) : (
              <>
                {kind === "estimate" ? "≈ " : ""}
                {formatBytes(estimate)}
              </>
            )}
          </p>
        </div>
      </div>
      {pct !== null && (
        <div className="mt-2.5">
          <div className="h-1.5 overflow-hidden rounded-full bg-line">
            <div
              className={`h-full rounded-full ${pct >= 0 ? "bg-ok" : "bg-bad"}`}
              style={{
                width: `${Math.max(2, Math.min(100, 100 - Math.max(0, pct)))}%`,
              }}
            />
          </div>
          <p
            className="mt-1.5 text-xs text-muted"
            data-testid="estimated-reduction"
          >
            {pct >= 0 ? `${pct}% smaller` : `${-pct}% larger than the original`}
            {busy ? " · updating…" : ""}
          </p>
        </div>
      )}
      {detail && <div className="mt-2 text-xs text-muted">{detail}</div>}
    </div>
  );
}

/* -------------------------------------------------------------- images */

const LOSSY: readonly ImageFormat[] = ["jpeg", "webp"];

export function CompressionEffort({
  values,
  change,
}: {
  values: ParamValues;
  change: (patch: ParamValues) => void;
}) {
  return (
    <ModeSwitch
      label="Compression effort"
      value={String(values.effort ?? "balanced")}
      options={[
        { id: "fast", label: "Fast" },
        { id: "balanced", label: "Balanced" },
        { id: "maximum", label: "Maximum" },
      ]}
      onChange={(effort) => change({ effort })}
    />
  );
}

export function compressInput(
  values: ParamValues,
  output: ImageFormat,
): CompressInput {
  return {
    output,
    effort: values.effort as CompressInput["effort"],
    scale: Number(values.scale ?? 100) / 100,
    background: String(values.background ?? "#ffffff"),
    mode: values.mode === "quality" ? "quality" : "target",
    quality: Number(values.quality ?? 75),
    targetBytes:
      typeof values.targetKB === "number"
        ? Math.round(values.targetKB * 1024)
        : undefined,
    minQuality: Number(values.minQuality ?? 30),
  };
}

/**
 * Right-hand controls for image compression: quality or target size, with live estimates
 * measured by trial encodes in the estimate worker.
 */
export function ImageCompressControls({
  detected,
  values,
  onPatch,
  output,
  estimate,
  unit,
  onUnit,
  errorField,
}: {
  detected: DetectedFile;
  values: ParamValues;
  onPatch(p: ParamValues): void;
  output: ImageFormat;
  estimate: ImageEstimate;
  unit: SizeUnit;
  onUnit(u: SizeUnit): void;
  errorField?: string | undefined;
}) {
  const mode = values.mode === "quality" ? "quality" : "target";
  const lossy = LOSSY.includes(output);
  const quality = Number(values.quality ?? 75);
  const minQ = Number(values.minQuality ?? 30);
  const scalePct = Number(values.scale ?? 100);
  const allowResize = values.allowResize !== false;
  const targetBytes =
    typeof values.targetKB === "number"
      ? Math.round(values.targetKB * 1024)
      : undefined;
  const curve = estimate.curve;
  const outW = Math.max(1, Math.round((detected.width * scalePct) / 100));
  const outH = Math.max(1, Math.round((detected.height * scalePct) / 100));

  // The smallest output at the current resolution, under the minimum-quality constraint.
  const minAtRes = curve
    ? lossy
      ? bytesAtQuality(curve.points, mode === "target" ? minQ : 1)
      : (curve.points[0]?.bytes ?? null)
    : null;

  const settings = estimate.settings;
  const probeCurrent =
    estimate.probe &&
    settings &&
    estimate.probe.for.endsWith(`|${probeKey(settings)}`)
      ? estimate.probe
      : null;

  let est: number | null = null;
  let kind: "exact" | "estimate" = "estimate";
  if (probeCurrent) {
    est = probeCurrent.bytes;
    kind = probeCurrent.exact ? "exact" : "estimate";
  } else if (curve && settings) {
    est = lossy
      ? bytesAtQuality(curve.points, settings.quality)
      : (curve.points[0]?.bytes ?? null);
  }

  const predicted =
    mode === "target" && lossy
      ? (probeCurrent?.quality ?? settings?.quality ?? null)
      : null;
  // An exact trial encode outranks the interpolated curve when they disagree.
  const smallest =
    probeCurrent?.exact && mode === "target" && predicted === minQ
      ? Math.min(probeCurrent.bytes, minAtRes ?? Infinity)
      : minAtRes;
  const reachable =
    mode !== "target" || targetBytes === undefined || smallest === null
      ? null
      : smallest <= targetBytes;
  // When the target is below the minimum at this resolution and resizing is allowed, the
  // compressor scales down by about √(target / smallest); show that, labelled as an estimate.
  const resizeScale =
    reachable === false && allowResize && smallest
      ? Math.min(0.95, Math.sqrt(targetBytes! / smallest) * 0.95)
      : null;

  return (
    <div className="flex flex-col gap-4" data-testid="compress-controls">
      <ModeSwitch
        label="Compression mode"
        value={mode}
        options={[
          { id: "target", label: "Target size" },
          { id: "quality", label: "Quality" },
        ]}
        onChange={(m) => onPatch({ mode: m })}
      />

      {mode === "quality" ? (
        lossy ? (
          <>
            <div
              className="segmented"
              role="group"
              aria-label="Image quality presets"
            >
              {(
                [
                  ["High quality", 90],
                  ["Balanced", 75],
                  ["Smallest file", 25],
                ] as const
              ).map(([title, q]) => (
                <button
                  type="button"
                  key={q}
                  aria-pressed={quality === q}
                  onClick={() => onPatch({ quality: q })}
                >
                  {title}
                </button>
              ))}
            </div>
            <QualitySlider
              value={quality}
              onChange={(q) => onPatch({ quality: q })}
              estimateAt={(q) =>
                curve ? bytesAtQuality(curve.points, q) : null
              }
            />
          </>
        ) : (
          <p className="rounded-lg bg-paper px-3 py-2.5 text-sm leading-relaxed text-ink-soft">
            PNG is lossless, so there is no quality setting: FileGPT optimises
            the file without changing a pixel. To make it smaller, lower the
            resolution below, or save as JPEG or WebP.
          </p>
        )
      ) : (
        <TargetSizeInput
          bytes={targetBytes}
          onBytes={(b) =>
            onPatch({ targetKB: b === undefined ? undefined : b / 1024 })
          }
          unit={unit}
          onUnit={onUnit}
          originalBytes={detected.size}
          minBytes={minAtRes}
          invalid={errorField === "targetKB"}
          help={
            <p className="text-xs leading-relaxed text-muted">
              FileGPT checks the encoded size and reports if the target is out
              of reach.{" "}
              {minAtRes !== null && (
                <span data-testid="min-achievable">
                  Smallest estimated output at {outW}×{outH}
                  {lossy ? ` and quality ${minQ}` : ""}: ≈{" "}
                  {formatBytes(minAtRes)}
                  {lossy
                    ? ". Lower the minimum quality or the resolution to go further."
                    : ". Lower the resolution or choose JPEG/WebP to go further."}
                </span>
              )}
            </p>
          }
        />
      )}

      <SizeEstimate
        original={detected.size}
        estimate={resizeScale ? null : est}
        label={mode === "target" ? "Expected result" : "Estimated size"}
        pendingText={resizeScale ? "Smaller resolution" : "Checking…"}
        kind={kind}
        busy={estimate.busy}
        detail={
          <>
            {resizeScale ? (
              <>
                Needs a smaller resolution: about{" "}
                {Math.round(outW * resizeScale)}×
                {Math.round(outH * resizeScale)} (estimate).
              </>
            ) : (
              <>
                {outW}×{outH} px · {FORMATS[output].label}
                {predicted !== null && reachable !== false
                  ? ` · quality ≈ ${predicted}`
                  : ""}
                {mode === "quality" && lossy ? ` · quality ${quality}` : ""}
              </>
            )}
            {curve && !curve.exact && !probeCurrent?.exact && (
              <span className="block">
                Estimated from full-resolution samples of this image. The final
                size is measured after compressing.
              </span>
            )}
          </>
        }
      />

      {reachable === false && targetBytes !== undefined && (
        <TargetWarning
          target={targetBytes}
          smallest={smallest!}
          detail={`at ${outW}×${outH}${lossy ? ` and quality ${minQ}` : ""}`}
          resizing={allowResize}
          actions={[
            ...(!allowResize
              ? [
                  {
                    label: "Allow lower resolution",
                    run: () => onPatch({ allowResize: true }),
                  },
                ]
              : []),
            ...(lossy && minQ > 10
              ? [
                  {
                    label: "Allow lower quality",
                    run: () => onPatch({ minQuality: 10 }),
                  },
                ]
              : []),
            ...(output !== "webp"
              ? [
                  {
                    label: "Try WebP",
                    run: () => onPatch({ format: "webp" }),
                  },
                ]
              : []),
            {
              label: `Use the smallest (≈ ${formatBytes(smallest!)})`,
              run: () =>
                onPatch({
                  targetKB: Math.ceil((smallest! * 1.03) / 1024),
                }),
            },
          ]}
        />
      )}

      {estimate.hasAlpha && output === "jpeg" && (
        <p
          className="flex gap-2 rounded-lg bg-warn-soft px-3 py-2.5 text-sm text-ink-soft"
          data-testid="alpha-warning"
        >
          <AlertIcon size={18} className="mt-px shrink-0 text-warn" />
          This image has transparent areas. JPEG can&apos;t store transparency,
          so they will be filled with the background colour. Choose PNG or WebP
          to keep it.
        </p>
      )}

      <details className="group rounded-xl border border-line px-3.5 py-2.5 open:pb-3.5">
        <summary className="cursor-pointer text-sm font-semibold text-ink select-none">
          Advanced settings
        </summary>
        <div className="mt-3 flex flex-col gap-4">
          <div>
            <p className="mb-1 text-sm font-medium">Compression effort</p>
            <CompressionEffort values={values} change={onPatch} />
          </div>
          <SelectRow
            label="Save as"
            value={String(values.format ?? "same")}
            onChange={(v) => onPatch({ format: v })}
            options={[
              ["same", `Same format (${FORMATS[detected.format].label})`],
              ["jpeg", "JPEG"],
              ["webp", "WebP"],
              ["png", "PNG (lossless)"],
            ]}
          />
          <RangeRow
            label="Resolution"
            value={scalePct}
            min={5}
            max={100}
            display={`${scalePct}% · ${outW}×${outH}`}
            onChange={(v) => onPatch({ scale: v })}
            testId="scale"
          />
          {mode === "target" && lossy && (
            <RangeRow
              label="Lowest quality allowed"
              value={minQ}
              min={1}
              max={95}
              display={String(minQ)}
              onChange={(v) => onPatch({ minQuality: v })}
              testId="min-quality"
            />
          )}
          {mode === "target" && (
            <Switch
              label="Reduce dimensions if needed"
              checked={allowResize}
              onChange={(v) => onPatch({ allowResize: v })}
            />
          )}
          {output === "jpeg" && estimate.hasAlpha && (
            <label className="flex items-center justify-between gap-3 text-sm font-medium text-ink">
              Background for transparency
              <input
                type="color"
                value={String(values.background ?? "#ffffff")}
                onChange={(e) => onPatch({ background: e.currentTarget.value })}
                className="h-9 w-14 rounded border border-line-strong bg-surface"
              />
            </label>
          )}
          <p className="text-xs leading-relaxed text-muted">
            EXIF, GPS and other metadata are removed. Aspect ratio is always
            kept.
          </p>
        </div>
      </details>
    </div>
  );
}

function QualitySlider({
  value,
  onChange,
  estimateAt,
}: {
  value: number;
  onChange(q: number): void;
  estimateAt(q: number): number | null;
}) {
  const id = useId();
  const marks = [90, 75, 50, 25];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          Quality
        </label>
        <output
          htmlFor={id}
          data-testid="quality-value"
          className="font-mono text-lg font-bold tabular-nums text-ink"
        >
          {value}%
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={1}
        max={100}
        value={value}
        data-testid="quality"
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        className="h-8 w-full touch-pan-y"
      />
      <div className="flex flex-wrap gap-1.5">
        {marks.map((q) => {
          const b = estimateAt(q);
          return (
            <button
              key={q}
              type="button"
              onClick={() => onChange(q)}
              aria-pressed={value === q}
              className={`h-8 rounded-full border px-2.5 text-xs tabular-nums transition-colors ${value === q ? "border-ember bg-ember-soft text-ember-text" : "border-line-strong text-ink-soft hover:border-ink/40"}`}
            >
              {q}%{b !== null ? ` · ≈ ${formatBytes(b)}` : ""}
            </button>
          );
        })}
      </div>
      <p className="text-xs leading-relaxed text-muted">
        Lower quality saves space but may soften fine detail.
      </p>
    </div>
  );
}

export function TargetWarning({
  target,
  smallest,
  detail,
  resizing,
  actions,
}: {
  target: number;
  smallest: number;
  detail: string;
  resizing: boolean;
  actions: readonly { label: string; run(): void }[];
}) {
  return (
    <div
      role="status"
      data-testid="target-warning"
      className="rounded-xl border border-warn/40 bg-warn-soft p-3.5 text-sm text-ink-soft"
    >
      <p className="flex gap-2 font-semibold text-ink">
        <AlertIcon size={18} className="mt-px shrink-0 text-warn" />
        {formatBytes(target)} is below what these settings can reach.
      </p>
      <p className="mt-1 pl-[26px] leading-relaxed">
        The smallest estimated output {detail} is {formatBytes(smallest)}.
        {resizing
          ? " FileGPT will reduce the resolution to try to fit, and will tell you if it still can't."
          : ""}
      </p>
      {actions.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5 pl-[26px]">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={a.run}
              className="h-8 rounded-lg border border-line-strong bg-surface px-2.5 text-xs font-semibold text-ink transition-colors hover:border-ink/40"
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function RangeRow({
  label,
  value,
  min,
  max,
  display,
  onChange,
  testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  display: string;
  onChange(v: number): void;
  testId?: string;
}) {
  const id = useId();
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        <output
          htmlFor={id}
          className="font-mono text-xs tabular-nums text-ink-soft"
        >
          {display}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        value={value}
        data-testid={testId}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        className="mt-2 h-7 w-full touch-pan-y"
      />
    </div>
  );
}

export function SelectRow({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange(v: string): void;
  options: readonly (readonly [string, string])[];
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        className="mt-1.5 h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus:border-ember focus:outline-none"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Switch({
  label,
  checked,
  onChange,
  help,
}: {
  label: string;
  checked: boolean;
  onChange(v: boolean): void;
  help?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="flex cursor-pointer items-center gap-3">
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          onChange={(e) => onChange(e.currentTarget.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden
          className="relative h-6 w-10 shrink-0 rounded-full bg-line-strong transition-colors peer-checked:bg-ember peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ember after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-4 peer-checked:after:bg-on-ember"
        />
        <span className="text-sm font-medium text-ink">{label}</span>
      </label>
      {help && (
        <p className="mt-1 pl-[52px] text-xs leading-relaxed text-muted">
          {help}
        </p>
      )}
    </div>
  );
}

/**
 * Left-hand comparison: the same centre area of the original and of a trial encode at the
 * current settings, shown at 100% (or zoomed) so quality loss is visible.
 */
export function CompressPreview({
  estimate,
  output,
}: {
  estimate: ImageEstimate;
  output: ImageFormat;
}) {
  const p = estimate.probe;
  return (
    <section className="mt-3" data-testid="compress-preview">
      <h3 className="text-sm font-semibold">
        Before and after · centre sample
      </h3>
      {p ? (
        <CompareSlider
          before={p.beforeUrl}
          after={p.afterUrl}
          start="Side by side"
          compact
          beforeLabel="Original, centre crop"
          afterLabel="Compressed sample"
          info={
            FORMATS[output].label +
            " · quality " +
            p.quality +
            (estimate.settings &&
            p.for.endsWith("|" + probeKey(estimate.settings))
              ? ""
              : " · updating…")
          }
        />
      ) : (
        <p>{estimate.error || "Rendering…"}</p>
      )}
    </section>
  );
}
import { CompareSlider } from "./CompareSlider";
