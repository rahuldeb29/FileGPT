"use client";

import { useEffect, useState } from "react";
import {
  DOC_PRESETS,
  DOC_STRONGEST,
  PDF_STRONGEST,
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
  TargetSizeInput,
} from "./CompressionWorkspace";

export const COMPRESSIBLE: readonly UKind[] = ["pdf", "pptx", "docx", "xlsx"];

const PRESET_INFO: Record<DocPresetName, { title: string; detail: string }> = {
  lossless: {
    title: "Lossless",
    detail: "Keep every image at its original quality.",
  },
  high: { title: "High quality", detail: "Keep fine detail for printing." },
  balanced: {
    title: "Balanced",
    detail: "Clear images for everyday sharing.",
  },
  max: {
    title: "Smallest file",
    detail: "Softer images for a smaller copy.",
  },
};
const PRESETS = Object.keys(DOC_PRESETS) as DocPresetName[];
/** The four presets, then the strongest step of the target search. */
const levelsFor = (kind: CompressibleKind): CompressLevel[] => [
  ...PRESETS.map((p) => DOC_PRESETS[p]),
  kind === "pdf" ? PDF_STRONGEST : DOC_STRONGEST,
];
const STRONGEST = PRESETS.length;
const QUALITY_DEBOUNCE_MS = 450;

const WHAT: Record<CompressibleKind, string> = {
  pdf: "Text, links and forms stay intact.",
  pptx: "Slides and speaker notes stay editable.",
  docx: "Text, tables and formatting stay editable.",
  xlsx: "Values, formulas and every sheet are kept.",
};

/**
 * Compression settings for PDF, PowerPoint, Word and Excel. Every size shown is a real trial
 * run of the compressor in a worker. Only the chosen setting is measured, and its result is kept,
 * so opening a large file doesn't compress it five times.
 */
