/**
 * Corrections to the request before this one:
 *
 *   make it 300 instead            the same compression with another limit
 *   not the logo though            the same change without that file
 *   undo only the compression      everything else from that request stays
 *   same thing for page 12         the same change somewhere else
 *
 * A correction starts from the files as they were before that request, so a changed limit never
 * compresses a picture twice and page numbers mean what they meant when they were first typed.
 * Anything that isn't clearly a correction returns null and is read as a new request.
 */
import type { Plan, Position, Step } from "../plan";
import type { Artifact } from "../workflow";
import { FORMATS } from "./lexicon";

export interface Last {
  readonly plan: Plan;
  readonly files: readonly Artifact[];
  /** The files from before this plan can be brought back, so it can be planned again. */
  readonly revisable?: boolean;
}
export type Revision =
  | { do: "undo" }
  | { do: "plan"; plan: Plan; from: "before" | "now" }
  | { do: "ask"; message: string };
/** Finds the files a phrase names, in the workspace as it was before the last request. */
export interface Find {
  only(phrase: string): string[] | null;
  except(phrase: string): string[] | null;
}

const isTool = (s: Step, ...ids: string[]) =>
  s.op === "tool" && ids.includes(s.id);
const turns = (s: Step) =>
  isTool(s, "pdf-rotate") ||
  (s.op === "tool" && s.id === "image-rotate" && s.params.flip === "none");
/** What people call a step once it is done. */
const PARTS: [RegExp, (s: Step) => boolean][] = [
  [
    /^(?:compress(?:ion|ing|ed)?|shrinking|(?:size )?reduction|(?:size )?limit)$/,
    (s) => s.op === "compress",
  ],
  [/^(?:resiz(?:e|ing)|scaling)$/, (s) => s.op === "resize"],
  [/^(?:rotat(?:ion|ing|e))$/, turns],
  [
    /^(?:flip|flipping|mirror|mirroring)$/,
    (s) => isTool(s, "image-rotate") && !turns(s),
  ],
  [/^(?:crop|cropping)$/, (s) => isTool(s, "image-crop")],
  [
    /^(?:conversion|converting)$/,
    (s) => ["convert", "pdf", "word", "scanWord", "imagesPdf"].includes(s.op),
  ],
  [/^(?:merge|merging)$/, (s) => s.op === "merge"],
  [/^(?:watermark|stamp)$/, (s) => isTool(s, "pdf-watermark")],
  [
    /^(?:page numbers?|page numbering|numbering)$/,
    (s) => isTool(s, "pdf-page-numbers"),
  ],
  [/^(?:password|protection|encryption)$/, (s) => isTool(s, "pdf-protect")],
  [/^background removal$/, (s) => s.op === "background"],
  [
    /^(?:deletion|removal|deleting|removing)$/,
    (s) => ["remove", "trim", "retain"].includes(s.op),
  ],
];

const LEAD =
  /^(?:no|nope|wait|hmm+|hm|oops|sorry|actually|oh|ah|hold on|well|ok|okay|please|but|and|so|then|now|just)(?: |$)/;
