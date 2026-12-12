import { z } from "zod";

// Only plain file names inside the directory granted at launch.
export const fileName = z
  .string()
  .min(1)
  .max(180)
  .regex(/^[\p{L}\p{N}_-][\p{L}\p{N}_. ()-]*$/u)
  .refine(
    (name) =>
      !/[ .]$/.test(name) &&
      !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name),
  );
