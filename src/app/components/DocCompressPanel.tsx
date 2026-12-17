"use client";

import { useEffect, useState } from "react";
import {
  DOC_PRESETS,
  DOC_STRONGEST,
  type CompressLevel,
  type DocPresetName,
} from "@/core/compress/levels";
import { reduction, type SizeUnit } from "@/core/compress/estimate";
import type { UKind } from "@/core/docs/kinds";
import { formatBytes } from "@/core/limits";
import type { ParamValues } from "@/core/registry/defaults";
import { measureLevels, type LevelMeasurement } from "@/lib/docClient";
import type { CompressibleKind } from "@/lib/docProtocol";
import {
  CompressionEffort,
  RangeRow,
  SizeEstimate,
  TargetSizeInput,
  TargetWarning,
} from "./CompressionWorkspace";

export const COMPRESSIBLE: readonly UKind[] = ["pdf", "pptx", "docx", "xlsx"];

const PRESET_INFO: Record<DocPresetName, { title: string; detail: string }> = {
  lossless: {
    title: "Lossless",
    detail: "Repacks the file structure. Images are not re-encoded.",
  },
  high: { title: "High quality", detail: "Light re-encoding of photos." },
  balanced: {
    title: "Balanced",
    detail: "Photos re-encoded and capped at 2000 px. Recommended.",
  },
  max: {
    title: "Maximum compression",
    detail: "Softer photos, capped at 1300 px.",
  },
};
const PRESETS = Object.keys(DOC_PRESETS) as DocPresetName[];
/** Measured once per file: the four presets plus the strongest step of the target search. */
const MEASURED: CompressLevel[] = [
  ...PRESETS.map((p) => DOC_PRESETS[p]),
  DOC_STRONGEST,
];
const QUALITY_DEBOUNCE_MS = 450;

const WHAT: Record<CompressibleKind, string> = {
  pdf: "Text, links, bookmarks and form fields are untouched, and pages are never turned into pictures.",
  pptx: "Slides stay editable; they are never flattened into pictures.",
  docx: "Text, tables and formatting stay editable.",
  xlsx: "Values, formulas and every sheet are kept.",
};

/**
 * Compression settings for PDF, PowerPoint, Word and Excel. Every size shown is a real trial
 * run of the compressor in a worker: presets are measured as soon as the file is open, and a
 * custom image quality is measured after the slider settles.
 */
