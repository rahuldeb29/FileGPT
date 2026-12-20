import { z } from "zod";

export const placement = z.enum([
  "top left",
  "top right",
  "center",
  "bottom left",
  "bottom right",
  "below heading",
  "above footer",
  "auto",
]);
export type Placement = z.infer<typeof placement>;
export const imageStep = z.strictObject({
  op: z.literal("place"),
  image: z.union([
    z.number().int().positive(),
    z.string().startsWith("@"),
    z.enum(["other", "last", "current", "single"]),
  ]),
  pageSize: z.enum(["document", "image"]).optional(),
  margin: z.number().min(0).max(720).optional(),
  relative: z.enum(["before", "after"]).optional(),
  page: z.union([z.number().int().positive(), z.literal("last")]).optional(),
  mode: z.enum([
    "insert",
    "new",
    "move",
    "smaller",
    "larger",
    "left",
    "right",
    "delete",
    "rotate",
  ]),
  anchor: placement.optional(),
  width: z.number().positive().max(14400).optional(),
  height: z.number().positive().max(14400).optional(),
});
export type ImageStep = z.infer<typeof imageStep>;
