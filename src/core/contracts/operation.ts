import type { z } from "zod";
import type { ImageFormat } from "./file";

export const OPERATION_IDS = [
  "convert-jpeg",
  "convert-png",
  "convert-webp",
  "resize",
  "compress-target",
] as const;
export type OperationId = (typeof OPERATION_IDS)[number];

export type OperationCategory = "convert" | "resize" | "compress";

/** UI hints for one parameter. Validation itself is always done by the zod schema. */
export type FieldSpec =
  | {
      readonly kind: "number";
      readonly name: string;
      readonly label: string;
      readonly min: number;
      readonly max: number;
      readonly step?: number;
      readonly unit?: string;
      readonly optional?: boolean;
      readonly help?: string;
      readonly showWhen?: FieldCondition;
    }
  | {
      readonly kind: "range";
      readonly name: string;
      readonly label: string;
      readonly min: number;
      readonly max: number;
      readonly step?: number;
      readonly help?: string;
      readonly showWhen?: FieldCondition;
    }
  | {
      readonly kind: "select";
      readonly name: string;
      readonly label: string;
      readonly options: readonly {
        readonly value: string;
        readonly label: string;
      }[];
      readonly help?: string;
      readonly showWhen?: FieldCondition;
    }
  | {
      readonly kind: "toggle";
      readonly name: string;
      readonly label: string;
      readonly help?: string;
      readonly showWhen?: FieldCondition;
    }
  | {
      readonly kind: "text";
      readonly name: string;
      readonly label: string;
      readonly placeholder?: string;
      readonly multiline?: boolean;
      readonly optional?: boolean;
      readonly help?: string;
      readonly showWhen?: FieldCondition;
    }
  | {
      readonly kind: "color";
      readonly name: string;
      readonly label: string;
      readonly help?: string;
      readonly showWhen?: FieldCondition;
    };

/** Show a field only when another param has one of the given values. */
export interface FieldCondition {
  readonly field: string;
  readonly in: readonly (string | boolean)[];
}

/**
 * Declarative description of an operation. Lives in core (DOM-free) so the UI and the
 * worker share it; the worker pairs each id with a runner that does the pixel work.
 */
export interface OperationDefinition<S extends z.ZodType = z.ZodType> {
  readonly id: OperationId;
  readonly label: string;
  readonly tagline: string;
  readonly category: OperationCategory;
  readonly accepts: readonly ImageFormat[];
  readonly params: S;
  readonly fields: readonly FieldSpec[];
  /** Output format for a given input and (already parsed) params. */
  outputFormat(input: ImageFormat, params: z.output<S>): ImageFormat;
}
