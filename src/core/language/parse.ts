/**
 * Turns canonical words into frames: what the person wants done, to which things, where. Files
 * are not looked up here. Words that no rule can account for stop the parse, because running
 * the half that was understood would change files in a way nobody asked for.
 */
import type { Position } from "../plan";
import {
  CANNOT,
  COLORS,
  FORMATS,
  IMAGE_KINDS,
  NOUNS,
  type Format,
} from "./lexicon";
import {
  Reader,
  Trouble,
  VERB_LIKE,
  singular,
  type Noun,
  type Pages,
  type Range,
} from "./reader";
import { reword } from "./reword";
import type { Lexed } from "./tokens";

export interface Spot {
  /** new: becomes a page. on: goes onto a page. to: depends on what moves. */
  as: "new" | "on" | "to";
  page?: Position;
  /** One position for each of several things. */
  pages?: Position[];
  rel?: "before" | "after";
  /** Pages forward (or back, when negative) from where it is now. */
  by?: number;
  anchor?: string;
  doc?: Noun;
  every?: boolean;
  width?: number;
  height?: number;
}
export type Level = "lossless" | "light" | "auto" | "strong";
type Body =
  | { do: "insert"; things: Noun[]; spots: Spot[] }
  | { do: "move"; things?: Noun[]; pages?: Pages; spot: Spot }
  | { do: "remove"; pages?: Pages; things?: Noun[] }
  | {
      do: "found";
      find: "blank" | "duplicate" | "titled";
      title?: string;
      things: Noun[];
      spot?: Spot;
    }
  | {
      do: "keep";
      pages: Pages;
      extract?: boolean;
      things?: Noun[];
      /** "save slides 2 to 4 as a PDF" */
      pdf?: boolean;
    }
  | { do: "pin"; pages?: Pages; things?: Noun[] }
  | { do: "blank"; count: number; spot?: Spot }
  | {
      do: "swap" | "alternate";
      a: Position;
      b: Position;
      source?: Noun;
      things?: Noun[];
    }
  | { do: "copy"; pages: Pages; spot?: Spot }
  | {
      do: "compress";
      things: Noun[];
      kb?: number;
      level?: Level;
      ratio?: number;
      again?: boolean;
    }
  | {
      do: "grow";
      things: Noun[];
      way: "smaller" | "larger";
      spot?: Spot;
      ambiguousSize?: boolean;
    }
  | { do: "nudge"; things: Noun[]; way: "left" | "right" }
  | {
      do: "resize";
      things: Noun[];
      width?: number;
      height?: number;
      ratio?: number;
    }
  | {
      do: "crop";
      things: Noun[];
      width?: number;
      height?: number;
      ratio?: number;
    }
  | { do: "rotate"; things: Noun[]; pages?: Pages; angle: number }
  | { do: "flip"; things: Noun[]; axis: "horizontal" | "vertical" }
  | {
      do: "convert";
      things: Noun[];
      pages?: Pages;
      /** Missing when an explicit conversion asks us to collect this slot. */
      format?: Format;
      single?: boolean;
      separate?: boolean;
      ocr?: boolean;
    }
  | {
      do: "merge";
      things: Noun[];
      first?: Noun;
      last?: Noun;
      format?: Format;
      /** "in alphabetical order" */
      named?: boolean;
    }
  | {
      do: "split";
      things: Noun[];
      every?: number;
      parts?: number;
      at?: Position;
      ranges?: Range[];
    }
  | {
      do: "tool";
      tool: string;
      things: Noun[];
      params: Record<string, unknown>;
    }
  | {
      do:
        | "reverse"
        | "background"
        | "metadata"
        | "zip"
        | "unzip"
        | "consolidate"
        | "text"
        | "images"
        | "ocr";
      things: Noun[];
    }
  | { do: "undo" | "redo" }
  | { do: "repeat"; things: Noun[] }
  /** "Half the size" of a picture: fewer bytes, or fewer pixels? */
  | { do: "half"; things: Noun[] }
  /** "My upload limit is 2 MB": applies to the compression asked for next. */
  | { do: "limit"; kb: number }
  | { do: "quality"; level: Level; preserveResolution?: boolean }
  | { do: "note"; text: string };
export type Frame = Body & {
  /** Said with "then": applies to the result of the step before it. */
  seq: boolean;
  raw: string;
};

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const set = (s: string) => new Set(words(s));

/** Politeness and framing that carry no instruction. Longest first. */
const FILLER = [
  "i would like you to",
  "i'd like you to",
  "i want you to",
  "i need you to",
  "i would like to",
  "i would like",
  "i'd like to",
  "i'd like",
  "i want to",
  "i need to",
  "what i need is",
  "what i want is",
  "what i want is",
  "i just need",
  "i just want",
  "i really need",
  "we need to",
  "we need",
  "we want",
  "i need",
  "i want",
  "could you please",
  "can you please",
  "would you please",
  "are you able to",
  "would you mind",
  "could you",
  "can you",
  "would you",
  "will you",
  "can i",
  "could i",
  "can we",
  "go ahead and",
  "help me to",
  "help me",
  "thank you so much",
  "thank you",
  "thanks a lot",
  "thanks",
  "if possible",
  "if you can",
  "if you could",
  "right now",
  "right away",
  "as soon as possible",
  "asap",
  "urgently",
  "real quick",
  "never mind",
  "nevermind",
  "on second thought",
  "thx",
  "ty",
  "btw",
  "by the way",
  "for me",
  "let us",
  "let's",
  "please",
  "kindly",
  "actually",
  "basically",
  "simply",
  "quickly",
  "instead",
  "hello",
  "hey",
  "hi there",
  "hi",
  "okay",
  "ok",
  "um",
  "uh",
  "so yeah",
  "yeah",
  "cheers",
  "sorry",
  "oops",
  "somehow",
  "really",
  "maybe",
  "perhaps",
  "now",
  "directly",
  "automatically",
].map(words);
const QUALITY = set(
  "terrible awful horrible ugly hideous rubbish quality sharp sharper crisp clear readable legible good nice great decent looks look looking detail details blurry fuzzy pixelated grainy visually visual fidelity resolution acceptable okay fine lossless best highest presentable professional recognizable visible",
);
const FORMAT_WORDS = set(
  "readability clarity legibility sharpness crispness rasterize rasterizing flatten flattening formatting layout text selectable editable searchable links fonts font tables styles style vectors bookmarks order structure design headings headers colors intact layouts content alignment spacing aspect ratio proportions hyperlinks animations notes formulas",
);
const REST = set(
  "else rest others other everything anything nothing remaining unchanged remainder",
);
const GLUE = set(
  "working work works functional matters important priority essential crucial do keep keeping maintain maintaining preserve preserving retain retaining minimal minimum little least slight small acceptable bit worse bad poor make making sure ensure with without don't no not it them the its their they is are be as a an of in at on but still while any too much possible reasonably fairly losing lose loss losses lost ruining ruin hurting hurt sacrificing sacrifice reducing reduce degrading degrade affecting affect compromising compromise damaging damage noticeable noticeably visible and or high higher same original very pretty that should must stay stays staying remain remains remaining so images image pages page pdf file files document presentation text what's whatever can long way leave leaving touch touching change changing changed modify modifying alter altering edit editing alone untouched is was were exactly just all that this to have has enough me let for existing into anything getting get",
);
const UNCHANGED = [
  "unchanged",
  "untouched",
  "alone",
  "as is",
  "as it is",
  "as they are",
  "the same",
  "intact",
  "in place",
  "where it is",
  "where they are",
  "the way it is",
  "in its place",
  "the way they are",
  "out of it",
  "out",
  "unmodified",
];
const ANCHORS: [string, string[]][] = [
  ["top left", ["top left", "upper left", "left top", "top left hand"]],
  ["top right", ["top right", "upper right", "right top", "top right hand"]],
  ["bottom left", ["bottom left", "lower left", "left bottom"]],
  ["bottom right", ["bottom right", "lower right", "right bottom"]],
  [
    "above footer",
    [
      "above footer",
      "above the footer",
      "bottom center",
      "bottom middle",
      "just above the footer",
    ],
  ],
  [
    "below heading",
    [
      "below heading",
      "below the heading",
      "under the heading",
      "under heading",
      "below the title",
      "under the title",
      "below the header",
      "under the header",
      "top center",
      "top middle",
    ],
  ],
  ["center", ["center", "middle", "dead center", "centered"]],
  [
    "auto",
    [
      "available blank region",
      "blank area",
      "empty space",
      "blank space",
      "free space",
    ],
  ],
];
const ANCHOR_PHRASES = ANCHORS.flatMap(([, list]) => list);

const GERUND = new Map<string, string>();
for (const verb of VERB_LIKE) {
  GERUND.set(verb + "ing", verb);
  if (verb.endsWith("e")) GERUND.set(verb.slice(0, -1) + "ing", verb);
  GERUND.set(verb + verb.at(-1) + "ing", verb);
}
const verbOf = (w: string) => (VERB_LIKE.has(w) ? w : (GERUND.get(w) ?? null));

export function parse(lexed: Lexed, vocabulary: ReadonlySet<string>): Frame[] {
  const strings = [...lexed.strings];
  const r = new Reader(
    reword(clean(lexed.words), strings),
    vocabulary,
    strings,
    lexed.gone,
  );
  const frames: Frame[] = [];
  let seq = false;
  /** Frames said after "before …ing": they run ahead of the ones already read. */
  let swapFrom = -1;

  const separator = () => {
    let any = false;
    for (;;) {
      if (
        r.eat(
          "and then",
          "then",
          "after that",
          "afterwards",
          "afterward",
          "finally",
          "next",
          "followed by",
          "once done",
          "when done",
          "once that's done",
          "when that's done",
          "lastly",
          "after this",
          "and after that",
        )
      ) {
        seq = any = true;
        continue;
      }
      // "…, so make it smaller" goes on. "so I can email it" is a reason.
      if (
        r.word === "so" &&
        !/^(?:that|i|we|my|people|they|the|everyone)$/.test(r.peek())
      ) {
        r.i++;
        any = true;
        continue;
      }
      if (
        r.eat(
          ",",
          ";",
          ".",
          "and",
          "but",
          "also",
          "while",
          "with that",
          "at the same time",
          "additionally",
          "as well",
          "too",
          "-",
          "first of all",
          "to start",
          "just",
          "only then",
        )
      ) {
        any = true;
        continue;
      }
      break;
    }
    return any;
  };

  while (!r.done) {
    const separated = separator();
    if (r.done) break;
    if (r.at("or"))
      throw new Trouble(
        "Which alternative should I use? Choose one before running the request.",
      );
    const start = r.i;
    // "after merging them, compress …", "once merged, …"
    if (r.at("after", "once", "when", "by") && verbOf(r.peek())) {
      r.i++;
    } else if (r.at("before") && verbOf(r.peek())) {
      r.i++;
      if (frames.length) {
        // "delete page 3 before compressing it": the order it was said in.
        seq = true;
      } else swapFrom = 0;
    } else if (r.at("once merged", "once converted", "once combined")) {
      r.i += 2;
      seq = true;
      continue;
    } else if (r.at("first") && verbOf(r.peek())) r.i++;
    else if (r.word === "1th" && verbOf(r.peek())) r.i++;
    const before = r.i;
    const bodies = statement(r, frames, seq);
    if (!bodies?.length) {
      const rest = plain(r, start);
      const word = r.words.find(
        (w, n) =>
          n >= start &&
          w in CANNOT &&
          // "the email limit is 5 MB" doesn't ask for an email.
          !/^(?:limit|size|attachment|address|portal)$/.test(
            r.words[n + 1] ?? "",
          ),
      );
      if (word)
        throw new Unsupported(
          `FileGPT can’t ${CANNOT[word]}. Your files are unchanged.`,
        );
      throw new Trouble(
        frames.length && !separated
          ? `I understood the first part, but not “${rest}”. Say that part another way, or send it separately.`
          : `I’m not sure what to do with “${rest}”. Name an action, the file and, if it matters, the page.`,
      );
    }
    const raw = plain(r, before);
    // "shrink the photo, but keep it sharp, to under 350 KB": one compression, said in pieces.
    const open = frames.findLast((f) => f.do !== "quality" && f.do !== "note");
    const first = bodies[0]!;
    if (
      (open?.do === "compress" ||
        (open?.do === "grow" && open.way === "smaller")) &&
      first.do === "compress" &&
      first.kb &&
      !seq &&
      !first.things.length &&
      !("kb" in open && open.kb) &&
      !("ratio" in open && open.ratio)
    ) {
      Object.assign(open, { do: "compress", kb: first.kb });
      bodies.shift();
    }
    for (const body of bodies) {
      frames.push({ ...body, seq, raw } as Frame);
      seq = false;
    }
    if (swapFrom === 0 && frames.length > bodies.length && bodies.length) {
      // "before compressing, remove page 3": the second statement runs first.
      frames.unshift(
        ...frames.splice(swapFrom + (frames.length - bodies.length)),
      );
      swapFrom = -1;
    }
  }
  // A stated limit belongs to the compression that follows, or is the request itself.
  frames.forEach((f, i) => {
    if (f.do !== "limit") return;
    const next = frames.find(
      (g, k) =>
        k > i &&
        ((g.do === "compress" && !g.kb && !g.ratio) ||
          (g.do === "grow" && g.way === "smaller")),
    );
    if (next) {
      Object.assign(next, { do: "compress", kb: f.kb });
      Object.assign(f, { do: "note", text: "" });
    } else Object.assign(f, { do: "compress", things: [] });
  });
  return frames;
}
export class Unsupported extends Error {}

/** What happens to the file afterwards is a reason, not a request. */
const ERRAND =
  /^(?:upload|email|send|share|submit|print|post|mail|attach|present|hand|show)$/;