const DOUBT = /^(?:no|nope|wait|hmm+|hm|oops|sorry|actually)\b/;
const COMPLAINT =
  /^(?:(?:(?:that|it)(?:'s| is)) )?(?:still )?(?:a bit |way |much |a little )?(?:too (?:small|big|large|much|little|low|high|wide|tall|narrow|short)|not enough) /;
/** "smaller, 400": the direction says it is a correction, the number says to what. */
const NUDGE =
  /^(?:(?:even|a bit|much|way|a little|still) )?(?:smaller|lighter|bigger|larger|less|more|lower|higher)(?: than that)?(?= (?:please |to |at |by )*(?:size:|px:|\d))/;
/** "wrong page, 8": names what the number after it means. */
const WRONG = /^(?:the )?wrong (page|slide|size|width|height|format)(?: |$)/;
const TAIL = / (?:though|tho|please|instead|thanks|then|again)$/;

/** The step with its page number replaced, when it has exactly one. */
function atPage(step: Step, page: Position): Step | null {
  switch (step.op) {
    case "remove":
      if (step.source || step.start === "selected") return null;
      if (step.end !== undefined && step.end !== step.start) return null;
      return { ...step, start: page, end: undefined };
    case "retain":
      return step.ranges.length === 1 &&
        step.ranges[0]![0] === step.ranges[0]![1]
        ? { ...step, ranges: [[page, page]] }
        : null;
    case "place":
      return step.page === undefined || step.anchor
        ? null
        : ({ ...step, page } as Step);
    case "tool":
      return /^\d+$/.test(String(step.params.pages ?? "")) && page !== "last"
        ? { ...step, params: { ...step.params, pages: String(page) } }
        : null;
    case "convert":
      return step.pages && /^\d+$/.test(step.pages) && page !== "last"
        ? { ...step, pages: String(page) }
        : null;
    default:
      return null;
  }
}

/** The plan with one step changed, when exactly one step can take the new value. */
function changed(plan: Plan, edit: (s: Step) => Step | null): Plan | null {
  const edits = plan.map(edit);
  if (edits.filter(Boolean).length !== 1) return null;
  return plan.map((s, i) => edits[i] ?? s);
}

const VALUE =
  /^(?:(?:make|do|use|try|set|get|change) )?(?:(?:it|that|this|them|the (?:limit|size|width|height|page|format)) )?(?:(?:to|at|be|is|as|under|below|into|for|on) ){0,2}(.+)$/;

/** "300", "size:300", "1200 wide", "page 4", "png": a new value for the last request. */
function substitute(
  said: string,
  last: Last,
  strong: boolean,
  marked: boolean,
): Revision | null {
  // An explicit verb in a correction must agree with the value being
  // changed. A fresh "compress the result" still goes to the normal parser.
  const verb = /^(compress|resize|convert|save|export) /.exec(said)?.[1];
  if (verb && !marked && !strong) return null;
  const value = VALUE.exec(verb ? said.slice(verb.length + 1) : said)?.[1];
  if (!value) return null;
  const { plan } = last;
  const done = (next: Plan | null): Revision | null =>
    next && { do: "plan", plan: next, from: "before" };
  const limit = (kb: number) =>
    changed(plan, (s) => {
      if (s.op !== "compress") return null;
      const { level: _level, ...rest } = s;
      void _level;
      return { ...rest, targetKB: kb };
    });
  let m =
    /^(?:(?:less than|smaller than|at most|no more than) )?size:([\d.]+)$/.exec(
      value,
    );
  if (m) {
    if ((!marked && !strong) || (verb && verb !== "compress")) return null;
    if (plan.filter((s) => s.op === "compress").length > 1)
      return { do: "ask", message: "Which compression step should I change?" };
    return done(limit(Number(m[1])));
  }
  if (verb === "compress") return null;
  if (verb === "resize" && !/^(?:px:|dim:|\d)/.test(value)) return null;
  if (verb && verb !== "resize" && !FORMATS[value]) return null;
  m = /^(?:px:)?(\d+)(?: (wide|width|high|height|tall))?$/.exec(value);
  if (m) {
    const n = Number(m[1]);
    const side = m[2] && (/^w/.test(m[2]) ? "width" : "height");
    const resized = changed(plan, (s) => {
      if (s.op !== "resize" || (!side && s.width && s.height)) return null;
      const { width, height, ...rest } = s;
      void height;
      return { ...rest, [side ?? (width ? "width" : "height")]: n } as Step;
    });
    if (resized) return done(resized);
    const before = plan.filter((s) => s.op === "compress");
    const kb = before.length === 1 && before[0]!.targetKB;
    if (!kb || side || value.startsWith("px") || verb) return null;
    // "2 MB … make it 3" stays in megabytes, "500 KB … make it 300" in kilobytes.
    const whole = kb % 1024 === 0 && n < 100;
    if (!whole && n < 10)
      return { do: "ask", message: `Add the unit, such as “${n} MB”.` };
    return done(limit(whole ? n * 1024 : n));
  }
  m = /^dim:(\d+)x(\d+)$/.exec(value);
  if (m) {
    const [, width, height] = m;
    return done(
      changed(plan, (s) =>
        s.op === "resize"
          ? { ...s, width: Number(width), height: Number(height) }
          : null,
      ),
    );
  }
  if (/^(?:the )?other (?:way|direction)(?: around| round)?$/.test(value))
    return done(
      changed(plan, (s) => {
        if (s.op !== "tool" || !turns(s)) return null;
        const key = s.id === "pdf-rotate" ? "angle" : "rotate";
        const angle = (360 - Number(s.params[key])) % 360;
        return { ...s, params: { ...s.params, [key]: String(angle) } };
      }),
    );
  if (!strong) {
    const format = /^(?:an? )?([a-z0-9]+)$/.exec(value)?.[1];
    if (!marked || !format) return null;
    const to = FORMATS[format];
    if (!to || ["image", "video", "audio"].includes(to)) return null;
    return done(
      changed(plan, (s) => (s.op === "convert" ? { ...s, format: to } : null)),
    );
  }
  m =
    /^(?:the )?(?:page|slide) (\d+|last)$/.exec(value) ??
    /^(?:the )?(?:(\d+)th|(last)) (?:page|slide|one)$/.exec(value);
  if (m) {
    const at = m[1] ?? m[2]!;
    return done(
      changed(plan, (s) => atPage(s, at === "last" ? "last" : Number(at))),
    );
  }
  return substitute(said, last, false, true);
}

/** "undo only the compression", "keep the pictures but undo the resizing" */
function without(said: string, last: Last): Revision | null {
  const m =
    /^(?:keep .+? (?:but|and) )?(undo|revert|cancel|remove|drop|skip|forget|without|take back) (?:only |just )?(?:the )?(.+?)(?: (?:part|step|bit|only))?$/.exec(
      said,
    );
  const part = m && PARTS.find(([name]) => name.test(m[2]!));
  if (!part) return null;
  const rest = last.plan.filter((s) => !part[1](s));
  if (rest.length === last.plan.length)
    return /^(?:undo|revert|cancel|take back)$/.test(m[1]!)
      ? {
          do: "ask",
          message: `The latest change didn’t include that. Say “undo” to step back once.`,
        }
      : null;
  return rest.length
    ? { do: "plan", plan: rest, from: "before" }
    : { do: "undo" };
}

const LEFT_OUT =
  /^(?:(?:no|but|and|wait|oh|oops|sorry|actually|ok|okay|hmm+)\b[\s,.]*)*(?:not|except(?:\s+for)?|excluding|leave\s+out|skip)\s+(.+?)(?:[\s,]+(?:though|tho|please))*[\s.!]*$/i;
const MEANT =
  /^(?:(?:no|but|wait|oh|oops|sorry|actually|hmm+)\b[\s,.]*)*i\s+(?:meant|mean)\s+(.+?)(?:[\s,]+(?:please|instead))*[\s.!]*$/i;
/** Pages, numbers and verbs mean the phrase is about something other than a file. */
const NOT_A_FILE =
  /\b(?:pages?|slides?|\d+\s*(?:kb|mb|px|%)|working|right|good|sure|now|yet|enough|what|that|this|it)\b/i;

export function revise(
  text: string,
  words: readonly string[],
  last: Last,
  find: Find,
): Revision | null {
  if (
    !last.plan.length ||
    last.plan.some((s) => s.op === "undo" || s.op === "redo")
  )
    return null;
  let said = words
    .filter((w) => !/^[,;.]$/.test(w))
    .join(" ")
    .trim();
  let marked = false,
    strong = false,
    wrong = "";
  for (;;) {
    const next = said
      .replace(COMPLAINT, "")
      .replace(NUDGE, "")
      .replace(WRONG, (_, what: string) => ((wrong = what), ""))
      .trimStart();
    if (next !== said) marked = true;
    const lead = LEAD.exec(next)?.[0] ?? "";
    if (DOUBT.test(lead)) marked = true;
    if (next === said && !lead) break;
    said = next.slice(lead.length).trim();
  }
  if (said.startsWith("instead ")) {
    said = said.slice("instead ".length);
    strong = true;
  }
  for (
    let tail;
    (tail = TAIL.exec(said)?.[0]);
    said = said.slice(0, -tail.length)
  )
    if (tail === " instead") strong = true;
  const meant = /^i (?:meant|mean) (?:to say )?/.exec(said)?.[0];
  if (meant) {
    said = said.slice(meant.length);
    strong = true;
  }
  if (!said) return null;
  if (/^(?:page|slide)$/.test(wrong) && /^(?:\d+|last)$/.test(said)) {
    said = "page " + said;
    strong = true;
  }

  // "bring that page back"
  const removes = (s: Step) =>
    ["remove", "trim", "retain", "extract"].includes(s.op);
  if (
    /^(?:(?:bring|put|get|add) (?:that|the|those|it|them)(?: \S+)? back|restore (?:that|the|those|it|them)(?: \S+)?)$/.test(
      said,
    ) &&
    last.plan.every(removes)
  )
    return { do: "undo" };

  // "jpg was fine", "the original was better"
  const liked =
    /^(?:the )?(.+?) (?:was|looked) (?:fine|better|good|ok|okay|nicer|best)(?: before)?$/.exec(
      said,
    )?.[1];
  if (liked) {
    if (
      /^(?:original|old one|old version|previous one|previous version|it)$/.test(
        liked,
      )
    )
      return { do: "undo" };
    const kind = FORMATS[liked];
    const step = last.plan.length === 1 ? last.plan[0]! : undefined;
    const from = last.files.filter((f) => !step?.on || step.on.includes(f.id));
    if (
      kind &&
      step?.op === "convert" &&
      from.length &&
      from.every((f) => f.kind === kind)
    )
      return { do: "undo" };
    return null;
  }

  const again =
    /^(?:do )?(?:the )?same(?: thing)?(?: (?:for|to|on|with))? (?:the )?(?:page|slide)s? (\d+)(?: (to|-|through|and) (\d+))?$/.exec(
      said,
    );
  if (again && last.plan.length === 1) {
    const [, a, link, b] = again;
    const step = atPage(last.plan[0]!, Number(a));
    if (!step) return null;
    if (b === undefined) return { do: "plan", plan: [step], from: "now" };
    if (step.op !== "tool") return null;
    const pages = a + (link === "and" ? "," : "-") + b;
    return {
      do: "plan",
      plan: [{ ...step, params: { ...step.params, pages } }],
      from: "now",
    };
  }

  const part = without(said, last);
  if (part) return part;

  const value = substitute(said, last, strong, marked);
  if (value) return value;

  // Files are found in the text as typed, because names may contain any word.
  const skip = LEFT_OUT.exec(text.trim())?.[1];
  if (skip && !NOT_A_FILE.test(skip)) {
    const stay = find.except(skip);
    if (!stay?.length) return null;
    const plan = last.plan.flatMap((s): Step[] => {
      const on = (s.on ?? last.files.map((f) => f.id)).filter((id) =>
        stay.includes(id),
      );
      return on.length ? [{ ...s, on }] : [];
    });
    // Files made by an earlier step of the plan can't be told apart here.
    const known = new Set(last.files.map((f) => f.id));
    if (last.plan.some((s) => s.on?.some((id) => !known.has(id)))) return null;
    return plan.length ? { do: "plan", plan, from: "before" } : { do: "undo" };
  }
  const other = MEANT.exec(text.trim())?.[1];
  if (other && !NOT_A_FILE.test(other)) {
    const on = find.only(other);
    if (
      on?.length === 1 &&
      last.plan.every((s) => s.on?.length === 1) &&
      new Set(last.plan.map((s) => s.on![0])).size === 1
    )
      return {
        do: "plan",
        plan: last.plan.map((s) => ({ ...s, on })),
        from: "before",
      };
  }
  return null;
}