export function DocCompressPanel({
  kind,
  file,
  bytes,
  values,
  onChange,
  errorField,
}: {
  kind: CompressibleKind;
  file: File;
  bytes: Uint8Array;
  values: ParamValues;
  onChange(patch: ParamValues): void;
  errorField?: string | undefined;
}) {
  const [unit, setUnit] = useState<SizeUnit>(
    file.size > 3 * 1024 * 1024 ? "MB" : "KB",
  );
  const downsample = kind !== "pdf" || values.downsample !== false;
  const protections = [
    ["preserveText", "selectable text"],
    ["preserveVectors", "vector graphics"],
    ["preserveLinks", "links"],
    ["preserveForms", "forms"],
  ];
  const raster =
    kind === "pdf" &&
    values.rasterize === true &&
    ["custom", "max"].includes(String(values.preset));
  const fileKey = `${downsample}|${file.name}|${file.size}|${file.lastModified}`;
  const [measured, setMeasured] = useState<{
    key: string;
    m: (LevelMeasurement | null)[];
    error?: string;
  }>({ key: "", m: [] });
  const preset = String(values.preset ?? "balanced");
  const quality = Number(values.quality ?? 70);
  const maxDim = Number(values.maxDim ?? 0);
  const qKey = `${fileKey}|${quality}|${maxDim}`;
  const [trial, setTrial] = useState<{
    key: string;
    m: LevelMeasurement;
  } | null>(null);

  useEffect(() => {
    const job = measureLevels(
      kind,
      { name: file.name, bytes, kind },
      downsample ? MEASURED : MEASURED.map((l) => ({ ...l, maxDim: null })),
      (i, m) =>
        setMeasured((s) => {
          const base = s.key === fileKey ? [...s.m] : MEASURED.map(() => null);
          base[i] = m;
          return { key: fileKey, m: base };
        }),
    );
    job.promise.catch((err: { error?: { message?: string } }) => {
      if (err?.error && (err.error as { code?: string }).code === "CANCELLED")
        return;
      setMeasured((s) => ({
        key: fileKey,
        m: s.key === fileKey ? s.m : [],
        error: err?.error?.message ?? "Could not measure this file.",
      }));
    });
    return () => job.cancel();
  }, [kind, file, bytes, fileKey, downsample]);

  useEffect(() => {
    if (preset !== "quality") return;
    let job: ReturnType<typeof measureLevels> | null = null;
    const t = setTimeout(() => {
      job = measureLevels(
        kind,
        { name: file.name, bytes, kind },
        [{ quality, maxDim: downsample && maxDim > 0 ? maxDim : null }],
        (_i, m) => setTrial({ key: qKey, m }),
      );
      job.promise.catch(() => {});
    }, QUALITY_DEBOUNCE_MS);
    return () => {
      clearTimeout(t);
      job?.cancel();
    };
  }, [preset, quality, maxDim, kind, file, bytes, qKey, downsample]);

  const m = measured.key === fileKey ? measured.m : [];
  const busy = m.length < MEASURED.length || m.some((x) => x === null);
  const sizeOf = (i: number) => m[i]?.bytes ?? null;
  const smallest = busy ? null : Math.min(...m.map((x) => x!.bytes));
  // The lossless pass skips images, so count them from whichever pass saw the most.
  const images = m.some((x) => x)
    ? Math.max(...m.map((x) => x?.images ?? 0))
    : null;
  const targetBytes =
    typeof values.targetKB === "number"
      ? Math.round(values.targetKB * 1024)
      : undefined;

  // The estimate for the chosen setting, and whether it is a measurement for exactly it.
  let est: number | null = null;
  let exact = false;
  if (PRESETS.includes(preset as DocPresetName)) {
    est = sizeOf(PRESETS.indexOf(preset as DocPresetName));
    exact = est !== null;
  } else if (preset === "quality") {
    if (trial?.key === qKey) {
      est = trial.m.bytes;
      exact = true;
    }
  } else if (preset === "custom" && targetBytes !== undefined) {
    // The search returns the gentlest setting that fits; the largest measured fit is a floor.
    const fits = m
      .map((x) => x?.bytes ?? Infinity)
      .filter((b) => b <= targetBytes);
    est = fits.length ? Math.max(...fits) : null;
  }
  const unreachable =
    preset === "custom" &&
    targetBytes !== undefined &&
    smallest !== null &&
    smallest > targetBytes;

  return (
    <div className="flex flex-col gap-4" data-testid="doc-compress">
      <div
        role="radiogroup"
        aria-label="Compression"
        className="flex flex-col gap-1.5"
      >
        {PRESETS.map((p, i) => (
          <PresetCard
            key={p}
            id={p}
            checked={preset === p}
            onChoose={() => onChange({ preset: p })}
            title={
              kind === "pdf" && p === "max" ? "Extreme" : PRESET_INFO[p].title
            }
            detail={
              !downsample && p !== "lossless"
                ? "Re-encode without resizing"
                : PRESET_INFO[p].detail
            }
            size={sizeOf(i)}
            original={file.size}
          />
        ))}
        <PresetCard
          id="quality"
          checked={preset === "quality"}
          onChoose={() => onChange({ preset: "quality" })}
          title="Custom image quality"
          detail="Choose the quality and size of embedded images."
          size={null}
          original={file.size}
        />
        <PresetCard
          id="custom"
          checked={preset === "custom"}
          onChoose={() => onChange({ preset: "custom" })}
          title="Target file size"
          detail="Type the largest size you can accept."
          size={null}
          original={file.size}
        />
      </div>

      {kind === "pdf" && (
        <details className="rounded-xl border border-line p-3 text-sm">
          <summary className="cursor-pointer font-semibold">
            Advanced preservation settings
          </summary>
          <p className="my-2">
            Page dimensions are preserved. Requiring any feature below prevents
            rasterization.
          </p>
          {preset !== "lossless" && (
            <label className="block">
              <input
                type="checkbox"
                checked={downsample}
                onChange={(e) => onChange({ downsample: e.target.checked })}
              />{" "}
              Allow image downsampling
            </label>
          )}
          {["max", "custom"].includes(preset) && (
            <>
              {protections.map(([key, label]) => (
                <label className="block" key={key}>
                  <input
                    type="checkbox"
                    checked={values[key] === true}
                    onChange={(e) =>
                      onChange({ [key]: e.target.checked, rasterize: false })
                    }
                  />{" "}
                  Require {label}
                </label>
              ))}
              <p className="my-2">
                Rasterization removes selectable text, vectors, links, forms,
                annotations and accessibility. Check small print before using
                the result.
              </p>
              <label>
                <input
                  data-testid="allow-raster"
                  type="checkbox"
                  disabled={protections.some(([key]) => values[key] === true)}
                  checked={raster}
                  onChange={(e) => onChange({ rasterize: e.target.checked })}
                />{" "}
                Allow page rasterization
              </label>
              {raster && (
                <>
                  <label className="block">
                    <input
                      type="checkbox"
                      checked={values.grayscale === true}
                      onChange={(e) =>
                        onChange({ grayscale: e.target.checked })
                      }
                    />{" "}
                    Convert raster pages to grayscale
                  </label>
                  <RangeRow
                    label="Starting resolution"
                    min={60}
                    max={200}
                    display={String(values.dpi ?? 144) + " DPI"}
                    value={Number(values.dpi ?? 144)}
                    onChange={(dpi) => onChange({ dpi })}
                    testId="pdf-dpi"
                  />
                  <p>
                    Tries lower resolutions down to 60 DPI. Raster sizes are
                    measured during export.
                  </p>
                </>
              )}
            </>
          )}
        </details>
      )}
      {preset === "quality" && (
        <div className="flex flex-col gap-3 rounded-xl border border-line p-3.5">
          <RangeRow
            label="Image quality"
            value={quality}
            min={1}
            max={100}
            display={`${quality}%`}
            onChange={(v) => onChange({ quality: v })}
            testId="doc-quality"
          />
          <RangeRow
            label="Largest image side"
            value={maxDim === 0 ? 4000 : Math.min(4000, maxDim)}
            min={400}
            max={4000}
            display={maxDim === 0 ? "Keep size" : `${maxDim} px`}
            onChange={(v) => onChange({ maxDim: v >= 4000 ? 0 : v })}
            testId="doc-maxdim"
          />
          <p className="text-xs leading-relaxed text-muted">
            Quality applies to supported embedded images. Masked PDF images stay
            intact.
          </p>
        </div>
      )}

      {preset === "custom" && (
        <CompressionEffort values={values} change={onChange} />
      )}
      {preset === "custom" && (
        <TargetSizeInput
          bytes={targetBytes}
          onBytes={(b) =>
            onChange({ targetKB: b === undefined ? undefined : b / 1024 })
          }
          unit={unit}
          onUnit={setUnit}
          originalBytes={file.size}
          minBytes={kind === "pdf" ? null : smallest}
          invalid={errorField === "targetKB"}
          help={
            <p className="text-xs leading-relaxed text-muted">
              {smallest !== null ? (
                <span data-testid="min-achievable">
                  Smallest measured result while keeping the{" "}
                  {kind === "pdf" ? "PDF's text and vectors" : "file editable"}:{" "}
                  {formatBytes(smallest)} across tested settings.
                </span>
              ) : (
                "Measuring trial files…"
              )}
            </p>
          }
        />
      )}

      <SizeEstimate
        original={file.size}
        estimate={unreachable ? null : est}
        label={
          raster
            ? "Text-preserving trial"
            : preset === "custom"
              ? "Expected result"
              : "Result"
        }
        kind={exact ? "exact" : "estimate"}
        busy={preset === "quality" ? trial?.key !== qKey : busy && est === null}
        pendingText={unreachable ? "Above target in trials" : "Measuring…"}
        detail={
          <>
            {preset === "custom" && est !== null && !unreachable
              ? "A measured trial fits. The full search may choose a higher quality. "
              : ""}
            {!busy && images === 0
              ? kind === "pdf"
                ? "No eligible embedded image found in these trials. "
                : "No eligible image found. "
              : ""}
            {raster
              ? "These trials preserve text. Rasterization is enabled for export."
              : WHAT[kind]}
          </>
        }
      />

      {unreachable && kind === "pdf" && (
        <p className="text-sm">
          The smallest text-preserving trial exceeds your target. Export to try
          the full search, increase the target or allow rasterization under
          Advanced settings.
        </p>
      )}
      {unreachable && kind !== "pdf" && (
        <TargetWarning
          target={targetBytes!}
          smallest={smallest!}
          detail={"while keeping the file editable"}
          resizing={false}
          actions={[
            {
              label: `Use the smallest (${formatBytes(smallest!)})`,
              run: () =>
                onChange({ targetKB: Math.ceil((smallest! * 1.01) / 1024) }),
            },
          ]}
        />
      )}

      {measured.key === fileKey && measured.error && (
        <p className="text-xs text-bad">{measured.error}</p>
      )}
    </div>
  );
}

function PresetCard({
  id,
  checked,
  onChoose,
  title,
  detail,
  size,
  original,
}: {
  id: string;
  checked: boolean;
  onChoose(): void;
  title: string;
  detail: string;
  size: number | null;
  original: number;
}) {
  const known = PRESETS.includes(id as DocPresetName);
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ember ${checked ? "border-ember bg-ember-soft" : "border-line hover:border-line-strong"}`}
    >
      <input
        type="radio"
        name="doc-compress-preset"
        checked={checked}
        onChange={onChoose}
        data-testid={`doc-preset-${id}`}
        className="mt-1 accent-[var(--ember)]"
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-ink">{title}</span>
          {known && (
            <span
              className="shrink-0 font-mono text-xs tabular-nums text-ink-soft"
              data-testid={`doc-preset-size-${id}`}
              data-bytes={size ?? ""}
            >
              {size === null
                ? "measuring…"
                : `${formatBytes(size)} · ${reduction(original, size)}%`}
            </span>
          )}
        </span>
        <span className="block text-xs leading-relaxed text-muted">
          {detail}
        </span>
      </span>
    </label>
  );
}