const CONTRACTED: Record<string, string[]> = {
  "that's": ["that", "is"],
  "this's": ["this", "is"],
  "it's": ["it", "is"],
  "they're": ["they", "are"],
};
// Match complete clauses only after tokenization. A quoted value or a bound
// attachment is one opaque token, and unrecognized tails still reach validation.
function bilingual(input: readonly string[]): readonly string[] {
  if (
    !input.includes("karo") &&
    !input.includes("kar") &&
    !input.includes("bana")
  )
    return input;
  const command = input.join(" ").replace(/(?: \.)+$/, "");
  const subject =
    "^(?:(?:sirf )?(?:is )?(pdf|image|file|document|file:\\d+)|all (pdfs|images|files|documents))";
  const subjects = (match: RegExpExecArray) =>
    match[1] ? [match[1]] : ["all", match[2]!];
  const size = new RegExp(
    subject +
      " (?:ka size|ko) (size:[\\d.]+) (?:se (?:kam|kum)|tak compress) (?:karo|kar do)$",
  ).exec(command);
  if (size) return ["compress", ...subjects(size), "below", size[3]!];
  const format = new RegExp(
    subject +
      " ko ([a-z]+) (?:(?:me|mein) convert (?:karo|kar do)|bana do)$",
  ).exec(command);
  if (format) return ["convert", ...subjects(format), "to", format[3]!];
  const merge =
    /^(?:ye |in )?dono (pdf|file|document)s? merge (?:karo|kar do)$/.exec(
      command,
    );
  if (merge) return ["merge", "both", merge[1] + "s"];
  return input;
}
function clean(words_: readonly string[]): string[] {
  const list = bilingual(words_).flatMap((w) => CONTRACTED[w] ?? [w]);
  const out: string[] = [];
  for (let i = 0; i < list.length;) {
    if (list[i] === "slide" && list[i + 1] === "presentation") {
      out.push("presentation");
      i += 2;
      continue;
    }
    // Only in a conversion clause. "Switch pages 1 and 3" is still a swap.
    if (list[i] === "switch" || list[i] === "render") {
      const clause = list
        .slice(i + 1)
        .join(" ")
        .split(/ (?:,|\.|and|then) /)[0]!;
      if (
        /\b(?:as|to|into) (?:an? )?(?:pngs?|jpgs?|webp|pdf|word|spreadsheet|presentation|csv|txt)(?: |$)/.test(
          clause,
        ) &&
        !/\b(?:pages?|slides?)\b/.test(clause)
      ) {
        out.push("convert");
        i++;
        continue;
      }
    }
    if (
      list[i] === "export" &&
      /^(?:the |all the )?tables?\b/.test(list.slice(i + 1, i + 4).join(" "))
    ) {
      out.push("extract");
      i++;
      continue;
    }
    if (
      list[i] === "set" &&
      /^(?:the )?(?:width|height) of /.test(list.slice(i + 1, i + 5).join(" "))
    ) {
      const axis = i + (list[i + 1] === "the" ? 2 : 1);
      const to = list.indexOf("to", axis + 2);
      if (
        to > axis + 2 &&
        /^px:\d+$/.test(list[to + 1] ?? "") &&
        !list.slice(axis + 2, to).some((w) => /^(?:and|then|[,.])$/.test(w))
      ) {
        out.push(
          "resize",
          ...list.slice(axis + 2, to),
          "to",
          list[to + 1]!,
          list[axis] === "width" ? "wide" : "tall",
        );
        i = to + 2;
        continue;
      }
    }
    if (
      list[i] === "mess" &&
      list[i + 1] === "up" &&
      /^(?:don't|not)$/.test(list[i - 1] ?? "")
    ) {
      out.push("ruin");
      i += 2;
      continue;
    }
    if (
      !out.length &&
      /^(?:well|so|no|nope|wait|hmm|hold|right|great|perfect|nice|good|cool|yes)$/.test(
        list[i]!,
      ) &&
      /^[,.]$/.test(list[i + 1] ?? "")
    ) {
      i += 2;
      continue;
    }
    const says = /^(?:i|we)$/.test(list[i]!) ? i + 1 : -1;
    if (says > 0) {
      // "I only want pages 5 to 9" limits the result to those pages.
      const only =
        /^(?:only|just)$/.test(list[says]!) &&
        /^(?:want|need)$/.test(list[says + 1] ?? "") &&
        list[says + 2] !== "to" &&
        list[says + 2] !== "you";
      if (only) {
        out.push("only");
        i = says + 2;
        continue;
      }
      const need = /^(?:need|have|want|must|got)$/.test(list[says] ?? "");
      const at = list[says + 1] === "to" ? says + 2 : says + 1;
      // "I want to send this on WhatsApp, so keep it under 25 MB": only the second half is a request.
      if (
        need &&
        !out.length &&
        list[at - 1] === "to" &&
        ERRAND.test(list[at] ?? "")
      ) {
        const stop = list.findIndex(
          (w, n) => n > at && /^(?:[,;.]|so)$/.test(w),
        );
        if (stop > 0 && list.slice(stop).some((w) => /[a-z]{3}/.test(w))) {
          i = stop + 1;
          while (/^(?:[,;.]|so|and)$/.test(list[i] ?? "")) i++;
          continue;
        }
      }
      if (need && out.length && ERRAND.test(list[at] ?? "")) {
        out.push("so", "that", "i", "can");
        i = at;
        continue;
      }
    }
    const hit = FILLER.find(
      (f) =>
        f.every((w, n) => list[i + n] === w) &&
        // “the thank you slide” is a slide, not politeness.
        !(
          f[0] === "thank" && /^(?:slide|page)$/.test(list[i + f.length] ?? "")
        ),
    );
    if (hit) i += hit.length;
    else out.push(list[i++]!);
  }
  // Conversational suffixes are accepted only at the end of an action.
  // Keep "once merged" and all parameters in the command stream.
  const end = out.length - (out.at(-1) === "." ? 1 : 0);
  if (
    out[end - 1] === "once" &&
    out.slice(0, end - 1).some((w) => VERB_LIKE.has(w)) &&
    !out.some((w) =>
      /^(?:replace|write|find|rename|watermark|password|str:.*)$/.test(w),
    )
  )
    out.splice(end - 1, 1);
  const last = out.length - (out.at(-1) === "." ? 1 : 0);
  if (
    last >= 4 &&
    out[last - 3] === "," &&
    out[last - 2] === "for" &&
    /^(?:file|gone):/.test(out[last - 1]!)
  )
    out.splice(last - 3, 2);
  return out;
}
/** Words as the person would recognise them, for a question. */
const plain = (r: Reader, start: number) =>
  r.words
    .slice(start, r.i > start ? r.i : undefined)
    .filter((w) => !/^[,;.]$/.test(w))
    .map((w) =>
      w
        .replace(/^str:(\d+)$/, (_, n) => r.strings[Number(n)]!)
        .replace(/^gone:(\d+)$/, (_, n) => r.gone[Number(n)]!)
        .replace(/^size:(.+)$/, (_, n) =>
          Number(n) >= 1024 && Number(n) % 1024 === 0
            ? Number(n) / 1024 + " MB"
            : n + " KB",
        )
        .replace(/^file:\d+$/, "that file")
        .replace(/^(?:px):(.+)$/, "$1 px")
        .replace(/^(?:pct):(.+)$/, "$1%")
        .replace(/^1th$/, "first")
        .replace(/^2th$/, "second")
        .replace(/^3th$/, "third"),
    )
    .join(" ");

const ends = (r: Reader) =>
  r.done || /^(?:[,;.]|and|then|but|while|also)$/.test(r.word);

/** A clause made only of words that describe how the result should look. */
function constraint(r: Reader): Body | null {
  return r.try<Body>(() => {
    const bag: string[] = [];
    let quality = false,
      format = false,
      rest = false;
    const at = r.i;
    while (!r.done && !/^[,;.]$/.test(r.word)) {
      const w = r.word;
      if (w === "then") break;
      if (
        (w === "and" || w === "but" || w === "while" || w === "also") &&
        bag.length
      ) {
        const n = r.peek();
        if (
          !QUALITY.has(n) &&
          !FORMAT_WORDS.has(n) &&
          !(GLUE.has(n) && n !== "make" && n !== "reduce")
        )
          break;
        // "keep it sharp and make it a PDF"
        if (verbOf(n) && !/^(?:keep|preserve|retain|maintain)$/.test(n)) break;
      }
      if (QUALITY.has(w) || w === "dimensions") quality = true;
      else if (REST.has(w)) rest = true;
      else if (FORMAT_WORDS.has(w)) format = true;
      else if (!GLUE.has(w) && w !== "also") return null;
      bag.push(w);
      r.i++;
    }
    if (!bag.length || r.i === at) return null;
    const said = bag.join(" ");
    if (
      /\b(?:page|pages|image|images|pdf|file|files)\b/.test(said) &&
      !quality &&
      !format &&
      !rest
    )
      return null;
    // "make it fine" is a constraint, "make it" is not.
    if (!quality && !format && !rest) return null;
    const asks =
      /^(?:keep|maintain|preserve|preserving|retaining|keeping|maintaining|retain|with|without|don't|do not|no |not |make sure|ensure|should|must|it |they|the |its|their|still|as |nothing|everything|leave|high|best|highest|good|lossless|in |at |so |visually|text|images|quality|all |great|while|any|rest|others)/.test(
        said + " ",
      );
    if (!asks) return null;
    if (rest && !quality && !format) {
      if (
        !/unchanged|untouched|alone|same|is\b|are\b|stay|remain|keep|leave|without|don't|nothing|not\b/.test(
          said,
        )
      )
        return null;
      return { do: "note", text: "Everything else stays as it was." };
    }
    if (/resolution|dimensions/.test(said))
      return { do: "quality", level: "light", preserveResolution: true };
    if (/ratio|proportions/.test(said) && /don't|without/.test(said))
      return { do: "quality", level: "light" };
    if (quality)
      return {
        do: "quality",
        level: /lossless/.test(said) ? "lossless" : "light",
      };
    return { do: "note", text: "Text, layout and links are kept." };
  });
}

/** Where a finished file goes. None of these is a part of a file. */
const PLACES = new Set(
  (
    "website websites site blog portal form application admission exam submission assignment homework class " +
    "school college university office work job client clients customer boss manager teacher professor hr recruiter " +
    "interview meeting presentation bank visa passport court government upload uploading printing printer print " +
    "sharing email emailing mail whatsapp instagram facebook linkedin newsletter shop store phone mobile friend family"
  ).split(" "),
);
/** "for the exam portal", "for our client meeting": nothing in it names a file, page or value. */
const destination = (r: Reader) =>
  r.try(() => {
    if (!r.eat("for")) return null;
    r.eat("the", "my", "our", "a", "an", "their", "his", "her", "this");
    let last = "";
    for (let n = 0; n < 4 && !ends(r) && !JOINS.has(r.word); n++) {
      const w = r.word;
      if (
        !/^[a-z]+$/.test(w) ||
        singular(w) in NOUNS ||
        w in FORMATS ||
        COLORS.includes(w) ||
        r.vocabulary.has(w)
      )
        return null;
      last = w;
      r.i++;
    }
    return PLACES.has(last);
  });
const JOINS = new Set(["and", "but", "with", "without", "then", "so", "or"]);

/** "so I can email it", "for my website": the reason, not the request. */
function reason(r: Reader): boolean {
  // "I have two images." sets the scene.
  const scene = r.try(
    () =>
      r.eat(
        "i have",
        "i've got",
        "i got",
        "here is",
        "here are",
        "here's",
        "this is",
        "these are",
        "i've attached",
        "i've uploaded",
        "i attached",
        "i uploaded",
        "i added",
        "i've added",
      ) &&
      (r.eat("a", "an", "my", "the"), r.nouns().length > 0) &&
      (r.done || /^[,.;]$/.test(r.word)),
  );
  if (scene) return true;
  return !!r.try(() => {
    const purpose = r.eat(
      "so that i can",
      "so i can",
      "so we can",
      "so that we can",
      "because",
      "since",
      "that way i can",
      "as i need to",
      "in order to",
      "so people can",
      "so my",
    );
    const use =
      !purpose &&
      r.eat(
        "for email",
        "for emailing",
        "for the web",
        "for web",
        "for my website",
        "for the website",
        "for printing",
        "for upload",
        "for uploading",
        "for whatsapp",
        "for instagram",
        "for sharing",
        "to email it",
        "to send it",
        "for submission",
        "for my boss",
        "for work",
        "for school",
        "for an email",
        "for my email",
        "for a presentation",
        "for social media",
        "for the portal",
      );
    if (use || (!purpose && destination(r))) return true;
    if (!purpose) return null;
    while (!r.done && !/^(?:[,;.]|then)$/.test(r.word)) {
      if (/^(?:size|dim|px|file|pct):/.test(r.word)) return null;
      r.i++;
    }
    return true;
  });
}

function statement(
  r: Reader,
  frames: Frame[],
  sequential: boolean,
): Body[] | null {
  if (
    r.at("rename") &&
    r.words.slice(r.i + 1).some((w) => w === "sheet" || w === "sheets")
  )
    throw new Unsupported(
      "Open Organize Sheets to rename sheets and arrange them in order.",
    );
  if (r.at("edit text", "edit the text"))
    throw new Unsupported(
      "Open Edit PDF to change text on a page. In Word, try “replace ‘old’ with ‘new’”.",
    );
  if (reason(r)) return [{ do: "note", text: "" }];
  const problem = r.try(() => {
    // "the PDF is too big": says which file matters, not what to do.
    const things = r.nouns();
    if (!things.length || !r.eat("is", "are")) return null;
    r.eat("still", "just");
    r.eat("a bit", "way", "much", "a little", "far", "slightly", "still");
    if (
      !r.eat(
        "too big",
        "too large",
        "too heavy",
        "way too big",
        "huge",
        "very big",
        "very large",
      )
    )
      return null;
    return ends(r) ? things : null;
  });
  if (problem)
    return r.done
      ? [{ do: "compress", things: problem }]
      : [{ do: "note", text: "about:" + problem.map((p) => p.raw).join(",") }];
  const limit = r.try(() => {
    r.eat("the", "my", "our", "their", "its");
    // The thing that sets the limit: "email", "upload", "the portal's file size" …
    for (let n = 0; n < 4 && !r.at("limit", "maximum", "max", "cap"); n++) {
      if (ends(r) || r.word.includes(":")) return null;
      r.i++;
    }
    if (!r.eat("limit", "maximum", "max", "cap")) return null;
    r.eat("file size", "size");
    if (!r.eat("is", "of", "was")) return null;
    const kb = r.size();
    return kb && ends(r) ? { kb } : null;
  });
  if (limit) return [{ do: "limit", kb: limit.kb }];
  if (r.eat("any-quality")) return [{ do: "quality", level: "strong" }];
  // "first picture on page 4, second on page 1, as new pages"
  const added = frames.filter((f) => f.do === "insert");
  if (
    added.length &&
    r.eat(
      "as new pages",
      "as a new page",
      "as new page",
      "as separate pages",
      "as their own pages",
      "as its own page",
      "as a separate page",
    )
  ) {
    for (const f of added)
      for (const s of f.spots) if (!s.anchor && s.as === "on") s.as = "new";
    return [{ do: "note", text: "" }];
  }
  const pin = pinned(r);
  if (pin) return [pin];
  const rule = constraint(r);
  if (rule) return [rule];
  // A topic is a subject, not a command. Keep its references out of the
  // verb grammar so "A, resize it" and "resize A" build the same frame.
  const topic = r.try(() => {
    const take = r.eat("take", "use", "using", "for", "select");
    const nouns = r.nouns();
    if (!nouns.length) return null;
    r.eat(",");
    if (take) r.eat("and", "then", "and then");
    return verbOf(r.word) ||
      r.at(
        "pretty print",
        "run ocr on",
        "recognize text in",
        "recognize the text in",
      )
      ? nouns
      : null;
  });
  const body =
    command(r, frames) ??
    r.try<Body>(() => {
      const target = r.format();
      if (!target) return null;
      const source = r.eat("for", "from", "of") ? r.nouns() : undefined;
      if (source?.length === 0 || (!ends(r) && !/^(file|gone):/.test(r.word)))
        return null;
      return {
        do: "convert",
        things: source ?? [],
        format: target.format,
        single: target.single,
        separate: target.plural,
      };
    });
  if (!body && r.at("convert", "export", "save", "change")) {
    r.i++;
    const inputs = r.nouns();
    const preposition = r.eat("to", "as", "into", "in");
    if (ends(r)) {
      if (topic && inputs.some((n) => !n.pronoun))
        throw new Trouble("Which source file should I convert?");
      return [{ do: "convert", things: topic ?? inputs }];
    }
    if (
      preposition &&
      /^[a-z0-9]+$/.test(r.word) &&
      (!r.peek() || r.peek() === ".")
    )
      throw new Unsupported(
        `I don’t recognise “${r.word}” as an output format. Choose a supported format from the file’s conversion tools.`,
      );
  }
  if (!body) return null;
  const list = Array.isArray(body) ? body : [body];
  const tail = /^(file|gone):/.test(r.word) ? r.nouns() : [];
  if (topic || tail.length) {
    const action = list[0]!;
    if (topic && tail.length)
      throw new Trouble(
        "Which action should use the named file? Put the name just after the action.",
      );
    const subjects = topic ?? tail;
    const generic = (n: Noun) =>
      !n.files.length &&
      !n.gone.length &&
      !n.hints.length &&
      !n.ordinal &&
      !n.except.length &&
      !n.other &&
      !n.original &&
      !n.previous &&
      !n.result &&
      !n.color &&
      !n.size &&
      !n.count;
    if ("pages" in action && action.pages) {
      if (
        subjects.length !== 1 ||
        (action.pages.source && !generic(action.pages.source))
      )
        throw new Trouble("Which document contains those pages?");
      action.pages.source = subjects[0];
    } else if (
      action.do === "insert" &&
      action.spots.some((s) => s.doc?.pronoun)
    ) {
      if (subjects.length !== 1)
        throw new Trouble("Which document should receive the image?");
      for (const spot of action.spots)
        if (spot.doc?.pronoun) spot.doc = subjects[0];
    } else if (
      "things" in action &&
      (!action.things?.length ||
        (action.things.length === 1 && generic(action.things[0]!)))
    ) {
      const kind = action.things?.[0]?.base;
      if (kind && NOUNS[kind]?.length)
        for (const subject of subjects) {
          if (
            subject.base &&
            subject.base !== kind &&
            NOUNS[subject.base]?.length
          )
            throw new Trouble("Which file type should I use?");
          subject.base = kind;
        }
      // A trailing attachment scopes a dependent chain with a leading
      // pronoun. Bind the input once and let later steps use its output.
      const first = frames[0];
      if (
        tail.length &&
        sequential &&
        first &&
        "things" in first &&
        first.things?.length === 1 &&
        first.things[0]?.pronoun &&
        generic(first.things[0]) &&
        frames
          .slice(1)
          .every(
            (f) =>
              f.seq &&
              "things" in f &&
              (!f.things?.length ||
                f.things.every((n) => n.pronoun && generic(n))),
          )
      ) {
        first.things = subjects;
        action.things = [];
      } else action.things = subjects;
    } else {
      throw new Trouble(
        "I found different file references for this action. Which files should I use?",
      );
    }
  }
  // "… to 800 px wide except the logo": the exception belongs to the files just named.
  const except = r.exceptions();
  r.eat("again", "as well", "altogether", "completely", "entirely", "only");
  const owner = list.at(-1)!;
  if (except && "things" in owner) {
    const named = (owner.things ??= []);
    if (named.length) named.at(-1)!.except.push(...except);
    else named.push(everyFile(except));
  } else if (except) return null;
  // Trailing conditions without a comma: "… without losing quality", "… for email".
  for (;;) {
    if (reason(r)) continue;
    const more = ends(r) ? null : constraint(r);
    if (!more) break;
    list.push(more);
  }
  return list;
}

const everyFile = (except: Noun[]): Noun => ({
  files: [],
  gone: [],
  hints: [],
  except,
  all: true,
  raw: "everything",
});

/** "don't touch the logo", "leave page 1 alone", "keep slide 3 where it is". */
function pinned(r: Reader): Body | null {
  return r.try<Body>(() => {
    const no = r.eat("don't", "do not", "never", "without");
    const leave =
      !no && r.eat("leave", "leaving", "keep", "keeping", "preserve");
    if (!no && !leave) return null;
    if (no) {
      const verb = r.eat(
        "touch",
        "touching",
        "change",
        "changing",
        "modify",
        "modifying",
        "alter",
        "altering",
        "edit",
        "editing",
        "convert",
        "converting",
        "compress",
        "compressing",
        "include",
        "including",
        "move",
        "moving",
        "delete",
        "deleting",
        "remove",
        "removing",
        "affect",
        "affecting",
        "resize",
        "resizing",
        "mess with",
        "use",
      );
      if (!verb) return null;
      if (r.at("anything", "everything", "the rest", "any")) return null;
      if (
        r.eat(
          "size",
          "the size",
          "its size",
          "dimensions",
          "the dimensions",
          "its dimensions",
          "the resolution",
        )
      )
        throw new Trouble(
          "FileGPT can’t promise the dimensions stay the same for this request. Say the size you want, or leave that condition out.",
        );
    }
    const pages = r.pages({ bare: false, to: false });
    const things = pages ? undefined : r.nouns();
    if (!pages && !things?.length) return null;
    if (things?.some((t) => t.pronoun)) return null;
    if (leave && !r.eat(...UNCHANGED)) {
      return null;
    }
    if (no) r.eat("at all", ...UNCHANGED);
    return pages ? { do: "pin", pages } : { do: "pin", things };
  });
}

/** Where something goes. Several pieces may follow each other: "on page 3, top left". */
function spot(r: Reader, plural = false): Spot | null {
  const out: Partial<Spot> = {};
  let found = false;
  const start = r.i;
  for (;;) {
    const mark = r.i;
    if (r.word === "," && found && r.peek() && anchorAt(r, 1)) r.i++;
    const a = anchor(r);
    if (a) {
      out.anchor = a;
      found = true;
      if (r.eat("of", "on", "in")) {
        const p = onePage(r);
        if (p) {
          out.page = p;
          out.as ??= "on";
        } else if (
          r.eat(
            "every page",
            "each page",
            "all pages",
            "every slide",
            "all slides",
            "all the pages",
          )
        ) {
          out.every = true;
          out.as ??= "on";
        } else if (
          r.try(() => r.eat("the", "this", "that", "my") && false) ||
          docNoun(r, out)
        ) {
          /* the document itself */
        } else if (!r.eat("the page", "it", "page", "the slide", "slide")) {
          r.i = mark;
          break;
        }
      }
      continue;
    }
    if (out.page === undefined && !out.every && !out.pages) {
      const p = place(r, out, plural);
      if (p) {
        found = true;
        continue;
      }
    }
    if (
      found &&
      r.try(
        () =>
          r.eat("of", "in", "from", "inside", "into", "on", "to") &&
          docNoun(r, out),
      )
    )
      continue;
    const size = r.try(() => {
      if (!found) return null;
      r.eat("at", ",");
      const px = r.value("px"),
        pt = px === null ? r.value("pt") : null;
      if (px === null && pt === null) return null;
      r.eat("wide", "in width");
      return (out.width = px !== null ? Number(px) * 0.75 : Number(pt));
    });
    if (size) continue;
    r.i = mark;
    break;
  }
  if (!found) {
    r.i = start;
    return null;
  }
  return { as: "to", ...out } as Spot;
}
function docNoun(r: Reader, out: Partial<Spot>): boolean {
  return !!r.try(() => {
    const noun = r.noun();
    if (!noun || noun.pronoun === "many") return null;
    if (
      noun.base &&
      (IMAGE_KINDS as readonly string[]).includes(
        NOUNS[noun.base]?.[0] ?? "",
      ) &&
      !noun.files.length
    )
      return null;
    out.doc = noun;
    return true;
  });
}
function anchorAt(r: Reader, ahead: number) {
  const i = r.i;
  r.i += ahead;
  const hit = anchor(r);
  r.i = i;
  return hit;
}
function anchor(r: Reader): string | null {
  return r.try(() => {
    r.eat("in", "at", "on", "to", "near", "into");
    r.eat("the");
    const hit = r.at(...ANCHOR_PHRASES);
    // "at the top" alone is a place on a page only when a page follows.
    if (!hit) {
      const edge = r.at("top", "bottom");
      const after = [r.peek(1), r.peek(2), r.peek(3)].join(" ");
      if (
        edge &&
        /^of (?:page|slide|the page|\d+th page|every|each|the \d|it)/.test(
          after,
        )
      ) {
        r.i++;
        return edge === "top" ? "below heading" : "above footer";
      }
      return null;
    }
    r.eat(hit);
    r.eat("corner", "hand corner", "side", "edge", "area", "region", "part");
    if (hit === "middle" || hit === "center") {
      // "in the middle of the document" is a position between pages.
      if (
        /^of (?:the )?(?:pdf|document|presentation)/.test(
          [r.word, r.peek(1), r.peek(2)].join(" "),
        )
      )
        return null;
    }
    return ANCHORS.find(([, list]) => list.includes(hit))![0];
  });
}
/** "page 3", "the 3rd page", "the last page". */
function onePage(r: Reader): Position | null {
  return (
    r.try<{ p: Position }>(() => {
      r.eat("existing", "the existing", "original", "the original");
      r.eat("the", "your", "my", "that", "this");
      r.eat("existing", "original", "actual", "new");
      if (
        r.eat(
          "page",
          "slide",
          "position",
          "page number",
          "slide number",
          "slot",
          "place",
          "spot",
        )
      ) {
        const p = r.position();
        return p === null ? null : { p };
      }
      if (
        r.eat("cover", "cover page", "title page", "front page", "title slide")
      )
        return { p: 1 };
      if (r.eat("back page", "back cover", "end")) return { p: "last" };
      const p = r.position();
      if (p === null) return null;
      r.eat("page", "slide", "position", "spot", "place", "slot", "one");
      return { p };
    })?.p ?? null
  );
}
function place(r: Reader, out: Partial<Spot>, plural: boolean): boolean {
  return !!r.try(() => {
    // "put it in as page 3", "pop it in after page 1"
    if (/^(?:as|after|before|at|between|right|on)$/.test(r.peek()))
      r.eat("in", "back");
    r.eat("right", "immediately", "directly");
    if (r.eat("between")) {
      r.eat("the", "original");
      r.eat("pages", "slides", "page", "slide");
      const a = r.position();
      r.eat("page", "slide");
      if (a === null || !r.eat("and", "-")) return null;
      const b = onePage(r);
      if (b === null) return null;
      if (
        typeof a === "number" &&
        typeof b === "number" &&
        a > 0 &&
        b > 0 &&
        b !== a + 1
      )
        throw new Trouble(
          `Pages ${a} and ${b} are not next to each other. Name the page it should follow.`,
        );
      Object.assign(out, { as: "new", rel: "after", page: a });
      return true;
    }
    const rel = r.eat(
      "before",
      "ahead of",
      "in front of",
      "above",
      "after",
      "following",
      "behind",
      "below",
    );
    if (rel) {
      const p =
        onePage(r) ??
        (r.eat(
          "everything",
          "everything else",
          "all pages",
          "all the pages",
          "all the other pages",
          "the rest",
          "all slides",
        )
          ? /before|front|ahead|above/.test(rel)
            ? 1
            : "last"
          : null);
      if (p === null) return null;
      Object.assign(out, {
        as: "new",
        rel: /before|ahead|front|above/.test(rel) ? "before" : "after",
        page: p,
      });
      return true;
    }
    const as = r.eat(
      "as",
      "to be",
      "to become",
      "becomes",
      "so it is",
      "so that it is",
    );
    if (as) {
      r.eat("a", "an", "the", "its own");
      if (
        r.eat(
          "new page",
          "new slide",
          "separate page",
          "full page",
          "own page",
          "page of its own",
        )
      ) {
        out.as = "new";
        r.eat("at", "in", "on");
        const more = r.try(() => place(r, out, plural));
        if (!more) {
          const p = onePage(r);
          if (p !== null) out.page = p;
          else out.as = "new";
        }
        out.as = "new";
        return true;
      }
      if (plural && (r.at("pages") || r.at("slides") || r.at("positions"))) {
        r.i++;
        const list = positions(r);
        if (!list) return null;
        Object.assign(out, { as: "new", pages: list });
        return true;
      }
      const p = onePage(r);
      if (p === null) return null;
      if (plural) {
        const more = r.try(() => {
          if (!r.eat("and", ",")) return null;
          const q = onePage(r);
          return q === null || r.at("to") ? null : { q };
        });
        if (more) {
          r.eat("pages", "page", "slides");
          Object.assign(out, { as: "new", pages: [p, more.q] });
          return true;
        }
      }
      Object.assign(out, { as: "new", page: p });
      return true;
    }
    const at = r.eat(
      "at",
      "in",
      "into",
      "on",
      "onto",
      "to",
      "inside",
      "over",
      "upon",
      "within",
      "on top of",
      "down to",
      "up to",
    );
    if (
      at &&
      r.try(() => {
        r.eat("the", "very");
        r.eat("very");
        const edge = r.eat(
          "beginning",
          "start",
          "front",
          "top",
          "end",
          "back",
          "bottom",
          "tail",
          "ending",
        );
        if (!edge || PAGE_WORD.test(r.word)) return null;
        Object.assign(out, {
          as: at === "to" ? "to" : "new",
          page: /end|back|bottom|tail/.test(edge) ? "last" : 1,
        });
        return true;
      })
    )
      return true;
    if (
      at &&
      r.eat(
        "every page",
        "each page",
        "all pages",
        "every slide",
        "each slide",
        "all slides",
        "all the pages",
        "every single page",
        "all of the pages",
        "all the slides",
      )
    ) {
      Object.assign(out, { as: "on", every: true });
      return true;
    }
    if (plural && at) {
      const list = r.try(() => {
        r.eat("the");
        if (!r.eat("pages", "slides", "positions")) return null;
        return positions(r);
      });
      if (list) {
        Object.assign(out, {
          as: /^(?:on|onto|inside|over)/.test(at)
            ? "on"
            : at === "at"
              ? "new"
              : "on",
          pages: list,
        });
        return true;
      }
    }
    const numbered =
      r.at("position", "the position", "slot", "spot") ||
      (r.word === "the" && /^(?:position|slot|spot)$/.test(r.peek()));
    const mark = r.i;
    const p =
      at ||
      PAGE_WORD.test(r.word) ||
      /^\d+th$/.test(r.word) ||
      r.word === "1" ||
      r.word === "last" ||
      r.word === "final" ||
      r.word === "the"
        ? onePage(r)
        : null;
    if (p !== null) {
      // "to 300 KB" never reaches here: sizes are one token.
      if (!at && r.i - mark === 1 && !ends(r)) return null;
      out.page = p;
      out.as =
        at === "at" || numbered
          ? "new"
          : at === "to" || !at
            ? "to"
            : at === "into" ||
                at === "in" ||
                at === "inside" ||
                at === "on" ||
                at === "onto" ||
                at === "over"
              ? "on"
              : "to";
      if (numbered && at === "to") out.as = "to";
      return true;
    }
    if (at && at !== "at" && !out.doc && docNoun(r, out)) return true;
    return null;
  });
}
const PAGE_WORD = /^(?:page|slide|position)$/;
function positions(r: Reader): Position[] | null {
  const list: Position[] = [];
  for (;;) {
    const p = r.position();
    if (p === null) break;
    list.push(p);
    const mark = r.i;
    if (!r.eat(", and", ",", "and")) break;
    if (!/^\d/.test(r.word) && r.word !== "last") {
      r.i = mark;
      break;
    }
  }
  return list.length ? list : null;
}

const UNDER = [
  "below",
  "under",
  "less than",
  "smaller than",
  "lower than",
  "to below",
  "to under",
  "to less than",
  "at most",
  "to at most",
  "no more than",
  "no larger than",
  "no bigger than",
  "not more than",
  "not exceeding",
  "not exceed",
  "should not exceed",
  "must not exceed",
  "shouldn't exceed",
  "can't exceed",
  "not be over",
  "not be more than",
  "not over",
  "not above",
  "not go over",
  "within",
  "to within",
  "max",
  "maximum",
  "a maximum of",
  "maximum of",
  "max of",
  "to a maximum of",
  "up to",
  "down to",
  "to",
  "around",
  "about",
  "to around",
  "to about",
  "approximately",
  "roughly",
  "to roughly",
  "just under",
  "just below",
  "to just under",
  "beneath",
  "to the size of",
  "to a size of",
  "at",
  "down below",
  "down under",
  "fit in",
  "fit within",
  "fit under",
  "fits under",
  "fits in",
  "fits within",
  "fit into",
  "fits into",
  "target",
  "with a limit of",
  "limit",
  "with a target of",
  "smaller then",
  "less then",
  "so it is under",
  "so it is below",
  "so that it is under",
  "so that it is below",
  "so it fits in",
  "so it fits under",
  "so it fits within",
  "until it is under",
  "until it is below",
  "and under",
  "and below",
  "into",
  "under about",
  "to be under",
  "to be below",
  "to be less than",
  "to be smaller than",
  "to be",
];
/** "under 700 KB", "to 2 MB or less", "by half", "as much as possible". */
function amount(
  r: Reader,
): { kb?: number; level?: Level; ratio?: number } | null {
  const out: { kb?: number; level?: Level; ratio?: number } = {};
  for (;;) {
    const size = r.try(() => {
      r.eat("so that the result is", "so the result is", "so that", "so");
      r.eat("it's", "it is", "it");
      r.eat("is", "gets", "ends up", "comes out", "stays", "be");
      r.eat(...UNDER);
      r.eat("the", "a", "total", "its");
      const kb = r.size();
      if (kb === null) return null;
      r.eat(
        "or less",
        "or below",
        "or under",
        "or smaller",
        "in size",
        "each",
        "in total",
        "total",
        "max",
        "maximum",
        "tops",
        "at most",
        "file",
        "or so",
        "per file",
        "apiece",
        "limit",
      );
      r.eat("each", "in size", "file size");
      return (out.kb = kb) || null;
    });
    if (size) continue;
    const by = r.try(() => {
      const way = r.eat("by", "to", "in");
      if (r.eat("half", "half of its size", "half its size", "half the size"))
        return (out.ratio = 0.5);
      const pct = r.value("pct");
      if (pct === null) return null;
      r.eat(
        "of its size",
        "of the original",
        "of the original size",
        "of its original size",
        "smaller",
        "less",
      );
      return (out.ratio =
        way === "to" ? Number(pct) / 100 : 1 - Number(pct) / 100);
    });
    if (by) {
      if (!(out.ratio! > 0 && out.ratio! < 1))
        throw new Trouble("Use a percentage between 1 and 99.");
      continue;
    }
    if (
      r.eat(
        "as much as possible",
        "as much as you can",
        "as small as possible",
        "as small as you can",
        "as far as possible",
        "to the max",
        "to the smallest size",
        "to the smallest possible size",
        "to the minimum",
        "a lot",
        "heavily",
        "strongly",
        "aggressively",
        "hard",
        "to minimum size",
        "to the smallest size possible",
        "significantly",
        "drastically",
        "massively",
        "way down",
        "much more",
        "to the lowest size",
      )
    ) {
      out.level = "strong";
      continue;
    }
    if (
      r.eat(
        "a bit",
        "slightly",
        "a little",
        "a little bit",
        "lightly",
        "gently",
        "somewhat",
        "a tad",
        "carefully",
      )
    ) {
      out.level = "light";
      continue;
    }
    if (r.eat("losslessly", "in a lossless way")) {
      out.level = "lossless";
      continue;
    }
    if (
      r.eat(
        "in size",
        "to fit",
        "so it fits",
        "file size",
        "the file size",
        "its file size",
        "further",
        "more",
        "down",
        "even more",
        "even further",
        "some more",
        "again",
        "individually",
        "separately",
        "in one go",
        "together",
      )
    )
      continue;
    break;
  }
  return Object.keys(out).length ? out : null;
}

function pixels(
  r: Reader,
): { width?: number; height?: number; ratio?: number } | null {
  const out: { width?: number; height?: number; ratio?: number } = {};
  for (;;) {
    const hit = r.try(() => {
      r.eat(
        "to",
        "at",
        "by",
        "with",
        "down to",
        "to be",
        "up to",
        "so it is",
        "so they are",
        "and",
        "into",
        ",",
        "max",
        "x",
      );
      r.eat("a", "the", "max", "maximum", "exactly", "about");
      const named = r.eat(
        "width of",
        "height of",
        "width",
        "height",
        "longest side of",
        "long edge of",
      );
      const dim = r.value("dim");
      if (dim) {
        const [w, h] = dim.split("x").map(Number);
        out.width = w;
        out.height = h;
        return true;
      }
      const lines = r.value("lines");
      if (lines) {
        out.height = Number(lines);
        return true;
      }
      const px =
        r.value("px") ??
        (/^\d{2,5}$/.test(r.word) &&
        (named ||
          /^(?:wide|tall|high|across|width|height|pixels|in)$/.test(r.peek()) ||
          r.i === r.words.length - 1 ||
          /^[,;.]$/.test(r.peek()) ||
          r.peek() === "and" ||
          r.peek() === "then")
          ? r.words[r.i++]!
          : null);
      if (px) {
        if (
          r.eat(
            "tall",
            "high",
            "in height",
            "height",
            "pixels tall",
            "pixels high",
          ) ||
          named?.startsWith("height")
        )
          out.height = Number(px);
        else {
          r.eat(
            "wide",
            "in width",
            "width",
            "across",
            "pixels wide",
            "pixels across",
          );
          out.width = Number(px);
        }
        return true;
      }
      const pct = r.value("pct");
      if (pct) {
        r.eat(
          "of its size",
          "of the original",
          "of the original size",
          "scale",
          "of its original size",
          "smaller",
        );
        out.ratio = Number(pct) / 100;
        return true;
      }
      if (
        r.eat(
          "half size",
          "half its size",
          "half the size",
          "half",
          "half of its size",
        )
      )
        return (out.ratio = 0.5);
      return null;
    });
    if (!hit) break;
  }
  return Object.keys(out).length ? out : null;
}

const things = (r: Reader, inherit?: string) => r.nouns(inherit);
/** The files named in "of the pdf", "from both images", or nothing. */
const from = (r: Reader, ...with_: string[]): Noun[] =>
  r.try(() => {
    const start = r.i;
    if (destination(r)) {
      r.i = start;
      return null;
    }
    if (
      !r.eat("from", "of", "in", "on", "for", "to", "out of", "off", ...with_)
    )
      return null;
    const list = r.nouns();
    return list.length ? list : null;
  }) ?? [];

function command(r: Reader, frames: Frame[]): Body | Body[] | null {
  const start = r.i;
  if (r.eat("pretty print"))
    return { do: "tool", tool: "format", things: things(r), params: {} };
  // "let the red image become the last page"
  if (r.eat("let", "have") && !r.done) return verbless(r, frames);
  // "find “Mr.” and replace it with “Dr.”"
  const find = r.try(() => {
    if (!r.eat("find", "look for", "search for")) return null;
    r.eat("all", "every", "each", "the", "any");
    r.eat("word", "text", "phrase", "instances of", "instance of");
    const at = r.string();
    const list = from(r);
    r.eat(",");
    if (
      at === null ||
      !r.eat(
        "and replace it with",
        "and replace them with",
        "and replace with",
        "and replace by",
        "and change it to",
        "and change them to",
        "replace with",
        "replace it with",
        "and swap it for",
        "and turn it into",
      )
    )
      return null;
    const next = r.string();
    if (next === null) return null;
    return { find: at, replace: next, list: list.length ? list : from(r) };
  });
  if (find)
    return {
      do: "tool",
      tool: "docx-find-replace",
      things: find.list,
      params: { find: find.find, replace: find.replace },
    };
  if (r.eat("password protect", "password lock")) return protect(r, things(r));
  if (
    r.eat(
      "undo",
      "revert",
      "go back",
      "take that back",
      "roll back",
      "restore the previous version",
      "go back to the previous version",
      "restore previous version",
      "previous version",
    )
  ) {
    r.eat(
      "that",
      "it",
      "this",
      "to the previous version",
      "to previous version",
      "the last step",
      "the previous step",
    );
    r.eat("the", "my", "that");
    r.eat("last", "previous", "latest", "most recent");
    r.eat(
      "change",
      "changes",
      "step",
      "edit",
      "action",
      "one",
      "operation",
      "version",
      "compression",
      "conversion",
      "move",
    );
    return { do: "undo" };
  }
  if (r.eat("redo", "reapply", "bring it back", "bring that back")) {
    r.eat("that", "it", "this");
    r.eat("the");
    r.eat("last", "previous");
    r.eat("change", "step", "edit");
    return { do: "redo" };
  }
  if (
    r.try(() => {
      if (
        r.eat(
          "do the same",
          "same",
          "the same",
          "repeat that",
          "repeat this",
          "repeat",
          "do that",
          "do this",
          "apply the same",
          "apply that",
          "do it",
          "do that again",
          "do the same again",
          "use the same settings",
          "apply the same thing",
          "apply the same change",
          "apply the same changes",
        )
      ) {
        r.eat(
          "thing",
          "things",
          "change",
          "changes",
          "again",
          "treatment",
          "steps",
          "process",
          "operation",
          "settings",
        );
        if (r.eat("to", "for", "with", "on")) return true;
        return false;
      }
      return false;
    })
  ) {
    const list = things(r);
    r.eat("too", "as well", "also");
    return list.length ? { do: "repeat", things: list } : null;
  }

  const verb = verbOf(r.word);
  if (verb) {
    const hit = r.try(() => {
      r.i++;
      return byVerb(r, verb, frames);
    });
    if (hit) return hit;
  }
  if (r.eat("get rid of", "take out", "take off"))
    return byVerb(r, "remove", frames);
  if (r.eat("only keep", "just keep")) return byVerb(r, "keep", frames);
  if (r.eat("reduce")) return byVerb(r, "compress", frames);
  if (
    r.eat(
      "ocr",
      "run ocr on",
      "run ocr over",
      "recognize text in",
      "recognize the text in",
      "do ocr on",
      "apply ocr to",
      "use ocr on",
      "run text recognition on",
    )
  ) {
    r.eat("on", "to");
    return { do: "ocr", things: things(r) };
  }
  const fits = r.try<Body>(() => {
    if (!r.eat("make", "get")) return null;
    const list = r.nouns();
    return list.length && r.eat("fit", "to fit") && ends(r)
      ? { do: "compress", things: list }
      : null;
  });
  if (fits && frames.some((f) => f.do === "limit")) return fits;
  if (r.eat("fit")) {
    const list = things(r);
    const a = amount(r);
    if (a) return { do: "compress", things: list, ...a };
  }
  r.i = start;
  return verbless(r, frames);
}

/** Clauses without a verb continue the previous one, or state the result that is wanted. */
function verbless(r: Reader, frames: Frame[]): Body | Body[] | null {
  const previous = frames.findLast(
    (f) => f.do !== "quality" && f.do !== "note" && f.do !== "pin",
  );
  // "it should be under 2 MB", "the result below 500 KB", "under 1 MB"
  const wanted = r.try(() => {
    r.eat(
      "the final size",
      "the file size",
      "the size",
      "file size",
      "size",
      "final size",
    );
    r.eat("ensure", "can", "could", "should", "must");
    const list = r.nouns();
    r.eat("can", "could", "may");
    r.eat("that", "which");
    r.eat(
      "should be",
      "must be",
      "needs to be",
      "has to be",
      "to be",
      "is",
      "are",
      "should",
      "must",
      "be",
      "need to be",
      "stays",
      "ends up",
      "comes out",
      "come in",
      "comes in",
    );
    const a = amount(r);
    if (!a || (!a.kb && !list.length)) return null;
    return { do: "compress", things: list, ...a } as Body;
  });
  if (wanted) return wanted;
  // "a bit smaller", "smaller please"
  const less = r.try<Body>(() => {
    r.eat(
      "even",
      "much",
      "a lot",
      "way",
      "a bit",
      "a little",
      "slightly",
      "still",
    );
    if (!r.eat("smaller", "lighter", "tinier") || !ends(r)) return null;
    return { do: "grow", things: [], way: "smaller" };
  });
  if (less) return less;
  // "…, logo last": the order for the file being put together.
  if (
    previous?.do === "merge" ||
    (previous?.do === "convert" && previous.format === "pdf")
  ) {
    const order = r.try(() => {
      const noun = r.noun();
      r.eat("goes", "comes", "should be", "should come", "should go", "being");
      const where =
        noun &&
        r.eat("1th", "last", "at the end", "at the start", "at the beginning");
      return where ? { noun, where } : null;
    });
    if (order) {
      const end = /last|end/.test(order.where);
      Object.assign(
        previous,
        { do: "merge" },
        end ? { last: order.noun } : { first: order.noun },
      );
      return { do: "note", text: "" };
    }
  }
  // "the last presentation should become a PDF"
  const turned = r.try<Body>(() => {
    const list = r.nouns();
    if (
      !list.length ||
      !r.eat(
        "should become",
        "should be",
        "must be",
        "must become",
        "needs to be",
        "need to be",
        "has to be",
        "have to be",
        "to become",
        "becomes",
        "become",
      )
    )
      return null;
    r.eat("in", "saved as", "converted to", "turned into", "exported as");
    const f = r.format();
    return f && ends(r)
      ? { do: "convert", things: list, format: f.format, single: f.single }
      : null;
  });
  if (turned) return turned;
  // "page 4 should be the second page", "the green one goes before page 4"
  const stated = r.try<Body>(() => {
    const pages = r.pages({ to: false });
    const list = pages ? [] : r.nouns();
    if (!pages && !list.length) return null;
    const how = r.eat(...BELONGS);
    if (!how) return null;
    const s =
      (/(?:be|become|becomes)$/.test(how) ? becomes(r) : null) ??
      spot(r, list.length > 1) ??
      becomes(r) ??
      edge(r);
    if (!s || (s.page === undefined && !s.pages && !s.anchor)) return null;
    return pages
      ? { do: "move", pages, spot: { ...s, as: "to" } }
      : { do: "insert", things: list, spots: [s] };
  });
  if (stated) return stated;
  // "a PDF of this letter", "WebP versions of all images"
  const version = r.try<Body>(() => {
    const f = r.format();
    if (!f || !r.eat("of", "from", "with", "containing", "out of")) return null;
    const list = r.nouns();
    return list.length
      ? {
          do: "convert",
          things: list,
          format: f.format,
          single: f.single,
          separate: f.plural,
        }
      : null;
  });
  if (version) return version;
  if (previous?.do === "insert" || previous?.do === "move") {
    const hit = r.try<Body>(() => {
      const isPages = previous.do === "move" && previous.pages;
      if (isPages) {
        const pages = r.pages({ bare: true, to: false });
        if (pages) {
          const s = spot(r) ?? bareSpot(r);
          return s ? { do: "move", pages, spot: s } : null;
        }
      }
      const inherit = previous.things?.[0]?.base ?? "image";
      const list = r.nouns(inherit);
      if (!list.length) return null;
      const s = spot(r, list.length > 1);
      if (!s) return null;
      // "the other on 7th": keep the way the first one was placed when nothing else is said.
      const before =
        previous.do === "insert" ? previous.spots[0] : previous.spot;
      if (s.as === "to" && before) s.as = before.as;
      return previous.do === "insert"
        ? { do: "insert", things: list, spots: [s] }
        : { do: "move", things: list, spot: s };
    });
    if (hit) return hit;
  }
  if (previous?.do === "remove" && previous.pages) {
    const pages = r.try(() => r.pages({ bare: true }));
    if (pages) return { do: "remove", pages };
  }
  if (previous?.do === "background" || previous?.do === "metadata") {
    const more = r.try(() =>
      r.eat("metadata")
        ? "metadata"
        : r.eat("background", "backgrounds")
          ? "background"
          : null,
    );
    if (more) return { do: more as "metadata", things: from(r) };
  }
  // "images to pdf", "this as a Word document", "only pages 1-3"
  const pages = r.try(() => {
    const only = r.at("only", "just");
    const p = r.pages();
    if (!p || p.selected || p.current) return null;
    const f = r.try(() =>
      r.eat("as", "to", "into", "in") ? r.format() : null,
    );
    if (f)
      return {
        do: "convert",
        things: [],
        pages: p,
        format: f.format,
        separate: f.plural,
      } as Body;
    const tail = r.eat("only", "please");
    return only || tail || (!frames.length && ends(r))
      ? ({ do: "keep", pages: p } as Body)
      : null;
  });
  if (pages) return pages;
  const convert = r.try<Body>(() => {
    const list = r.nouns();
    if (!r.eat("as", "to", "into", "in", "2")) return null;
    const f = r.format();
    if (!f) return null;
    return {
      do: "convert",
      things: list,
      format: f.format,
      single: f.single,
      separate: f.plural,
      ...ocr(r),
    };
  });
  if (convert) return convert;
  const size = r.try(() => {
    const list = r.nouns();
    r.eat("should be", "must be", "to be", "in");
    const p = pixels(r);
    return p && (p.width || p.height)
      ? ({ do: "resize", things: list, ...p } as Body)
      : null;
  });
  if (size) return size;
  // "blue image as page 2": a picture and the page it should become.
  return r.try<Body>(() => {
    const list = r.nouns();
    if (!list.length || list.some((n) => n.pronoun)) return null;
    const s = spot(r, list.length > 1);
    const placed = s && (s.page !== undefined || s.pages);
    return placed && (s.as !== "to" || s.anchor) && ends(r)
      ? { do: "insert", things: list, spots: [s] }
      : null;
  });
}
const BELONGS = [
  "should go",
  "should be",
  "should come",
  "should become",
  "should sit",
  "should move",
  "must go",
  "must be",
  "needs to go",
  "need to go",
  "needs to be",
  "need to be",
  "goes",
  "go",
  "belongs",
  "belong",
  "comes",
  "to go",
  "to be",
  "will be",
  "becomes",
  "become",
  "has to be",
  "has to go",
  "gets",
  "is going",
];
/** "… should be the second page". */
function becomes(r: Reader): Spot | null {
  const p = onePage(r);
  return p === null ? null : { as: "new", page: p };
}
/** "48 to 41": the destination after a bare number. */
function bareSpot(r: Reader): Spot | null {
  return r.try(() => {
    if (!r.eat("to", "into", "at")) return null;
    r.eat("the");
    r.eat("page", "slide", "position");
    const p = r.position();
    if (p === null) return null;
    r.eat("page", "slide", "position", "place", "spot");
    return { as: "to", page: p } as Spot;
  });
}
const ocr = (r: Reader) =>
  r.eat("using ocr", "with ocr", "via ocr", "by ocr", "through ocr")
    ? { ocr: true }
    : {};

function byVerb(
  r: Reader,
  verb: string,
  frames: Frame[],
): Body | Body[] | null {
  switch (verb) {
    case "undo":
    case "redo":
      return null;
    case "add":
    case "insert":
    case "place":
    case "put":
    case "attach":
    case "append":
    case "include":
    case "set":
    case "use":
    case "stick":
    case "pop":
      return insert(r, verb);
    case "drop":
    case "cut":
    case "trim":
    case "strip":
    case "clear":
    case "remove":
    case "delete":
    case "erase":
    case "discard":
      if (verb === "drop") {
        const placed = r.try(() => {
          const hit = insert(r, verb);
          return hit &&
            !Array.isArray(hit) &&
            hit.do === "insert" &&
            hit.spots.length
            ? hit
            : null;
        });
        if (placed) return placed;
      }
      if (
        (verb === "cut" || verb === "clear" || verb === "trim") &&
        (r.eat("down") ||
          r.at("the file size", "file size", "the size", "its size", "size"))
      )
        return compress(r, verb);
      if (verb === "cut" || verb === "trim") {
        const short = shorten(r);
        if (short) return short;
      }
      r.eat("off", "out", "away");
      // "keep pages 1-10 and drop the rest"
      if (
        frames.some((f) => f.do === "keep") &&
        r.try(
          () =>
            r.eat(
              "the rest",
              "everything else",
              "the others",
              "all others",
              "all the others",
              "the other pages",
              "all other pages",
              "the remaining pages",
              "the rest of the pages",
              "the rest of it",
            ) && ends(r),
        )
      )
        return { do: "note", text: "" };
      return remove(r);
    case "move":
    case "shift":
    case "relocate":
    case "reorder":
    case "take":
    case "bring":
    case "send":
      return move(r, verb);
    case "swap":
    case "exchange":
    case "switch":
      return swap(r);
    case "alternate":
    case "interleave": {
      r.eat("the");
      r.eat("pages", "slides", "page", "slide");
      r.eat("from", "between", "of", "in");
      const list = r.nouns("presentation");
      return { do: "alternate", a: 1, b: 2, things: list };
    }
    case "reverse": {
      const order = () =>
        r.eat(
          "the order of",
          "order of",
          "order",
          "the order",
          "the page order",
          "page order",
          "the slide order",
          "slide order",
          "the order of the pages in",
          "the order of the slides in",
        );
      order();
      const p = r.pages();
      order();
      const list = p?.source ? [p.source] : p ? [] : things(r);
      if (!list.length) list.push(...from(r));
      order();
      r.eat("order", "pages", "slides");
      return { do: "reverse", things: list };
    }
    case "duplicate":
    case "copy":
      return copy(r);
    case "compress":
    case "shrink":
    case "squeeze":
    case "lower":
    case "reduce":
      return compress(r, verb);
    case "resize":
    case "scale":
      return resize(r);
    case "convert":
    case "change":
    case "turn":
    case "export":
    case "save":
    case "generate":
    case "build":
    case "create":
    case "make":
    case "give":
    case "get":
    case "keep":
    case "extract":
    case "pull":
    case "leave":
      return versatile(r, verb);
    case "merge":
    case "combine":
    case "join":
    case "stitch":
    case "concatenate":
    case "consolidate":
      return merge(r, verb);
    case "split":
    case "separate":
    case "break":
    case "divide":
      return split(r);
    case "zip":
    case "pack":
    case "bundle": {
      r.eat("up");
      const list = things(r);
      r.eat("up", "together", "all");
      r.eat(
        "in a zip",
        "into a zip",
        "in zip",
        "into zip",
        "in one zip",
        "into one zip",
        "to zip",
        "as a zip",
        "into a single zip",
        "in a single zip",
        "in a zip file",
        "into a zip file",
        "up",
        "together",
      );
      r.eat("up", "together");
      return { do: "zip", things: list };
    }
    case "open": {
      // "open this as an Excel file"
      const as = r.try<Body>(() => {
        const list = r.nouns();
        const f = list.length && r.eat("as", "in", "with") ? r.format() : null;
        return f
          ? { do: "convert", things: list, format: f.format, single: f.single }
          : null;
      });
      return as ?? { do: "unzip", things: things(r) };
    }
    case "unzip":
    case "unpack":
      return { do: "unzip", things: things(r) };
    case "rotate":
      return rotate(r);
    case "flip":
    case "mirror":
      return flip(r);
    case "crop":
      return crop(r);
    case "protect":
    case "encrypt":
    case "lock":
      return protect(r, things(r));
    case "unlock":
    case "decrypt": {
      const list = things(r);
      return unlock(r, list);
    }
    case "watermark":
    case "stamp": {
      // "stamp the logo onto page 1, bottom left"
      const placed =
        verb === "stamp" &&
        r.try(() => {
          const hit = insert(r, "place");
          return hit &&
            !Array.isArray(hit) &&
            hit.do === "insert" &&
            hit.spots.some((s) => s.page !== undefined)
            ? hit
            : null;
        });
      if (placed) return placed;
      const list = things(r);
      r.eat("with", "as", "using", "saying", "that says");
      r.eat("the");
      r.eat("text", "word", "words");
      return watermark(r, list);
    }
    case "number": {
      const p = r.pages();
      const list = p?.source ? [p.source] : things(r);
      if (!list.length) list.push(...from(r));
      return numbers(r, list);
    }
    case "replace":
      return replace(r);
    case "clean":
    case "format": {
      r.eat("up");
      // "clean the hidden metadata from this document"
      const hidden = r.try(() => {
        const hit = remove(r);
        return hit && !Array.isArray(hit) && hit.do === "metadata" ? hit : null;
      });
      if (hidden) return hidden;
      return { do: "tool", tool: verb, things: things(r), params: {} };
    }
    case "sort":
    case "organize":
    case "rename":
      throw new Unsupported(
        verb === "rename"
          ? "Rename the file when you download it. FileGPT doesn’t rename files from an instruction yet."
          : "Say the exact order you want, for example “move page 5 to position 2”.",
      );
  }
  return null;
}

/** "trim the document to the first 8 pages", "cut the PDF in half". */
function shorten(r: Reader): Body | null {
  return r.try<Body>(() => {
    const list = r.nouns();
    const n = list.length ? parts(r) : null;
    if (n) return { do: "split", things: list, parts: n };
    if (!r.eat("down to", "to")) return null;
    r.eat("just", "only");
    const pages = r.pages();
    if (!pages) return null;
    return {
      do: "keep",
      pages: list[0] && !pages.source ? { ...pages, source: list[0] } : pages,
    };
  });
}
/** Adjectives a page or row can be picked by, once its content has been read. */
const EMPTY = ["blank", "empty"];
const REPEATED = [
  "duplicate",
  "duplicated",
  "repeated",
  "repeating",
  "identical",
  "repeat",
];
const PAGES = ["pages", "page", "slides", "slide"];
const ROWS = ["rows", "row", "lines", "line", "entries", "records"];

/** "all the blank pages", "empty and duplicate rows", "slides that are repeated". */
function unwanted(r: Reader): Body[] | null {
  return r.try(() => {
    while (r.eat("all", "the", "any", "every", "each", "of", "completely"));
    const kinds = new Set<"blank" | "duplicate">();
    const adjectives = () => {
      for (;;) {
        r.eat("completely", "totally", "fully", "any", "all", "the");
        if (r.eat(...EMPTY)) kinds.add("blank");
        else if (r.eat(...REPEATED)) kinds.add("duplicate");
        else return;
        r.eat("and also", "and", "or", ",");
      }
    };
    adjectives();
    const early = kinds.size > 0;
    const what = r.eat(...PAGES) ? "pages" : r.eat(...ROWS) ? "rows" : null;
    if (!what) return null;
    if (!early) {
      if (!r.eat("that are", "which are", "that is", "which is")) return null;
      adjectives();
      if (!kinds.size) return null;
    } else {
      // "the blank pages and the duplicate pages"
      r.try(() => {
        const before = kinds.size;
        if (!r.eat("and", "or", ",")) return null;
        adjectives();
        return (
          kinds.size > before && r.eat(...(what === "pages" ? PAGES : ROWS))
        );
      });
    }
    const list = from(r);
    if (!list.length) r.eat("in here", "from here", "in it", "from it");
    if (what === "rows")
      return [
        {
          do: "tool",
          tool: "clean",
          things: list,
          params: {
            empty: kinds.has("blank"),
            duplicates: kinds.has("duplicate"),
          },
        },
      ];
    return [...kinds].map((find) => ({ do: "found", find, things: list }));
  });
}

/** Words before "slide" that say which one by place, state or kind, not by its title. */
const NOT_TITLE = new Set(
  words(
    `first last next previous second third other others another same this that these those every
     each all any both either selected current blank empty duplicate duplicated repeated repeating
     identical new whole entire single middle final opening ending beginning end start front back
     image images logo video audio document presentation pdf file files spreadsheet zip word excel
     one two three four five six seven eight nine ten and or of in on at to from with without
     title master hidden only few couple some more extra unwanted unused it its me my out off
     a an some many most several random wrong extra odd even everything anything nothing something after before between except excluding until till through
     than as by for up down above below under over about into onto near inside outside which who
     what where when is are was has have be not no if so then them they their there here onwards
     background text page pages slide slides size number numbers landscape portrait`,
  ),
);
/** "the conclusion slide", "the slide titled “Next steps”". */
function titled(r: Reader): string | null {
  return r.try(() => {
    r.eat("the", "my", "our");
    if (r.eat("slide", "page")) {
      if (!r.eat("titled", "called", "named", "with the title", "with title"))
        return null;
      return r.string();
    }
    const quoted = r.string();
    if (quoted) return r.eat("slide", "page") ? quoted : null;
    const said: string[] = [];
    while (
      said.length < 5 &&
      /^[a-z][a-z'&-]*$/.test(r.word) &&
      !NOT_TITLE.has(r.word) &&
      !r.vocabulary.has(r.word)
    )
      said.push(r.words[r.i++]!);
    return said.length && r.eat("slide", "page") ? said.join(" ") : null;
  });
}

function remove(r: Reader): Body | Body[] | null {
  const picked = unwanted(r);
  if (picked) return picked;
  const title = titled(r);
  if (title) return { do: "found", find: "titled", title, things: from(r) };
  const target = (...names: string[]) =>
    r.try(() => {
      while (
        r.eat(
          "the",
          "all",
          "their",
          "its",
          "any",
          "all the",
          "both",
          "these",
          "this",
          "white",
          "image",
          "images",
          "these images",
          "hidden",
          "document",
          "file",
          "each",
          "every",
          "personal",
          "my",
        )
      );
      const owner = r.try(() => {
        const list = r.nouns();
        return list.length && r.at(...names) ? list : null;
      });
      if (!r.eat(...names)) return null;
      return owner ?? (from(r) as Noun[]);
    });
  const background = target("background", "backgrounds");
  if (background) {
    const both = r.try(
      () => r.eat("and", ",") && r.eat("metadata", "the metadata"),
    );
    return both
      ? [
          { do: "background", things: background },
          { do: "metadata", things: from(r) },
        ]
      : { do: "background", things: background };
  }
  const meta = target(
    "metadata",
    "meta data",
    "hidden data",
    "hidden metadata",
    "metadata data",
    "metadata information",
    "metadata info",
    "metadata tags",
    "author information",
    "author info",
    "properties",
    "location data",
    "location info",
    "location information",
    "gps data",
    "gps location",
    "gps coordinates",
    "gps info",
    "gps",
    "geotag",
    "geotags",
    "location",
    "personal information",
    "personal info",
    "personal data",
    "information",
  );
  if (meta) return { do: "metadata", things: meta };
  const password = target(
    "password",
    "password protection",
    "protection",
    "encryption",
    "security",
    "restrictions",
  );
  if (password) return unlock(r, password);
  const comments = target("comments", "comment");
  if (comments)
    return { do: "tool", tool: "comments", things: comments, params: {} };
  const repeats = target("duplicates", "repeats", "duplicate entries");
  if (repeats)
    return {
      do: "tool",
      tool: "clean",
      things: repeats,
      params: { empty: false, duplicates: true },
    };
  for (const what of [
    "watermark",
    "watermarks",
    "page numbers",
    "page number",
    "annotations",
    "signature",
    "text",
    "header",
    "footer",
    "headers",
    "footers",
    "links",
    "highlights",
    "people",
    "person",
    "noise",
    "shadow",
    "shadows",
    "red eye",
    "animations",
    "macros",
    "audio",
  ])
    if (
      r.try(
        () => (
          r.eat("the", "all", "any", "all the"),
          r.eat(what) && (ends(r) || r.at("from", "in", "on", "of"))
        ),
      )
    )
      throw new Unsupported(
        `FileGPT can’t remove ${what} that are already part of a file. Your files are unchanged.`,
      );
  const pages = r.pages({ bare: true });
  if (pages) {
    // "remove everything except pages 2-4"
    if (pages.all && pages.except) return { do: "keep", pages: pages.except };
    return { do: "remove", pages };
  }
  const everything = r.try(() => {
    if (!r.eat("everything", "all", "all the others", "the rest")) return null;
    if (!r.eat("except", "but", "except for", "other than", "apart from"))
      return null;
    return r.pages({ bare: true });
  });
  if (everything) return { do: "keep", pages: everything };
  const list = things(r);
  if (!list.length) return null;
  r.try(() => {
    r.eat("from", "on", "off");
    return onePage(r);
  });
  r.eat("from the list", "from the workspace", "from here");
  return { do: "remove", things: list };
}

function insert(r: Reader, verb: string): Body | Body[] | null {
  // "put the summary slide at the end" moves a slide that is already there.
  const own = r.try(() => {
    if (!/^(?:put|place|stick)$/.test(verb)) return null;
    const title = titled(r);
    const s = title ? (spot(r) ?? bareSpot(r) ?? edge(r)) : null;
    return title && s?.page !== undefined && !s.anchor ? { title, s } : null;
  });
  if (own)
    return {
      do: "found",
      find: "titled",
      title: own.title,
      things: [],
      spot: own.s,
    };
  const blank = r.try(() => {
    r.eat("a", "an", "the", "one");
    const n = r.number() ?? 1;
    r.eat("new", "extra");
    if (!r.eat("blank", "empty")) return null;
    if (!r.eat("page", "pages", "slide", "slides")) return null;
    return { count: n };
  });
  if (blank)
    return { do: "blank", count: blank.count, spot: spot(r) ?? undefined };
  if (
    r.try(
      () => (
        r.eat("a", "the"),
        r.eat("password", "password protection", "encryption", "security")
      ),
    )
  ) {
    const text = r.string() ?? wordAfter(r, "of", "is", "as");
    const list = from(r);
    return protect(r, list, text);
  }
  if (
    r.try(
      () => (
        r.eat("a", "the", "my"),
        r.eat("watermark", "stamp", "text watermark")
      ),
    )
  ) {
    r.eat(
      "saying",
      "that says",
      "with the text",
      "with text",
      "reading",
      "that reads",
      "with the word",
      "with the words",
      "of",
      "with",
    );
    const text = r.string() ?? null;
    const list = from(r, "over", "across");
    return watermark(r, list, text);
  }
  const stamped = r.try(() => {
    r.eat("a", "the");
    const text =
      r.string() ??
      (/^(?:draft|confidential|copy|sample|approved|final)$/.test(r.word)
        ? r.words[r.i++]!.toUpperCase()
        : null);
    if (
      !text ||
      !r.eat("as a watermark", "as watermark", "watermark", "as the watermark")
    )
      return null;
    return { text };
  });
  if (stamped) return watermark(r, from(r), stamped.text);
  if (
    r.try(
      () => (
        r.eat("the", "some"),
        r.eat(
          "page numbers",
          "page numbering",
          "page number",
          "slide numbers",
          "numbers",
          "numbering",
          "pagination",
        )
      ),
    )
  ) {
    const list = from(r);
    return numbers(r, list);
  }
  if (r.eat("ocr")) return { do: "ocr", things: from(r) };
  // "put them in a ZIP", "put these together"
  const packed = r.try<Body>(() => {
    const list = things(r);
    if (
      r.eat(
        "in a zip",
        "into a zip",
        "in zip",
        "into zip",
        "in one zip",
        "into one zip",
        "in a single zip",
        "into a single zip",
        "in a zip file",
        "into a zip file",
        "in the zip",
        "into the zip",
        "to a zip",
        "to zip",
      )
    )
      return { do: "zip", things: list };
    if (
      r.eat(
        "together",
        "into one file",
        "into one pdf",
        "into a single file",
        "in one pdf",
        "in a single pdf",
        "into a single pdf",
        "in one file",
        "into a pdf",
        "in a pdf",
        "together into one pdf",
        "together in one pdf",
        "together into a pdf",
        "together as one pdf",
        "into one document",
        "in one document",
        "in a single document",
        "into a single document",
        "in 1 document",
        "in 1 file",
        "in 1 pdf",
        "into 1 document",
        "into 1 file",
        "into 1 pdf",
        "into one",
      )
    ) {
      return {
        do: "merge",
        things: list,
        ...(/pdf/.test(r.since(r.i - 2)) ? { format: "pdf" as const } : {}),
      };
    }
    return null;
  });
  if (packed) return packed;
  // "put page 3 first": rearranging, not inserting
  const paged = r.try<Body>(() => {
    const pages = r.pages({ bare: false, to: false });
    if (!pages) return null;
    if (
      pages.all &&
      r.eat(
        "in reverse order",
        "in reverse",
        "in the reverse order",
        "in the opposite order",
        "backwards",
      )
    )
      return { do: "reverse", things: pages.source ? [pages.source] : from(r) };
    const s = spot(r) ?? bareSpot(r) ?? edge(r);
    return s ? { do: "move", pages, spot: s } : null;
  });
  if (paged) return paged;
  const list = r.nouns();
  if (!list.length) return null;
  const s =
    spot(r, list.length > 1 || !!list[0]!.plural || !!list[0]!.count) ??
    edge(r);
  const more = s ? r.try(() => secondSpot(r, s)) : null;
  if (!s && verb === "append")
    return { do: "insert", things: list, spots: [{ as: "new", page: "last" }] };
  if (s && verb === "append" && s.page === undefined && !s.pages)
    Object.assign(s, { as: "new", page: "last" });
  if (!s && (verb === "use" || verb === "include" || verb === "set"))
    return null;
  return {
    do: "insert",
    things: list,
    spots: more ? [s!, more] : s ? [s] : [],
  };
}
/** "put it on page 2 and on page 5" */
function secondSpot(r: Reader, first: Spot): Spot | null {
  if (!r.eat("and", "and also", ", and")) return null;
  if (!r.at("on", "at", "as", "after", "before", "to", "page", "slide"))
    return null;
  const s = spot(r);
  if (!s || s.page === undefined || !ends(r)) return null;
  return {
    ...s,
    as: s.as === "to" ? first.as : s.as,
    anchor: s.anchor ?? first.anchor,
  };
}
/** "put the logo first", "move page 9 last". */
function edge(r: Reader): Spot | null {
  return r.try(() => {
    r.eat("the");
    const w = r.eat("1th", "last", "up front", "at the top");
    if (!w || !(ends(r) || r.at("in", "of"))) return null;
    const out: Spot = { as: "new", page: w === "last" ? "last" : 1 };
    r.try(() => r.eat("in", "of") && docNoun(r, out));
    return out;
  });
}

function move(r: Reader, verb: string): Body | Body[] | null {
  // "bring it under 2 MB", "take it down to 500 KB"
  const smaller = r.try<Body>(() => {
    const sized = r.eat(
      "the size of",
      "the file size of",
      "the size",
      "the file size",
      "its size",
      "its file size",
      "file size",
    );
    const list = sized && !sized.endsWith("of") ? [] : r.nouns();
    r.eat("down");
    const a = amount(r);
    return a?.kb || a?.ratio ? { do: "compress", things: list, ...a } : null;
  });
  if (smaller) return smaller;
  const zip = r.try<Body>(() => {
    const list = r.nouns();
    return r.eat("in a zip", "into a zip", "in zip", "into zip", "to a zip")
      ? { do: "zip", things: list }
      : null;
  });
  if (zip) return zip;
  if (verb === "take" && r.eat("out", "away", "off")) return remove(r);
  const pages = r.try(() => {
    // "pages 3 to 5 to the end" is a range, "page 3 to 5" a destination.
    const range = r.try(() => {
      const p = r.pages({ bare: true, to: true });
      return p &&
        (r.at(
          "to",
          "before",
          "after",
          "at",
          "into",
          "between",
          "behind",
          "in front of",
          "ahead of",
          "up",
          "and put",
          ",",
        ) ||
          edgeAhead(r))
        ? p
        : null;
    });
    return range ?? r.pages({ bare: true, to: false });
  });
  const then = () =>
    r.try(() =>
      r.eat(
        "so it comes",
        "so that it comes",
        "so it goes",
        "so it sits",
        "so that it sits",
        "so it ends up",
        "and put it",
        "and place it",
        "and move it",
        "and insert it",
        "and drop it",
        "and put them",
        "and move them",
        ", put it",
        "and make it",
        "and stick it",
        "and place them",
        "and bring it",
        "put it",
        "place it",
      )
        ? true
        : null,
    );
  if (pages) {
    then();
    const step = steps(r);
    if (step) {
      const at = pages.ranges[0]?.[0];
      if (typeof at !== "number" || at < 1 || pages.ranges.length > 1)
        throw new Trouble("Which position should it move to?");
      if (at + step < 1)
        throw new Trouble(`Page ${at} can’t move that far towards the start.`);
      return { do: "move", pages, spot: { as: "to", page: at + step } };
    }
    const way = r.eat("up", "down");
    if (way) {
      r.eat(
        "one",
        "1",
        "by one",
        "a page",
        "one page",
        "one position",
        "one spot",
      );
      const at = pages.ranges[0]?.[0];
      if (typeof at !== "number" || at < 1 || pages.ranges.length > 1)
        throw new Trouble("Which position should it move to?");
      return {
        do: "move",
        pages,
        spot: { as: "to", page: way === "up" ? Math.max(1, at - 1) : at + 1 },
      };
    }
    const s = spot(r) ?? bareSpot(r) ?? edge(r);
    if (!s || s.page === undefined)
      throw new Trouble(
        "Where should that page go? Name a position, such as “position 2” or “the end”.",
      );
    return { do: "move", pages, spot: s };
  }
  if (r.at("to", "at", "before", "after")) {
    // "move to position 4"
    const s = spot(r);
    if (s) return { do: "move", things: [], spot: s };
  }
  const title = titled(r);
  if (title) {
    const list = r.at("in", "of", "from") ? from(r) : [];
    then();
    const s = spot(r) ?? bareSpot(r) ?? edge(r);
    if (!s || s.page === undefined)
      throw new Trouble(
        "Where should it go? Name a position, such as “position 2” or “the end”.",
      );
    return { do: "found", find: "titled", title, things: list, spot: s };
  }
  const list = r.nouns();
  if (!list.length) return null;
  then();
  const nudge = r.try(() => {
    r.eat("slightly", "a bit", "a little", "a little bit", "more");
    r.eat("to the");
    const way = r.eat("left", "right");
    r.eat("a bit", "slightly", "a little");
    return way && ends(r) ? (way as "left" | "right") : null;
  });
  if (nudge) return { do: "nudge", things: list, way: nudge };
  const step = steps(r);
  if (step) return { do: "move", things: list, spot: { as: "to", by: step } };
  const s = spot(r, list.length > 1) ?? bareSpot(r) ?? edge(r);
  if (!s)
    throw new Trouble(
      "Where should it go? Name a page, such as “page 4” or “the last page”.",
    );
  return { do: "move", things: list, spot: s };
}
/** "one page forward", "2 slides back", "to the next page": later pages count up. */
const steps = (r: Reader): number | null =>
  r.try(() => {
    const way = (w: string) =>
      /^(?:forward|forwards|ahead|later|further|next|after)$/.test(w)
        ? 1
        : /^(?:back|backward|backwards|earlier|previous|before)$/.test(w)
          ? -1
          : 0;
    if (r.eat("to the", "onto the", "on to the", "to")) {
      const sign = way(r.word);
      if (!sign || !/^(?:next|previous)$/.test(r.word)) return null;
      r.i++;
      return r.eat("page", "slide") && ends(r) ? sign : null;
    }
    // "forward by one page"
    let sign = way(r.word);
    if (sign) r.i++;
    r.eat("by");
    // "the image one page forward": the noun may have taken "one" along.
    const taken =
      !sign && /^(?:page|slide)$/.test(r.word) && r.words[r.i - 1] === "one";
    const n =
      taken || /^(?:one|a|an)$/.test(r.word)
        ? 1
        : /^\d{1,3}$/.test(r.word)
          ? Number(r.word)
          : 0;
    if (!n) return null;
    if (!taken) r.i++;
    if (!r.eat("page", "pages", "slide", "slides", "position", "positions"))
      return null;
    if (!sign) {
      sign = way(r.word);
      if (!sign) return null;
      r.i++;
    }
    return ends(r) ? sign * n : null;
  });
const edgeAhead = (r: Reader) => /^(?:1th|last)$/.test(r.word);

function swap(r: Reader): Body | null {
  const text = r.try(() => {
    r.eat("the", "all", "every");
    r.eat("word", "text", "name", "phrase", "words");
    return r.word.startsWith("str:") ? replace(r) : null;
  });
  if (text) return text;
  const a = r.pages({ bare: true, to: false });
  if (a && a.ranges.length === 2)
    return {
      do: "swap",
      a: a.ranges[0]![0],
      b: a.ranges[1]![0],
      source: a.source,
    };
  if (a && a.ranges.length === 1) {
    if (!r.eat("with", "and", "for", "to")) return null;
    const b = onePage(r) ?? r.pages({ bare: true })?.ranges[0]?.[0];
    if (b === undefined || b === null) return null;
    const source =
      a.source ??
      r.try(() => (r.eat("of", "in", "from") ? r.noun() : null)) ??
      undefined;
    return { do: "swap", a: a.ranges[0]![0], b, source };
  }
  return null;
}

function copy(r: Reader): Body | null {
  const pages = r.pages({ bare: true, to: false });
  if (!pages) return null;
  r.eat(
    "and place it",
    "and put it",
    "and insert it",
    "and move it",
    ", place it",
    "and paste it",
    "and add it",
  );
  const s = spot(r) ?? bareSpot(r) ?? undefined;
  return { do: "copy", pages, spot: s };
}

function compress(r: Reader, verb: string): Body | Body[] | null {
  r.eat("down");
  // "reduce the size of the PDF", "reduce the file size"
  const sized = r.eat(
    "the file size of",
    "the size of",
    "file size of",
    "size of",
    "the weight of",
    "file weight",
    "the file weight",
    "the file size",
    "the size",
    "file size",
    "its size",
    "their size",
    "its file size",
    "the size down",
    "size",
  );
  // Pictures are what document compression changes. Text and drawings stay as they are.
  const inside = r.try(() => {
    r.eat("only", "just");
    r.eat("all the", "the", "all");
    if (!r.eat("images", "image")) return null;
    r.eat("only");
    if (!r.eat("inside", "in", "within", "of", "from")) return null;
    const list = r.nouns();
    return list.length &&
      list.every((n) => n.base !== "zip" && n.base !== "image")
      ? list
      : null;
  });
  if (inside) {
    r.eat("only");
    return { do: "compress", things: inside, ...amount(r) };
  }
  // A pronoun before a size is the source. Let the noun reader consume it
  // before looking for an amount, or a singular request could affect all files.
  const early = sized || r.at("it", "them") ? null : amount(r);
  if (sized === undefined) r.eat("the quality of");
  const list = r.nouns();
  const suffix = list.length
    ? r.eat("file size", "size", "'s size")
    : r.eat("file size", "size");
  // "shrink this image to 800 px wide" is a resize
  if (
    r.try(() => {
      r.eat(...UNDER);
      return r.number() !== null && ends(r);
    })
  )
    throw new Trouble(
      "Is that KB or MB? Add the unit, for example “under 500 KB”.",
    );
  const wide = r.try<Body>(() => {
    const p = pixels(r);
    return p?.width || p?.height ? { do: "resize", things: list, ...p } : null;
  });
  if (wide) return wide;
  r.eat("until it is", "until it's", "till it is", "so");
  const a = { ...early, ...amount(r) };
  // "for the exam portal" is where the file goes, not which file it is.
  const trailing = r.at("from", "in", "for") ? from(r) : [];
  const things = list.length ? list : trailing;
  // "Cut the size in half" can mean dimensions or file size for a photo.
  // Explicit compression and file-size requests already identify the unit.
  if (
    a.ratio === 0.5 &&
    !a.kb &&
    !a.level &&
    verb !== "compress" &&
    (sized ?? suffix)?.includes("size") &&
    !sized?.includes("file") &&
    !suffix?.includes("file")
  )
    return { do: "half", things };
  return { do: "compress", things, ...a };
}

function resize(r: Reader): Body | null {
  const list = r.nouns();
  const p = pixels(r);
  if (p) return { do: "resize", things: list, ...p };
  const a = amount(r);
  if (a?.kb) return { do: "compress", things: list, ...a };
  if (r.eat("smaller", "down"))
    return { do: "grow", things: list, way: "smaller" };
  if (r.eat("larger", "bigger", "up"))
    return { do: "grow", things: list, way: "larger" };
  throw new Trouble(
    "What size should it be? For example “1080 px wide” or “800x600”.",
  );
}

const CLOCK: [string[], number][] = [
  [["upside down", "by half a turn", "around completely"], 180],
  [
    [
      "counterclockwise",
      "anticlockwise",
      "anti clockwise",
      "counter clockwise",
      "to the left",
      "left",
      "to left",
    ],
    270,
  ],
  [
    [
      "clockwise",
      "to the right",
      "right",
      "to right",
      "sideways",
      "to landscape",
      "landscape",
      "to portrait",
      "portrait",
      "a quarter turn",
      "by a quarter turn",
    ],
    90,
  ],
];
function rotate(r: Reader): Body | null {
  let angle: number | null = null,
    turn: number | null = null;
  const read = () => {
    for (;;) {
      const mark = r.i;
      r.eat("by", "a", "of");
      const deg =
        r.value("deg") ??
        (/^(?:90|180|270)$/.test(r.word) ? r.words[r.i++]! : null);
      if (deg) {
        angle = Number(deg);
        r.eat("degrees");
        continue;
      }
      r.i = mark;
      const hit = CLOCK.find(([list]) => r.at(...list));
      if (hit) {
        r.eat(...hit[0]);
        turn = hit[1];
        continue;
      }
      break;
    }
  };
  read();
  const pages = r.pages({ bare: false });
  const list = pages?.source ? [pages.source] : pages ? [] : r.nouns();
  read();
  if (!pages && !list.length) r.nouns();
  const value =
    angle === null ? (turn ?? 90) : turn === 270 ? 360 - angle : angle;
  if (![90, 180, 270].includes(value))
    throw new Trouble(
      "Pages and images can be rotated by 90, 180 or 270 degrees.",
    );
  return {
    do: "rotate",
    things: list,
    pages: pages ?? undefined,
    angle: value,
  };
}
function flip(r: Reader): Body | null {
  if (
    r.eat(
      "the order of the pages",
      "the order of the slides",
      "the order of pages",
      "the order of slides",
      "the order",
      "the page order",
      "the slide order",
      "order",
    )
  )
    return { do: "reverse", things: from(r) };
  const pages = r.try(() => r.pages());
  if (pages)
    return r.eat("upside down")
      ? { do: "rotate", things: [], pages, angle: 180 }
      : null;
  const list = r.nouns();
  if (r.eat("upside down")) return { do: "rotate", things: list, angle: 180 };
  const axis = r.eat(
    "vertically",
    "vertical",
    "top to bottom",
    "on the vertical axis",
  )
    ? "vertical"
    : "horizontal";
  if (axis === "horizontal")
    r.eat("horizontally", "horizontal", "left to right", "sideways");
  return { do: "flip", things: list, axis };
}
function crop(r: Reader): Body | null {
  const list = r.nouns();
  r.eat("down");
  const start = r.i;
  r.eat("to", "into", "as", "at");
  r.eat("a", "an", "the", "exactly");
  const body = r.try<Body>(() => {
    const dim = r.value("dim");
    if (dim) {
      const [width, height] = dim.split("x").map(Number);
      return { do: "crop", things: list, width, height };
    }
    const ratio = r.value("ratio");
    if (ratio) {
      const [w, h] = ratio.split("/").map(Number);
      return { do: "crop", things: list, ratio: w! / h! };
    }
    if (r.eat("square", "square shape", "centered square"))
      return { do: "crop", things: list, ratio: 1 };
    return null;
  });
  if (body) {
    r.eat("ratio", "aspect ratio", "shape", "format", "size");
    r.eat("from the center", "around the center", "in the center", "centered");
    return body;
  }
  r.i = start;
  return { do: "crop", things: list };
}

function wordAfter(r: Reader, ...lead: string[]): string | null {
  return r.try(() => {
    if (!r.eat(...lead)) return null;
    return r.string();
  });
}
function protect(r: Reader, list: Noun[], known: string | null = null): Body {
  let password = known;
  if (!password) {
    r.eat("with", "using", "by");
    r.eat("a", "the", "this");
    if (r.eat("password", "passcode", "pass")) {
      r.eat("of", "is", "as", "to", "set to", "being");
    }
    password = r.string();
  }
  if (!password) {
    // "with password hunter2": a bare word is accepted only right after the word password.
    const said =
      r.words[r.i - 1] === "password" && !ends(r) ? r.words[r.i] : undefined;
    if (said && !said.includes(":"))
      throw new Trouble(
        "Put the password in quotes so it is used exactly as you type it.",
      );
  }
  return {
    do: "tool",
    tool: "pdf-protect",
    things: list,
    params: password ? { password } : {},
  };
}
function unlock(r: Reader, list: Noun[]): Body {
  r.try(() => {
    r.eat("with", "using", "by");
    r.eat("the", "a", "this");
    r.eat("password", "passcode");
    r.eat("is", "of", "as");
    return false;
  });
  const password = r.try(() => {
    r.eat("with", "using", "by", ",");
    r.eat("the", "a", "this", "it's");
    r.eat("password", "passcode");
    r.eat("is", "of", "as");
    return r.string();
  });
  return {
    do: "tool",
    tool: "pdf-unlock",
    things: list,
    params: password ? { password } : {},
  };
}
function watermark(r: Reader, list: Noun[], said: string | null = null): Body {
  const text =
    said ??
    r.string() ??
    (/^[a-z]+$/.test(r.word) &&
    !ends(r) &&
    /^(?:draft|confidential|copy|sample|approved|final|secret|paid|void)$/.test(
      r.word,
    )
      ? r.words[r.i++]!.toUpperCase()
      : null);
  r.try(
    () =>
      r.eat("across", "on", "over", "to") &&
      r.eat(
        "every page",
        "each page",
        "all pages",
        "all the pages",
        "the pages",
        "every single page",
      ),
  );
  if (!list.length) list = from(r, "across", "over");
  r.eat("as a watermark", "as watermark");
  r.eat("diagonally");
  return {
    do: "tool",
    tool: "pdf-watermark",
    things: list,
    params: text ? { text } : {},
  };
}
function numbers(r: Reader, list: Noun[]): Body {
  const at = anchorOf(r);
  if (!list.length) list = from(r);
  const again = at ?? anchorOf(r);
  return {
    do: "tool",
    tool: "pdf-page-numbers",
    things: list,
    params: again ? { position: again } : {},
  };
}
function anchorOf(r: Reader): string | null {
  return r.try(() => {
    r.eat("at", "in", "on", "to");
    r.eat("the");
    const hit = r.eat(
      "top left",
      "top right",
      "top center",
      "bottom left",
      "bottom right",
      "bottom center",
      "bottom",
      "top",
      "bottom middle",
      "top middle",
    );
    if (!hit) return null;
    r.eat("corner", "edge", "side");
    r.eat(
      "of each page",
      "of every page",
      "of the pages",
      "of all pages",
      "of the page",
      "of pages",
    );
    return hit === "bottom" || hit === "top"
      ? hit + "-center"
      : hit.replace(" ", "-").replace("middle", "center");
  });
}
function replace(r: Reader): Body | null {
  r.eat("all", "every", "each");
  r.eat(
    "the",
    "instance of",
    "instances of",
    "occurrence of",
    "occurrences of",
  );
  r.eat("word", "text", "name", "phrase");
  const find = r.string();
  if (find === null) {
    const what = r.nouns();
    if (what.length)
      throw new Unsupported(
        "FileGPT can’t replace a picture or page in one step. Remove the old one, then insert the new one.",
      );
    throw new Trouble(
      "Put the text to find and its replacement in quotes, for example: replace “2023” with “2024”.",
    );
  }
  let list = from(r);
  if (!r.eat("with", "by", "to", "for", "into"))
    throw new Trouble(`What should “${find}” be replaced with?`);
  r.eat("the");
  r.eat("word", "text", "name", "phrase");
  const next = r.string();
  if (next === null) throw new Trouble("Put the replacement text in quotes.");
  if (!list.length) list = from(r, "throughout", "across", "everywhere in");
  r.eat("everywhere");
  return {
    do: "tool",
    tool: "docx-find-replace",
    things: list,
    params: { find, replace: next },
  };
}

function merge(r: Reader, verb: string): Body | Body[] | null {
  // "combine all the sheets into one". "Into one workbook" joins files instead.
  const tabs = r.try<Body>(() => {
    r.eat("all of the", "all the", "all", "the", "these", "every");
    if (!r.eat("sheets", "sheet", "tabs")) return null;
    const list = from(r, "inside");
    if (r.eat("together") || ends(r))
      return { do: "consolidate", things: list };
    if (!r.eat("into", "in", "onto", "on", "as")) return null;
    r.eat("a", "the");
    r.eat("single", "one", "1", "same");
    if (!r.eat("sheet", "table", "tab") && !ends(r)) return null;
    return { do: "consolidate", things: list.length ? list : from(r) };
  });
  if (tabs) return tabs;
  const rows = r.eat(
    "all the rows from",
    "all the rows of",
    "all rows from",
    "the rows from",
    "the rows of",
    "rows from",
    "all the rows in",
  );
  const list = r.nouns();
  const out: Extract<Body, { do: "merge" }> = { do: "merge", things: list };
  if (r.eat("by-name")) out.named = true;
  // "with the appendix first" sets the order. "with the appendix" adds a file.
  const lead = r.try(() => {
    r.eat(",");
    if (!r.eat("with", "putting", "but with", "and put")) return null;
    const noun = r.noun();
    if (!noun) return null;
    const where = r.eat(
      "1th",
      "at the beginning",
      "at the start",
      "in front",
      "on top",
      "last",
      "at the end",
    );
    if (!where) return null;
    if (/end|last/.test(where)) out.last = noun;
    else out.first = noun;
    return true;
  });
  if (!lead && r.at("with")) {
    r.eat("with");
    out.things.push(...r.nouns());
  }
  r.eat("together");
  const sheet = r.try(() =>
    r.eat(
      "into one sheet",
      "into a single sheet",
      "in one sheet",
      "onto one sheet",
      "in a single sheet",
      "into the same sheet",
      "on one sheet",
      "onto a single sheet",
      "on a single sheet",
      "on 1 sheet",
      "into 1 sheet",
      "in 1 sheet",
      "rows into one sheet",
    ),
  );
  if (sheet || rows || verb === "consolidate")
    return { do: "consolidate", things: list };
  r.try(() => {
    if (!r.eat("into", "in", "as", "to")) return null;
    const f = r.format();
    if (f) {
      out.format = f.format;
      return true;
    }
    r.eat("a", "one", "single", "1");
    r.eat("single", "one", "new", "combined");
    return (
      r.eat(
        "file",
        "document",
        "presentation",
        "spreadsheet",
        "image",
        "workbook",
      ) ??
      (r.words[r.i - 1] === "one" || r.words[r.i - 1] === "1")
    );
  });
  r.eat(
    "together",
    "in this order",
    "in that order",
    "in order",
    "in the order shown",
    "in the given order",
  );
  if (r.eat("by-name")) out.named = true;
  r.try(() => {
    r.eat(",");
    r.eat(
      "with",
      "starting with",
      "putting",
      "and put",
      "put",
      "but",
      "but put",
      "but with",
      "beginning with",
      "place",
    );
    const start =
      r.words[r.i - 1] === "with" &&
      /^(?:starting|beginning)$/.test(r.words[r.i - 2] ?? "");
    const noun = r.noun();
    if (!noun) return null;
    const where = r.eat(
      "at the beginning",
      "at the start",
      "1th",
      "in front",
      "on top",
      "at the end",
      "last",
    );
    if (!where && !start) return null;
    if (/end|last/.test(where ?? "")) out.last = noun;
    else out.first = noun;
    return true;
  });
  return out;
}
/** "in half", "into three parts". */
function parts(r: Reader): number | null {
  return r.try(() => {
    r.eat("into", "in");
    r.eat("about", "equal");
    if (r.eat("half", "halves", "half and half")) return 2;
    const n = r.number();
    if (!n) return null;
    r.eat("equal", "separate", "different", "even", "smaller");
    return r.eat(
      "parts",
      "pieces",
      "files",
      "pdfs",
      "documents",
      "sections",
      "chunks",
      "halves",
    ) || ends(r)
      ? n
      : null;
  });
}
function split(r: Reader): Body | null {
  const list: Noun[] = [];
  const p = r.try(() => {
    const pages = r.pages();
    return pages?.source ? pages : pages?.all && r.at("into") ? pages : null;
  });
  if (p?.source) list.push(p.source);
  if (!p) list.push(...r.nouns());
  const out: Extract<Body, { do: "split" }> = { do: "split", things: list };
  r.eat("up", "apart");
  if (
    r.eat(
      "by page",
      "by pages",
      "page by page",
      "per page",
      "into pages",
      "into single pages",
      "into individual pages",
      "into separate pages",
      "into one page per file",
      "into single page files",
      "into single page pdfs",
      "into one file per page",
      "into individual files",
      "into separate files",
      "into one pdf per page",
      "every page",
      "each page",
      "into a file per page",
      "into separate pdfs",
      "into individual pdfs",
      "one page per file",
      "into single pdfs",
    )
  ) {
    r.eat(
      "into its own file",
      "into its own pdf",
      "into a separate file",
      "into a separate pdf",
    );
    out.every = 1;
    return out;
  }
  if (
    r.try(() => {
      if (
        !r.eat(
          "every",
          "each",
          "into chunks of",
          "into groups of",
          "into parts of",
          "into sets of",
          "into files of",
          "into pieces of",
          "after every",
        )
      )
        return null;
      const n = r.number();
      if (!n || !r.eat("pages", "page", "slides")) return null;
      r.eat("each");
      return (out.every = n);
    })
  )
    return out;
  if (
    r.try(() => {
      // "into separate one-page PDFs"
      r.eat("into", "in", "to");
      while (r.eat("separate", "individual", "single"));
      return (
        r.eat("1", "single") &&
        r.eat("page", "slide") &&
        r.eat("pdfs", "files", "documents", "pdf", "parts", "pieces")
      );
    })
  ) {
    out.every = 1;
    return out;
  }
  const n = parts(r);
  if (n) {
    out.parts = n;
    return out;
  }
  if (
    r.try(() => {
      if (!r.eat("at", "after", "from")) return null;
      const p1 = onePage(r);
      return p1 === null ? null : (out.at = p1);
    })
  )
    return out;
  if (
    r.try(() => {
      r.eat("into", "by");
      const pages = r.pages();
      if (!pages?.ranges.length) return null;
      out.ranges = pages.ranges;
      // "pages 1-3 and 4-10"
      return true;
    })
  )
    return out;
  return out;
}

/** "the slides" and "all pages" name a document by what it is made of. */
const whole = (raw: string): Noun => ({
  files: [],
  gone: [],
  hints: [],
  except: [],
  raw,
  base: /slide/.test(raw) ? "presentation" : "document",
});

/** Verbs whose meaning depends on what follows: make, turn, change, get, save, extract … */
function versatile(r: Reader, verb: string): Body | Body[] | null {
  if (verb === "extract" || verb === "pull") {
    r.eat("out");
    if (
      r.try(
        () => (
          r.eat("all", "the", "all the", "all of the"),
          r.eat("text", "words", "plain text")
        ),
      )
    )
      return {
        do: "text",
        things:
          r.try(() => {
            if (!r.eat("from", "in", "of", "on", "out of")) return null;
            const pages = r.pages();
            return pages?.all && !pages.except
              ? [pages.source ?? whole(pages.raw)]
              : null;
          }) ?? from(r),
      };
    if (
      r.try(() => {
        r.eat("all", "the", "all the", "every", "each", "all of the", "any");
        r.eat("embedded");
        return (
          r.eat("images", "image", "media") &&
          (r.at("from", "in", "out of", "of", "inside") || ends(r))
        );
      })
    )
      return { do: "images", things: from(r, "inside") };
    const archive = r.try(() => {
      r.eat("the", "all");
      r.eat("files", "contents", "everything", "content");
      const list = from(r);
      if (list.length && list.every((n) => n.base === "zip" || n.files.length))
        return list;
      const direct = r.nouns();
      return direct.length &&
        ends(r) &&
        direct.every(
          (n) =>
            n.base === "zip" || n.files.length || n.gone.length || n.pronoun,
        )
        ? direct
        : null;
    });
    if (archive) return { do: "unzip", things: archive };
    const tables = r.try(() => {
      r.eat("all the", "all", "the", "every", "any");
      if (!r.eat("tables", "table", "tabular data")) return null;
      const list = from(r, "inside");
      r.eat(
        "to excel",
        "into excel",
        "as excel",
        "in excel",
        "to a spreadsheet",
        "into a spreadsheet",
        "to spreadsheet",
        "as a spreadsheet",
        "as spreadsheet",
        "to an excel file",
        "into an excel file",
      );
      return { list };
    });
    if (tables)
      return {
        do: "tool",
        tool: "pdf-to-excel",
        things: tables.list,
        params: {},
      };
    if (r.try(() => (r.eat("the", "all the"), r.eat("audio", "sound", "data"))))
      throw new Unsupported(
        "FileGPT can’t extract that from a file yet. Your files are unchanged.",
      );
  }
  r.eat("me", "us");
  const clear = r.try(() => {
    r.eat("the", "their", "its");
    if (!r.eat("background", "backgrounds")) return null;
    const list = from(r);
    r.eat("to", "into", "be", "fully", "completely");
    return r.eat("transparent", "see through", "clear", "invisible")
      ? list
      : null;
  });
  if (clear) return { do: "background", things: clear };
  if (
    verb === "make" ||
    verb === "create" ||
    verb === "generate" ||
    verb === "build" ||
    verb === "give" ||
    verb === "get" ||
    verb === "save" ||
    verb === "export" ||
    verb === "keep"
  ) {
    const twin = r.try(
      () => (
        r.eat("a", "another", "one", "an"),
        r.eat("extra"),
        r.eat("copy of", "duplicate of", "duplicate")
      ),
    );
    if (twin) return copy(r);
    if (
      r.try(
        () => (
          r.eat("a", "one", "the", "an", "new"),
          r.eat("new", "single"),
          r.eat("zip")
        ),
      )
    ) {
      r.eat("file", "folder", "of", "from", "with", "out of", "containing");
      r.eat("of", "from", "with", "out of", "containing");
      const list = r.nouns();
      return { do: "zip", things: list };
    }
    const made = r.try<Body>(() => {
      if (verb === "keep") return null;
      const f = r.format();
      if (!f || !r.eat("from", "out of", "of", "with", "using")) return null;
      const list = r.nouns();
      if (!list.length) return null;
      return { do: "convert", things: list, format: f.format, single: true };
    });
    if (made) return made;
  }
  // Pages: "save pages 1-3 as a new PDF", "turn page 2 into a JPG", "keep the first four pages"
  const paged = r.try<Body>(() => {
    r.eat("only", "just");
    const pages = r.pages();
    if (!pages) return null;
    const f = r.try(() =>
      r.eat("as", "to", "into", "in") ? r.format() : null,
    );
    // "Save the slides as a PDF": every page is the whole document.
    if (f?.format === "pdf" && pages.all && !pages.except)
      return {
        do: "convert",
        things: [pages.source ?? whole(pages.raw)],
        format: "pdf",
        single: f.single,
      };
    if (f && f.format !== "pdf" && f.format !== "pptx") {
      dpi(r);
      return {
        do: "convert",
        things: pages.source ? [pages.source] : [],
        pages,
        format: f.format,
        separate: true,
        ...ocr(r),
      };
    }
    if (verb === "make" || verb === "turn" || verb === "change") {
      const turned = CLOCK.find(([list]) => r.eat(...list))?.[1];
      if (turned)
        return {
          do: "rotate",
          things: pages.source ? [pages.source] : [],
          pages,
          angle: turned,
        };
      const s = r.try(() => {
        r.eat("the", "be the", "be", "to be the", "to be");
        const p = onePage(r);
        return p === null ? null : ({ as: "to", page: p } as Spot);
      });
      return s ? { do: "move", pages, spot: s } : null;
    }
    if (
      verb === "convert" ||
      verb === "create" ||
      verb === "build" ||
      verb === "generate"
    )
      return null;
    r.eat(
      "into a new pdf",
      "into its own pdf",
      "as a separate pdf",
      "to a new pdf",
      "into a separate pdf",
      "as a new file",
      "into a new file",
      "into one file",
      "as their own pdf",
      "as one pdf",
      "in a new pdf",
    );
    r.eat("only");
    return {
      do: "keep",
      pages,
      ...(f?.format === "pdf" ? { pdf: true } : {}),
      extract: verb === "extract" || verb === "pull",
    };
  });
  if (paged) return paged;
  if (verb === "keep" || verb === "leave") {
    const bare = r.try(() => r.pages({ bare: true }));
    if (bare)
      throw new Trouble(
        "Say “keep only page " +
          (bare.ranges[0]?.[0] ?? "") +
          "” or “leave page " +
          (bare.ranges[0]?.[0] ?? "") +
          " where it is”.",
      );
    return null;
  }
  // "change “Draft” to “Final”"
  if (verb === "change") {
    if (
      r.eat(
        "its format",
        "their format",
        "the format",
        "the file format",
        "format",
      )
    ) {
      const subjects = r.eat("of", "for") ? r.nouns() : [];
      return become(r, subjects, verb);
    }
    const text = r.try(() => {
      r.eat("the", "all", "every");
      r.eat("word", "text", "name", "phrase");
      return r.word.startsWith("str:") ? replace(r) : null;
    });
    if (text) return text;
  }
  const list = r.nouns();
  if (verb === "get" && !list.length) return null;
  r.eat("be", "to be");
  if (
    verb === "make" ||
    verb === "get" ||
    verb === "turn" ||
    verb === "change" ||
    verb === "give" ||
    verb === "save" ||
    verb === "export"
  ) {
    const body = become(r, list, verb);
    if (body) return body;
  }
  r.eat("to", "into", "as", "in", "as a", "over to");
  const f = r.format();
  if (!f) return null;
  dpi(r);
  const list2 = list.length
    ? list
    : (r.try(() => (r.eat("from", "of", "for") ? r.nouns() : null)) ?? []);
  const each = r.eat(
    "separately",
    "individually",
    "each",
    "one by one",
    "one per image",
  );
  return {
    do: "convert",
    things: list2,
    format: f.format,
    single: f.single && !each,
    separate: f.plural || !!each,
    ...ocr(r),
  };
}
function dpi(r: Reader) {
  r.try(() => {
    if (!r.eat("at", "with")) return null;
    if (!/^\d+$/.test(r.word) || r.peek() !== "dpi") return null;
    throw new Trouble(
      "Choose the resolution in the tool’s settings. From an instruction, pages are exported at 150 DPI.",
    );
  });
}

function become(r: Reader, list: Noun[], verb: string): Body | Body[] | null {
  r.eat(
    "much",
    "a lot",
    "way",
    "even",
    "significantly",
    "a little bit",
    "a little",
    "a bit",
    "slightly",
  );
  if (
    r.eat(
      "half the size",
      "half its size",
      "half size",
      "half as big",
      "half as large",
      "half of its size",
    )
  )
    return { do: "half", things: list };
  const a = r.try(() => {
    const got = amount(r);
    return got?.kb || got?.ratio || got?.level === "strong" ? got : null;
  });
  if (a) return { do: "compress", things: list, ...a };
  const ambiguousSize = r.word === "smaller";
  if (r.eat("smaller", "lighter", "tiny", "small", "tinier", "less heavy")) {
    const qualified = r.eat("still", "again", "in size", "in file size");
    const more = amount(r);
    if (more?.kb || more?.ratio || more?.level)
      return { do: "compress", things: list, ...more };
    const s = spotAfter(r);
    return {
      do: "grow",
      things: list,
      way: "smaller",
      ambiguousSize: ambiguousSize && !qualified,
      ...(s ? { spot: s } : {}),
    };
  }
  if (r.eat("larger", "bigger", "huge")) {
    const s = spotAfter(r);
    return {
      do: "grow",
      things: list,
      way: "larger",
      ...(s ? { spot: s } : {}),
    };
  }
  if (
    r.eat(
      "transparent",
      "have a transparent background",
      "a transparent background",
      "transparent backgrounds",
      "have transparent backgrounds",
      "have no background",
      "have transparent background",
    )
  )
    return { do: "background", things: list };
  if (r.eat("backgrounds transparent", "background transparent"))
    return { do: "background", things: list };
  if (
    r.eat(
      "searchable",
      "text searchable",
      "text selectable",
      "selectable",
      "text readable",
    )
  )
    return { do: "ocr", things: list };
  if (r.eat("password protected", "encrypted", "protected", "secure", "locked"))
    return protect(r, list);
  if (r.eat("square", "a square"))
    return { do: "crop", things: list, ratio: 1 };
  if (
    r.eat(
      "black and white",
      "grayscale",
      "gray",
      "brighter",
      "darker",
      "sepia",
      "color",
      "colorful",
      "sharper",
      "louder",
      "faster",
      "slower",
      "shorter",
      "longer",
    )
  )
    throw new Unsupported(
      "FileGPT doesn’t adjust colour, brightness or speed yet. Your files are unchanged.",
    );
  for (const [names, angle] of CLOCK)
    if (r.try(() => r.eat(...names)))
      return { do: "rotate", things: list, angle };
  if (verb === "turn") {
    const deg = r.try(() => (r.eat("by"), r.value("deg")));
    if (deg) {
      const left = r.eat(
        "counterclockwise",
        "to the left",
        "left",
        "anticlockwise",
      );
      r.eat("clockwise", "to the right", "right");
      const value = left ? 360 - Number(deg) : Number(deg);
      if (![90, 180, 270].includes(value))
        throw new Trouble(
          "Pages and images can be rotated by 90, 180 or 270 degrees.",
        );
      return { do: "rotate", things: list, angle: value };
    }
  }
  const p = r.try(() => {
    const got = pixels(r);
    return got && (got.width || got.height || got.ratio) ? got : null;
  });
  if (p) return { do: "resize", things: list, ...p };
  // "make the blue image page 2", "make this the cover"
  const s = r.try(() => {
    r.eat("into", "as", "the", "to be", "become", "a");
    r.eat("the", "new");
    if (!/^(?:page|slide|cover|\d+th|last|final|title|front|1th)$/.test(r.word))
      return null;
    const at = onePage(r);
    if (at === null) return null;
    const out: Spot = { as: "new", page: at };
    r.try(() => r.eat("of", "in") && docNoun(r, out));
    return out;
  });
  if (s && list.length) return { do: "insert", things: list, spots: [s] };
  const format = r.try(() => {
    r.eat("to", "into", "as", "in");
    return r.format();
  });
  if (format)
    return {
      do: "convert",
      things: list,
      format: format.format,
      single: format.single,
      separate: format.plural,
      ...ocr(r),
    };
  if (
    list.length > 0 &&
    r.eat(
      "into one",
      "one file",
      "a single file",
      "into one file",
      "into a single file",
    )
  )
    return { do: "merge", things: list };
  return null;
}
/** "smaller and put it bottom right": one change to one picture. */
function spotAfter(r: Reader): Spot | null {
  return r.try(() => {
    if (!r.eat("and put it", "and place it", "and move it")) return null;
    return spot(r);
  });
}
