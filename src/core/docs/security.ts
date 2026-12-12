import { z } from "zod";
const password = z
  .string()
  .min(1, "Enter a password.")
  .refine(
    (s) =>
      !/^[-@]|[\r\n]/.test(s) &&
      !s.includes(String.fromCharCode(0)) &&
      new TextEncoder().encode(s).length <= 127,
    "Use up to 127 bytes, without line breaks or a leading @ or -.",
  );
export const protect = z
  .strictObject({
    password,
    confirm: z.string().optional(),
    owner: password.optional(),
    print: z.boolean().default(true),
    copy: z.boolean().default(true),
    modify: z.boolean().default(true),
  })
  .refine(
    (p) => p.confirm === undefined || p.password === p.confirm,
    "Passwords must match.",
  )
  .refine((p) => p.owner !== p.password, "Use a different owner password.");
export const unlock = z.strictObject({ password });
