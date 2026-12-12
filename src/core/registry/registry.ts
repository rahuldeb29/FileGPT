import type { ImageFormat } from "../contracts/file";
import { jobError, type JobError } from "../contracts/job";
import type { OperationDefinition, OperationId } from "../contracts/operation";
import { BUILT_IN_OPERATIONS } from "./operations";

/**
 * The operation registry: the single place that lists what FileForge can do.
 * UI tool cards, parameter forms and worker dispatch are all derived from it.
 */
export class OperationRegistry {
  private readonly ops = new Map<OperationId, OperationDefinition>();

  register(def: OperationDefinition): this {
    if (this.ops.has(def.id))
      throw new Error(`Operation "${def.id}" is already registered`);
    this.ops.set(def.id, def);
    return this;
  }

  get(id: string): OperationDefinition | undefined {
    return this.ops.get(id as OperationId);
  }

  list(): readonly OperationDefinition[] {
    return [...this.ops.values()];
  }

  /** Operations that accept a given input format. */
  forFormat(format: ImageFormat): readonly OperationDefinition[] {
    return this.list().filter((op) => op.accepts.includes(format));
  }

  /** Parse params for an operation. Returns typed params or an INVALID_PARAMS error. */
  parseParams(
    id: string,
    input: ImageFormat,
    raw: unknown,
  ):
    | {
        ok: true;
        op: OperationDefinition;
        params: unknown;
        output: ImageFormat;
      }
    | { ok: false; error: JobError } {
    const op = this.get(id);
    if (!op)
      return {
        ok: false,
        error: jobError("UNKNOWN_OPERATION", `Unknown operation "${id}".`),
      };
    if (!op.accepts.includes(input)) {
      return {
        ok: false,
        error: jobError(
          "OPERATION_NOT_APPLICABLE",
          `${op.label} can't process ${input.toUpperCase()} files.`,
        ),
      };
    }
    const parsed = op.params.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      const field = first?.path.join(".") || "params";
      return {
        ok: false,
        error: jobError(
          "INVALID_PARAMS",
          first ? first.message : "Invalid settings.",
          { field },
        ),
      };
    }
    return {
      ok: true,
      op,
      params: parsed.data,
      output: op.outputFormat(input, parsed.data),
    };
  }
}

export function createDefaultRegistry(): OperationRegistry {
  const r = new OperationRegistry();
  for (const op of BUILT_IN_OPERATIONS)
    r.register(op as unknown as OperationDefinition);
  return r;
}

/** Shared default instance used by the app and the worker. */
export const registry = createDefaultRegistry();