export function DocCompressPanel({
  kind,
  file,
  bytes,
  values,
  onChange,
  errorField,
  reviewSettings,
}: {
  kind: CompressibleKind;
  file: File;
  bytes: Uint8Array;
  values: ParamValues;
  onChange(patch: ParamValues): void;
  errorField?: string | undefined;
  reviewSettings?: boolean;
}) {
  const [unit, setUnit] = useState<SizeUnit>(
    (
      typeof values.targetKB === "number"
        ? values.targetKB >= 1024 &&
          Number.isInteger((values.targetKB * 100) / 1024)
        : file.size > 3 * 1024 * 1024
    )
      ? "MB"
      : "KB",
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
  const wanted =
    preset === "custom" ? STRONGEST : PRESETS.indexOf(preset as DocPresetName);
  const known = measured.key === fileKey && !!measured.m[wanted];
  const [trial, setTrial] = useState<{
    key: string;
    m?: LevelMeasurement;
    error?: string;
  } | null>(null);

  useEffect(() => {
    if (wanted < 0 || known) return;
    const level = levelsFor(kind)[wanted]!;
    const job = measureLevels(
      kind,
      { name: file.name, bytes, kind },
      [downsample ? level : { ...level, maxDim: null }],
      (_, m) =>
        setMeasured((s) => {
          const base =
            s.key === fileKey ? [...s.m] : levelsFor(kind).map(() => null);
          base[wanted] = m;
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
  }, [kind, file, bytes, fileKey, downsample, wanted, known]);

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
      job.promise.catch((err) => {
        if (err?.error?.code === "CANCELLED") return;
        setTrial({
          key: qKey,
          error:
            err?.error?.message ??
            "Could not measure this quality. Try another setting.",
        });
      });
    }, QUALITY_DEBOUNCE_MS);
    return () => {
      clearTimeout(t);
      job?.cancel();
    };
  }, [preset, quality, maxDim, kind, file, bytes, qKey, downsample]);

  const m = measured.key === fileKey ? measured.m : [];
  const busy = wanted >= 0 && !known;
  const sizeOf = (i: number) => m[i]?.bytes ?? null;
  const smallest = m[STRONGEST]
    ? Math.min(...m.flatMap((x) => (x ? [x.bytes] : [])))
    : null;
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
    if (trial?.key === qKey && trial.m) {
      est = trial.m.bytes;
      exact = true;
    }
  } else if (preset === "custom" && targetBytes !== undefined) {
    // Show only a real trial size. A search may find a better fit.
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

  const trialError =
    preset === "quality"
      ? trial?.key === qKey && trial.error
      : measured.key === fileKey && measured.error;
  const waiting =
    preset === "quality" ? trial?.key !== qKey : busy && est === null;
  const choose = (id: string) =>
    onChange({
      preset: id,
      // Opt-in belongs only to this selection. A switch must never re-enable flattening.
      ...(kind === "pdf" && { rasterize: false, grayscale: false }),
    });
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="doc-compress">
      <div
        role="radiogroup"
        aria-label="Compression"
        className="flex flex-col gap-2"
      >
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted">
          <span>Image quality</span>
          <span>Size</span>
        </div>
        {(["high", "balanced", "max"] as const).map((p) => {
          const measuredSize = sizeOf(PRESETS.indexOf(p));
          return (
            <label
              key={p}
              className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)] ${preset === p ? "border-ember bg-ember-soft" : "border-line hover:border-line-strong hover:bg-paper"}`}
            >
              <input
                type="radio"
                className="size-4 shrink-0 accent-[var(--ember)]"
                name="doc-compress-preset"
                checked={preset === p}
                onChange={() => choose(p)}
                data-testid={`doc-preset-${p}`}
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <span className="text-sm font-semibold text-ink">
                    {PRESET_INFO[p].title}
                  </span>
                  <span
                    data-testid={`doc-preset-size-${p}`}
                    data-bytes={measuredSize ?? ""}
                    className="text-xs font-medium text-ink-soft tabular-nums"
                  >
                    {measuredSize !== null && formatBytes(measuredSize)}
                  </span>
                </span>
                <span className="block text-[13px] leading-snug text-muted">
                  {PRESET_INFO[p].detail}
                </span>
              </span>
            </label>
          );
        })}
        <div className="grid grid-cols-[1.1fr_.9fr_1.3fr] gap-1 rounded-xl bg-paper p-1">
          {(
            [
              ["custom", "Set target"],
              ["lossless", "Lossless"],
              ["quality", "Custom quality"],
            ] as const
          ).map(([id, title]) => (
            <label
              key={id}
              className={`relative flex min-h-10 cursor-pointer items-center justify-center rounded-lg px-1 text-center text-[13px] font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)] ${preset === id ? "bg-surface text-ember-text shadow-card" : "text-ink-soft hover:bg-surface"}`}
            >
              <input
                type="radio"
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                name="doc-compress-preset"
                data-testid={`doc-preset-${id}`}
                checked={preset === id}
                onChange={() => choose(id)}
              />
              {preset === id && (
                <span aria-hidden className="mr-1">
                  ✓
                </span>
              )}
              {title}
            </label>
          ))}
        </div>
      </div>
      {preset === "quality" && (
        <div className="flex flex-col gap-3 py-1">
          <RangeRow
            label="Image quality"
            value={quality}
            min={1}
            max={100}
            display={`${quality}%`}
            onChange={(v) => onChange({ quality: v })}
            testId="doc-quality"
          />
          {downsample && (
            <RangeRow
              label="Largest image side"
              value={maxDim === 0 ? 4000 : Math.min(4000, maxDim)}
              min={400}
              max={4000}
              display={maxDim === 0 ? "Keep size" : `${maxDim} px`}
              onChange={(v) => onChange({ maxDim: v >= 4000 ? 0 : v })}
              testId="doc-maxdim"
            />
          )}
          <p className="text-xs leading-relaxed text-muted">
            Quality applies only to supported embedded images.
          </p>
        </div>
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
            smallest !== null && (
              <p
                data-testid="min-achievable"
                className="text-[13px] text-muted"
              >
                Smallest {kind === "pdf" ? "text-preserving" : "editable"}{" "}
                version: {formatBytes(smallest)}.
              </p>
            )
          }
        />
      )}
      {unreachable && (
        <div
          className="rounded-lg bg-warn-soft px-3 py-2 text-[13px] leading-relaxed text-warn"
          role="status"
        >
          The smallest version that keeps the text is larger than this. Run the
          full search, or raise the limit.
          <button
            type="button"
            className="block min-h-9 font-semibold underline"
            onClick={() => {
              setUnit("KB");
              onChange({ targetKB: Math.ceil(smallest / 1024) });
            }}
          >
            Try {Math.ceil(smallest / 1024)} KB
          </button>
        </div>
      )}
      <div
        className="text-[13px] text-muted"
        data-testid="size-estimate"
        role="status"
      >
        {trialError ? (
          <p className="text-bad">{trialError}</p>
        ) : est !== null ? (
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span>
              <span data-testid="estimate-kind" className="capitalize">
                {exact ? "result size" : "fits at"}
              </span>
              {" · "}
              <span
                className="font-medium text-ink tabular-nums"
                data-testid="estimated-size"
                data-bytes={est}
              >
                {formatBytes(est)}
              </span>
            </span>
            <span
              className="font-medium text-ink-soft tabular-nums"
              data-testid="estimated-reduction"
            >
              {est < file.size
                ? reduction(file.size, est) + "% smaller"
                : "No reduction"}
            </span>
          </div>
        ) : (
          waiting && <p>Checking the size of this setting…</p>
        )}
        <p className={raster ? "font-medium text-warn" : "mt-1"}>
          {raster ? (
            "Trials preserve text. Export may turn pages into images and remove text, links and forms."
          ) : (
            <>
              {preset === "lossless" && PRESET_INFO.lossless.detail + " "}
              {!busy && images === 0 && "No supported images found. "}
              {!downsample &&
                preset !== "lossless" &&
                "Image dimensions are kept. "}
              {WHAT[kind]}
            </>
          )}
        </p>
      </div>
      {(preset === "custom" || (kind === "pdf" && preset !== "lossless")) && (
        <details
          open={reviewSettings}
          className="border-t border-line text-sm text-ink-soft"
        >
          <summary className="cursor-pointer py-3 font-medium text-ink">
            {kind === "pdf"
              ? "Advanced preservation settings"
              : "Advanced settings"}
          </summary>
          {preset === "custom" && (
            <div className="mb-3">
              <p className="mb-1 text-xs font-medium text-muted">
                Search effort
              </p>
              <CompressionEffort values={values} change={onChange} />
              <p className="mt-1 text-xs text-muted">
                Maximum spends more time refining quality within the limit.
              </p>
            </div>
          )}
          {kind === "pdf" && (
            <label className="flex min-h-10 cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-[var(--ember)]"
                checked={downsample}
                onChange={(e) => onChange({ downsample: e.target.checked })}
              />
              Allow image downsampling
            </label>
          )}
          {kind === "pdf" && ["max", "custom"].includes(preset) && (
            <>
              <p className="my-2 text-xs text-muted">
                Requiring any feature below prevents page rasterization.
              </p>
              {protections.map(([key, label]) => (
                <label
                  className="flex min-h-10 cursor-pointer items-center gap-2"
                  key={key}
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--ember)]"
                    checked={values[key] === true}
                    onChange={(e) =>
                      onChange({ [key]: e.target.checked, rasterize: false })
                    }
                  />
                  Require {label}
                </label>
              ))}
              <p className="mt-2 rounded-lg bg-warn-soft p-3 text-xs leading-relaxed text-warn">
                Rasterization removes selectable text, vectors, links, forms,
                annotations and accessibility. Check small print before using
                the result.
              </p>
              <label className="flex min-h-10 items-center gap-2 font-semibold">
                <input
                  data-testid="allow-raster"
                  type="checkbox"
                  className="size-4 accent-[var(--ember)]"
                  disabled={protections.some(([key]) => values[key] === true)}
                  checked={raster}
                  onChange={(e) => onChange({ rasterize: e.target.checked })}
                />
                Allow page rasterization
              </label>
              {raster && (
                <>
                  <label className="flex min-h-10 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--ember)]"
                      checked={values.grayscale === true}
                      onChange={(e) =>
                        onChange({ grayscale: e.target.checked })
                      }
                    />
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
                  <p>Tests resolutions down to 60 DPI during export.</p>
                </>
              )}
            </>
          )}
        </details>
      )}
    </div>
  );
}
