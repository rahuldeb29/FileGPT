import { z } from "zod";
export const sheetPrint = z.object({
  sheet: z.string().max(100).default(""),
  range: z
    .string()
    .regex(
      /^(?:[a-z]{1,3}[1-9]\d{0,5}:[a-z]{1,3}[1-9]\d{0,5})?$/i,
      "Use a range like A1:G30",
    )
    .default(""),
  orientation: z.enum(["portrait", "landscape"]).default("portrait"),
  paper: z.enum(["A4", "Letter"]).default("A4"),
  margin: z.coerce.number().min(10).max(100).default(32),
  fit: z.enum(["width", "page"]).default("width"),
  repeat: z.boolean().default(false),
});
export type SheetPrint = z.infer<typeof sheetPrint>;
