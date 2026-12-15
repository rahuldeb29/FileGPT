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
  page: z.number().int().positive().optional(),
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

export function imageInstruction(
  raw: string,
  continued: boolean,
): ImageStep | undefined {
  let s = raw
    .replace(/\bbeginning (left|right)\b/g, "top $1")
    .replace(/\b(\d+)(?:st|nd|rd|th)\b/g, "$1");
  const verb = s.match(
    /^(add|insert|put|place|move|make|remove|resize|rotate|attach|position) /,
  )?.[1];
  if (!verb && !continued) return;
  if (verb) s = s.slice(verb.length + 1);
  const source = s.match(
    /^(?:(\d+|other|last|that|this|a|an) )?(?:image|photo|picture|logo)(?: (\d+))?(?= |$)|^(it|other|@"[^"]+"|@[^ ]+)(?= |$)/,
  );
  if (!source) return;
  const ref = source[1] || source[2] || source[3] || "single";
  const image: ImageStep["image"] = ref.startsWith("@")
    ? (ref.replace(/^@"(.*)"$/, "@$1") as `@${string}`)
    : /^\d+$/.test(ref)
      ? Number(ref)
      : ref === "other" || ref === "last"
        ? ref
        : ["that", "it", "this"].includes(ref)
          ? "current"
          : "single";
  s = s.slice(source[0].length).trim();
  if (
    !s.includes("page") &&
    ["it", "that", "this"].includes(ref) &&
    !continued &&
    !/smaller|below|larger|left|right|center|rotate/.test(s)
  )
    return;
  if (/\bafter\b/.test(s))
    throw Error(
      "Should the image go on an existing page or as a new page? Use “on page” or “as page”.",
    );
  const anchor = s.match(
    /\b(top left|top right|bottom left|bottom right|above footer|below heading|center|centre|available blank region)\b/,
  )?.[1];
  const dim = s.match(
    /\b(\d+)(?:\s*(?:x|×|by)\s*(\d+))? *(px|pt|points?)(?: wide)?\b/,
  );
  if (continued) s = s.replace(/^(on|to|onto) (\d+)$/, "$1 page $2");
  const dest = s.match(/\b(?:page (\d+)|(\d+) page)\b/);
  const page = dest ? Number(dest[1] || dest[2]) : undefined;
  const mode: ImageStep["mode"] =
    verb === "remove"
      ? "delete"
      : verb === "rotate"
        ? "rotate"
        : /\b(smaller|below)\b/.test(s.replace("below heading", ""))
          ? "smaller"
          : /\blarger\b/.test(s)
            ? "larger"
            : !anchor && /\b(left|right)\b/.test(s)
              ? s.includes("left")
                ? "left"
                : "right"
              : /\bas\b/.test(s)
                ? "new"
                : verb === "move" ||
                    verb === "resize" ||
                    verb === "position" ||
                    verb === "make" ||
                    image === "current"
                  ? "move"
                  : "insert";
  const rest = s
    .replace(dest?.[0] ?? "", "")
    .replace(anchor ?? "", "")
    .replace(dim?.[0] ?? "", "")
    .replace(
      /\b(on|onto|to|of|pdf|in|into|at|as|a|new|existing|slightly|below|smaller|larger|left|right|corner|it|wide|and|put|near)\b/g,
      "",
    )
    .trim();
  if (
    rest ||
    (!page && mode === "insert") ||
    (!page && mode === "new") ||
    (!page && mode === "move" && !anchor && !dim)
  )
    throw Error(
      "Specify the image and its destination, for example “first image on page 2” with an optional corner.",
    );
  const scale = dim?.[3] === "px" ? 0.75 : 1;
  return imageStep.parse({
    op: "place",
    image,
    mode,
    ...(page !== undefined ? { page } : {}),
    ...(anchor
      ? {
          anchor:
            anchor === "centre"
              ? "center"
              : anchor === "available blank region"
                ? "auto"
                : anchor,
        }
      : {}),
    ...(dim
      ? {
          width: +dim[1] * scale,
          ...(dim[2] ? { height: +dim[2] * scale } : {}),
        }
      : {}),
  });
}
