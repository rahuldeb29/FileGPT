/** Messages between the page and the image estimate worker (src/worker/estimate.worker.ts). */
import type { CurvePoint } from "@/core/compress/estimate";
import type { ImageFormat } from "@/core/contracts/file";

export interface EncodeSettings {
  readonly effort?: import("@/core/compress/targetSize").Effort;
  readonly output: ImageFormat;
  /** Output resolution as a fraction of the original (0..1]. */
  readonly scale: number;
  readonly quality: number;
  readonly background: string;
  /**
   * Target mode: find the highest quality ≥ minQuality whose output fits `bytes`, starting
   * from `quality` (the curve's guess). The probe reports the quality it settled on.
   */
  readonly target?: { readonly bytes: number; readonly minQuality: number };
}

export type EstimateRequest =
  | {
      type: "load";
      id: number;
      key: string;
      bytes: ArrayBuffer;
      format: ImageFormat;
    }
  | { type: "curve"; id: number; key: string; settings: EncodeSettings }
  | { type: "probe"; id: number; key: string; settings: EncodeSettings };

export interface CurveResult {
  readonly points: CurvePoint[];
  /** True when every point is the exact size of a whole-image encode. */
  readonly exact: boolean;
  readonly width: number;
  readonly height: number;
}

export interface ProbeResult {
  readonly bytes: number;
  readonly exact: boolean;
  readonly width: number;
  readonly height: number;
  readonly quality: number;
  readonly preview: { before: ArrayBuffer; after: ArrayBuffer; mime: string };
}

export type EstimateResponse =
  | {
      type: "loaded";
      id: number;
      width: number;
      height: number;
      hasAlpha: boolean;
    }
  | ({ type: "curve"; id: number } & CurveResult)
  | ({ type: "probe"; id: number } & ProbeResult)
  | { type: "skipped"; id: number }
  | { type: "error"; id: number; message: string };
