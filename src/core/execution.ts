import { z } from "zod";
export function executionSchema(ids: string[]) {
  const step = z.strictObject({
    id: z.enum(ids),
    params: z.record(z.string(), z.unknown()).default({}),
  });
  return { step, steps: z.array(step).min(1).max(8) };
}
