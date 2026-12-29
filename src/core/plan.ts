/**
 * The typed workflow every instruction becomes. Nothing runs that this schema does not describe:
 * a step names an operation, its settings and, through `on`, the files it uses. Steps without
 * `on` use every file that is current at that point, so later steps receive earlier results.
 */
import { z } from "zod";
import { imageStep } from "./composition";

/** 1-based. -2 is the second to last. */
export const position = z.union([
  z.number().int().positive(),
  z.literal("last"),
  z.number().int().min(-5000).max(-2),
]);
export type Position = z.infer<typeof position>;
const range = z.tuple([position, position]);

export const COMPRESS_LEVELS = ["lossless", "light", "auto", "strong"] as const;
export type CompressName = (typeof COMPRESS_LEVELS)[number];

const on = { on: z.array(z.string().min(1)).min(1).max(1000).optional() };
const source = position.or(z.string().startsWith("@")).optional();

const step = z.discriminatedUnion("op", [
  imageStep.extend(on),
  z.strictObject({
    op: z.literal("slideImage"),
    slide: z.number().int().positive().max(5000),
    ...on,
  }),
  z.strictObject({
    op: z.literal("extract"),
    pages: z.string().regex(/^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/),
    ...on,
  }),
  /** Keep only these pages or slides, in this order. */
  z.strictObject({
    op: z.literal("retain"),
    ranges: z.array(range).min(1).max(5000),
    ...on,
  }),
  z.strictObject({
    op: z.literal("trim"),
    edge: z.enum(["first", "last"]),
    count: z.number().int().positive().max(10000),
    ...on,
  }),
  /** Fails the plan if another step would move or delete this position. */
  z.strictObject({ op: z.literal("keep"), at: position, ...on }),
  z.strictObject({
    op: z.enum(["swap", "alternate"]),
    a: position,
    b: position,
    ...on,
  }),
  z.strictObject({
    op: z.literal("copy"),
    from: position,
    to: position,
    ...on,
  }),
  z.strictObject({
    op: z.enum([
      "undo",
      "redo",
      "reverse",
      "merge",
      "metadata",
      "zip",
      "background",
      "word",
      "scanWord",
      "imagesPdf",
      "pdf",
    ]),
    ...on,
  }),
  z.strictObject({
    op: z.literal("move"),
    sequential: z.boolean().optional(),
    from: position.or(z.literal("selected")),
    /** Moves from..until as one block. */
    until: position.optional(),
    source,
    to: position,
    ...on,
  }),
  z.strictObject({
    op: z.literal("remove"),
    sequential: z.boolean().optional(),
    source,
    start: position.or(z.literal("selected")),
    end: position.optional(),
    ...on,
  }),
  /**
   * Pages or slides known by what is on them. Which ones they are is read from the file when the
   * step runs. Without `to` they are removed.
   */
  z.strictObject({
    op: z.literal("found"),
    find: z.enum(["blank", "duplicate", "titled"]),
    title: z.string().min(1).max(120).optional(),
    as: z.enum(["to", "before", "after"]).optional(),
    to: position.optional(),
    ...on,
  }),
  z.strictObject({
    op: z.literal("blank"),
    count: z.number().int().min(1).max(50).default(1),
    /** 0 puts it first. */
    after: position.or(z.literal(0)),
    ...on,
  }),
  z.strictObject({
    op: z.literal("compress"),
    preserveResolution: z.literal(true).optional(),
    targetKB: z.number().positive().max(512000).optional(),
    level: z.enum(COMPRESS_LEVELS).optional(),
    ...on,
  }),
  z.strictObject({
    op: z.literal("resize"),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    ...on,
  }),
  z.strictObject({
    op: z.literal("convert"),
    format: z.string().regex(/^[a-z0-9]{2,5}$/),
    /** One file per page for documents turned into pictures. */
    pages: z
      .string()
      .regex(/^[\d,-]+$/)
      .optional(),
    ...on,
  }),
  /** Any registered document operation, checked against that operation's own schema. */
  z.strictObject({
    op: z.literal("tool"),
    id: z.string().min(1).max(64),
    params: z.record(z.string(), z.unknown()),
    ...on,
  }),
]);

export const MAX_STEPS = 64;
export const planSchema = z.array(step).min(1).max(MAX_STEPS);
export type Plan = z.infer<typeof planSchema>;
export type Step = Plan[number];

/** Steps the page and slide organizer understands. */
const REARRANGE = new Set<Step["op"]>([
  "retain",
  "trim",
  "keep",
  "swap",
  "alternate",
  "copy",
  "reverse",
  "move",
  "remove",
  "blank",
]);
export const rearranges = (step: Step) => REARRANGE.has(step.op);

/** Zero-based index of a position in a list of `size`. */
export function indexOf(n: Position, size: number) {
  const i = n === "last" ? size - 1 : n < 0 ? size + n : n - 1;
  if (i < 0 || i >= size) throw Error("That position is outside the document.");
  return i;
}
