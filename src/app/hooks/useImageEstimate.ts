"use client";

import { useEffect, useRef, useState } from "react";
import { qualityForTarget } from "@/core/compress/estimate";
import type { ImageFormat } from "@/core/contracts/file";
import { ImageEstimator } from "@/lib/estimateClient";
import type { CurveResult, ProbeResult } from "@/lib/estimateProtocol";

export type EstimateSettings = import("@/lib/estimateProtocol").EncodeSettings;

export type ProbeView = Omit<ProbeResult, "preview"> & {
  readonly beforeUrl: string;
  readonly afterUrl: string;
  /** The settings this probe was measured for. */
  readonly for: string;
};

/** What the user chose. Target mode resolves its quality from the measured curve. */
export interface CompressInput {
  readonly effort?: EstimateSettings["effort"];
  readonly output: ImageFormat;
  readonly scale: number;
  readonly background: string;
  readonly mode: "quality" | "target";
  readonly quality: number;
  readonly targetBytes: number | undefined;
  readonly minQuality: number;
}

export interface ImageEstimate {
  /** The settings the current probe should be measured at (null until resolvable). */
  readonly settings: EstimateSettings | null;
  /** Measured quality → bytes curve for the current format, resolution and background. */
  readonly curve: CurveResult | null;
  /** Latest trial encode at one quality, with a 1:1 crop preview (object URLs). */
  readonly probe: ProbeView | null;
  readonly hasAlpha: boolean | null;
  readonly busy: boolean;
  readonly error: string | null;
}

const CURVE_DEBOUNCE_MS = 200;
const PROBE_DEBOUNCE_MS = 280;

export const curveKey = (s: EstimateSettings) =>
  `${s.output}|${s.scale}|${s.background}|${s.effort}`;
export const probeKey = (s: EstimateSettings) =>
  `${curveKey(s)}|${s.quality}|${s.target?.bytes}|${s.target?.minQuality}`;

/**
 * Live size estimates for the image compressor. Decodes the file once in a worker, then
 * re-measures (debounced) whenever the settings change. Older answers never overwrite newer
 * ones: the worker skips superseded jobs, and each result carries the settings key it was
 * computed for, so the UI can tell a current measurement from a stale one.
 */
export function useImageEstimate(
  file: File | null,
  format: ImageFormat | null,
  input: CompressInput | null,
): ImageEstimate {
  const est = useRef<ImageEstimator | null>(null);
  const [loaded, setLoaded] = useState<{
    key: string;
    hasAlpha: boolean;
  } | null>(null);
  const [curve, setCurve] = useState<{ key: string; r: CurveResult } | null>(
    null,
  );
  const [probe, setProbe] = useState<ProbeView | null>(null);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const fileKey = file ? `${file.name}|${file.size}|${file.lastModified}` : "";

  // One worker per file; disposing it also drops any queued estimate.
  useEffect(() => {
    if (!file || !format) return;
    const e = new ImageEstimator();
    est.current = e;
    let live = true;
    e.load(file, fileKey, format)
      .then((r) => {
        if (live && r) setLoaded({ key: fileKey, hasAlpha: r.hasAlpha });
      })
      .catch((err: Error) => {
        if (live) setError(err.message);
      });
    return () => {
      live = false;
      e.dispose();
      if (est.current === e) est.current = null;
    };
  }, [file, format, fileKey]);

  const ready = loaded?.key === fileKey && input !== null;
  const base: EstimateSettings | null = input
    ? {
        output: input.output,
        effort: input.effort,
        scale: input.scale,
        background: input.background,
        quality: input.quality,
      }
    : null;
  const ck = base ? curveKey(base) : "";
  const curveNow = curve && curve.key === `${fileKey}|${ck}` ? curve.r : null;
  // Quality mode probes the chosen quality; target mode probes the quality the size search is
  // expected to land on (from the measured curve), or the lowest allowed when nothing fits.
  const q = !input
    ? null
    : input.output === "png"
      ? 100
      : input.mode === "quality"
        ? input.quality
        : curveNow
          ? (qualityForTarget(
              curveNow.points,
              input.targetBytes ?? 0,
              input.minQuality,
              95,
            ) ?? input.minQuality)
          : null;
  const settings: EstimateSettings | null =
    base && q !== null && input
      ? {
          ...base,
          quality: q,
          ...(input.mode === "target" &&
          input.output !== "png" &&
          input.targetBytes
            ? {
                target: {
                  bytes: input.targetBytes,
                  minQuality: input.minQuality,
                },
              }
            : {}),
        }
      : null;
  const pk = settings ? probeKey(settings) : "";
  const latest = useRef({ base, settings });
  useEffect(() => {
    latest.current = { base, settings };
  });

  useEffect(() => {
    const s = latest.current.base;
    const e = est.current;
    if (!ready || !s || !e) return;
    let live = true;
    const t = setTimeout(() => {
      setPending((n) => n + 1);
      e.curve(s)
        .then((r) => {
          if (live && r) setCurve({ key: `${fileKey}|${ck}`, r });
        })
        .catch((err: Error) => {
          if (live) setError(err.message);
        })
        .finally(() => setPending((n) => n - 1));
    }, CURVE_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [ready, ck, fileKey]);

  useEffect(() => {
    const s = latest.current.settings;
    const e = est.current;
    if (!ready || !s || !e) return;
    let live = true;
    const t = setTimeout(() => {
      setPending((n) => n + 1);
      e.probe(s)
        .then((r) => {
          if (!live || !r) return;
          const beforeUrl = URL.createObjectURL(
            new Blob([r.preview.before], { type: "image/png" }),
          );
          const afterUrl = URL.createObjectURL(
            new Blob([r.preview.after], { type: r.preview.mime }),
          );
          setProbe((old) => {
            if (old) {
              URL.revokeObjectURL(old.beforeUrl);
              URL.revokeObjectURL(old.afterUrl);
            }
            return {
              bytes: r.bytes,
              exact: r.exact,
              width: r.width,
              height: r.height,
              quality: r.quality,
              beforeUrl,
              afterUrl,
              for: `${fileKey}|${pk}`,
            };
          });
        })
        .catch((err: Error) => {
          if (live) setError(err.message);
        })
        .finally(() => setPending((n) => n - 1));
    }, PROBE_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [ready, pk, fileKey]);

  // Revoke the last preview URLs on unmount.
  const last = useRef(probe);
  useEffect(() => {
    last.current = probe;
  }, [probe]);
  useEffect(
    () => () => {
      if (last.current) {
        URL.revokeObjectURL(last.current.beforeUrl);
        URL.revokeObjectURL(last.current.afterUrl);
      }
    },
    [],
  );

  return {
    settings,
    curve: curveNow,
    probe: probe && probe.for.startsWith(`${fileKey}|`) ? probe : null,
    hasAlpha: loaded?.key === fileKey ? loaded.hasAlpha : null,
    busy: pending > 0 || !ready,
    error,
  };
}
