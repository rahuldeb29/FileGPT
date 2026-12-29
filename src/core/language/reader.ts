/**
 * Phrase-level reading: files, pages, positions and sizes. Every function either consumes the
 * words it understood or leaves the cursor where it was, so nothing is skipped by accident.
 */
import type { Position } from "../plan";
import { COLORS, FORMATS, NOUNS, known, near, type Format } from "./lexicon";

export interface Noun {
  /** Canonical noun such as "image" or "pdf". Missing for "the second" or "beta". */
  base?: string;
  files: number[];
  gone: string[];
  ordinal?: Position;
  count?: number;
  all?: boolean;
  plural?: boolean;
  color?: string;
  size?: "largest" | "smallest";
  other?: boolean;
  /** "it", "that", "this one" … */
  pronoun?: "one" | "many";
  /** "this image": the one in focus when there is one. */
  near?: boolean;
  result?: boolean;
  original?: boolean;
  previous?: boolean;
  /** Words that may match a file name. */
  hints: string[];
  except: Noun[];
  raw: string;
}
export type Range = [Position, Position];
export interface Pages {
  ranges: Range[];
  selected?: boolean;
  /** "that page": the page in focus. */
  current?: boolean;
  all?: boolean;
  parity?: 0 | 1;
  source?: Noun;
  /** A page noun was used, not just a number. */
  named: boolean;
  plural?: boolean;
  except?: Pages;
  raw: string;
}

const NOISE = new Set([
  "the",
  "this",
  "these",
  "those",
  "that",
  "my",
  "our",
  "your",
  "its",
  "their",
  "any",
  "some",
  "whole",
  "entire",
  "attached",
  "uploaded",
  "existing",
  "given",
  "single",
  "actual",
  "full",
  "individual",
  "separate",
  "own",
]);
const PAGE = /^(?:page|slide)(s?)$/;
const PARTS = new Map<string, readonly string[]>();
/** The words of one of the phrases below. They are fixed, so each is split once. */
const partsOf = (phrase: string) => {
  let parts = PARTS.get(phrase);
  if (!parts) PARTS.set(phrase, (parts = phrase.split(" ")));
  return parts;
};
export const singular = (w: string) =>
  w.endsWith("s") && NOUNS[w.slice(0, -1)] ? w.slice(0, -1) : w;

/** Words for what a document contains. They name a document without saying which one. */
const PAPERWORK = new Set(
  "scan resume cv invoice report essay contract thesis assignment receipt certificate brochure ebook manual handbook proposal homework dissertation agreement lease transcript portfolio flyer".split(
    " ",
  ),
);

export class Reader {
  i = 0;
  constructor(
    readonly words: readonly string[],
    /** Name parts of every attached file, so "the appendix" can be recognised. */
    readonly vocabulary: ReadonlySet<string>,
    readonly strings: readonly string[],
    readonly gone: readonly string[],
  ) {}
  get word() {
    return this.words[this.i] ?? "";
  }
  peek(n = 1) {
    return this.words[this.i + n] ?? "";
  }
  get done() {
    return this.i >= this.words.length;
  }
  since(start: number) {
    return this.words.slice(start, this.i).join(" ");
  }
  /** The longest of these phrases at the cursor, without consuming it. */
  at(...phrases: string[]): string | undefined {
    let best: string | undefined,
      length = 0;
    const word = this.words[this.i];
    if (word === undefined) return;
    for (const phrase of phrases) {
      // Nearly every phrase fails on its first letters, so nothing is split before that.
      if (!phrase.startsWith(word)) continue;
      const parts = partsOf(phrase);
      if (parts.length <= length) continue;
      let n = 0;
      while (n < parts.length && this.words[this.i + n] === parts[n]) n++;
      if (n < parts.length) continue;
      best = phrase;
      length = n;
    }
    return best;
  }
  eat(...phrases: string[]): string | undefined {
    const hit = this.at(...phrases);
    if (hit) this.i += partsOf(hit).length;
    return hit;
  }
  /** Runs a reader and rewinds if it finds nothing. */
  try<T>(read: () => T | null | undefined | false): T | null {
    const start = this.i;
    const value = read();
    if (value) return value;
    this.i = start;
    return null;
  }
  value(prefix: string): string | null {
    if (!this.word.startsWith(prefix + ":")) return null;
    return this.words[this.i++]!.slice(prefix.length + 1);
  }
  string(): string | null {
    const n = this.value("str");
    return n === null ? null : this.strings[Number(n)]!;
  }
  number(): number | null {
    if (!/^\d+$/.test(this.word)) return null;
    return Number(this.words[this.i++]);
  }
  size(): number | null {
    const v = this.value("size");
    return v === null ? null : Number(v);
  }

  /** "3", "3rd", "last", "second to last", "beginning". 1-based. */
  position(): Position | null {
    return (
      this.try<{ at: Position }>(() => {
        this.eat("the", "very");
        this.eat("very");
        if (this.eat("penultimate", "next to last", "last but one"))
          return { at: -2 };
        const n = /^(\d+)(th)?$/.exec(this.word);
        if (n) {
          this.i++;
          const value = Number(n[1]);
          if (
            n[2] &&
            this.eat(
              "to last",
              "from last",
              "from the end",
              "from end",
              "to the last",
            )
          )
            return { at: value === 1 ? "last" : -value };
          if (value < 1) throw new Trouble("Page numbers start at 1.");
          return { at: value };
        }
        if (this.eat("last", "final", "end", "back", "bottom", "ending"))
          return { at: "last" };
        if (this.eat("beginning", "start", "front", "opening", "top"))
          return { at: 1 };
        return null;
      })?.at ?? null
    );
  }

  private item(ranges: Range[], to: boolean): boolean {
    const start = this.i;
    const a = this.position();
    if (a === null) return false;
    const mark = this.i;
    if (
      this.eat("-", "through", "until", "up to", "to and including") ||
      (to && this.eat("to"))
    ) {
      this.eat("the");
      if (PAGE.test(this.word)) this.i++;
      const b = this.position();
      if (b !== null) {
        ranges.push([a, b]);
        return true;
      }
      this.i = mark;
    }
    // "page 5 onwards"
    if (this.eat("onward", "onwards", "and up", "and after", "and later")) {
      ranges.push([a, "last"]);
      return true;
    }
    ranges.push([a, a]);
    return this.i > start;
  }
  private list(ranges: Range[], to: boolean, paged = false) {
    if (!this.item(ranges, to)) return false;
    for (;;) {
      const mark = this.i;
      if (!this.eat(", and", ",", "and", "or")) break;
      this.eat("the", "also");
      if (PAGE.test(this.word) && /^\d/.test(this.peek())) this.i++;
      if (this.word === "new" && /^(?:last|\d+th|final)$/.test(this.peek()))
        this.i++;
      if (!/^(?:\d+(?:th)?|last|final)$/.test(this.word)) {
        this.i = mark;
        break;
      }
      const read = this.item(ranges, to);
      // "pages 10-12 and the last one"
      if (read && paged) this.eat("one");
      if (!read || this.fileish()) {
        this.i = mark;
        break;
      }
      // "page 1 and the last page"
      const more = this.word === "page" || this.word === "slide";
      if (more && !/^\d/.test(this.peek())) this.i++;
    }
    return true;
  }

  /**
   * "pages 2-4", "the last two slides", "page 3 and 7", "odd pages", "everything after page 5".
   * `bare` also accepts numbers without the word page. `to` lets "3 to 6" be a range.
   */
  pages({
    bare = false,
    to = true,
  }: { bare?: boolean; to?: boolean } = {}): Pages | null {
    const start = this.i;
    const result = this.try<Pages>(() => {
      this.eat("only", "just");
      const near = this.at("this", "that", "these", "those");
      while (
        this.eat(
          "the",
          "this",
          "these",
          "those",
          "that",
          "my",
          "only",
          "just",
          "both",
          "original",
        )
      );
      if (this.word === "new" && /^(?:last|\d+th|final)$/.test(this.peek()))
        this.i++;
      const done = (p: Partial<Pages>, named = true): Pages => ({
        ranges: [],
        named,
        raw: "",
        ...p,
      });
      if (
        this.eat(
          "selected page",
          "selected slide",
          "selected pages",
          "selected slides",
          "highlighted page",
          "highlighted slide",
        )
      )
        return done({ selected: true });
      if (this.eat("current page", "current slide"))
        return done({ current: true });
      if (/^(?:odd|even)$/.test(this.peek(this.at("all the") ? 2 : 1)))
        this.eat("all the", "all", "every");
      const parity = this.at("odd", "even", "odd numbered", "even numbered");
      if (parity && PAGE.test(this.peek(parity.split(" ").length))) {
        this.i += parity.split(" ").length + 1;
        return done({ parity: parity.startsWith("odd") ? 1 : 0, plural: true });
      }
      // "everything after page 5", "all slides before 3"
      if (
        this.eat(
          "everything",
          "all pages",
          "all slides",
          "every page",
          "every slide",
          "pages",
          "slides",
          "all the pages",
          "all the slides",
          "rest",
          "all",
        )
      ) {
        const side = this.eat(
          "after",
          "before",
          "from",
          "past",
          "up to",
          "starting at",
          "starting from",
        );
        if (side) {
          this.eat("the");
          if (PAGE.test(this.word)) this.i++;
          const p = this.position();
          if (p === null) return null;
          if (side === "up to") return done({ ranges: [[1, p]], plural: true });
          if (side === "before")
            return p === 1
              ? null
              : done({
                  ranges: [[1, p === "last" ? -2 : p - 1]],
                  plural: true,
                });
          if (this.eat("to", "through", "until", "-")) {
            this.eat("the");
            const b = this.position();
            if (b === null) return null;
            return done({ ranges: [[p, b]], plural: true });
          }
          if (side === "after" || side === "past") {
            if (p === "last" || p < 0) return null;
            return done({ ranges: [[p + 1, "last"]], plural: true });
          }
          return done({ ranges: [[p, "last"]], plural: true });
        }
        this.i = start;
        while (
          this.eat(
            "the",
            "this",
            "these",
            "those",
            "that",
            "my",
            "only",
            "just",
            "both",
            "original",
          )
        );
      }
      if (
        this.eat(
          "all pages",
          "all slides",
          "every page",
          "every slide",
          "each page",
          "each slide",
          "all the pages",
          "all the slides",
          "all of the pages",
          "all of the slides",
        )
      )
        return done({ all: true, plural: true });
      // "first four pages", "last 2 slides", "final page"
      const edge = this.try(() => {
        const first = this.eat("1th", "opening", "beginning");
        const last = !first && this.eat("last", "final", "closing", "ending");
        if (!first && !last) return null;
        const n =
          this.number() ?? (this.eat("few", "couple of", "couple") ? -1 : null);
        if (n === null || !PAGE.test(this.word) || n === 0) return null;
        this.i++;
        if (n < 0)
          throw new Trouble(
            "How many pages is that? Use a number, for example “last 2 pages”.",
          );
        const range: Range = first ? [1, n] : [n === 1 ? "last" : -n, "last"];
        return done({ ranges: [range], plural: n > 1 });
      });
      if (edge) return edge;
      const ranges: Range[] = [];
      const noun = PAGE.exec(this.word);
      if (noun) {
        this.i++;
        this.eat("number", "numbers");
        if (this.list(ranges, to && !!noun[1], true))
          return done({ ranges, plural: !!noun[1] });
        if (near === "that" || near === "this") return done({ current: true });
        if (near && noun[1]) return done({ all: true, plural: true });
        if (
          noun[1] &&
          (start === this.i - 1 ||
            (start === this.i - 2 && this.words[start] === "the"))
        )
          return done({ all: true, plural: true });
        return null;
      }
      const mark = this.i;
      if (this.list(ranges, to)) {
        // "the 2nd and 4th pages"
        const after = PAGE.exec(this.word);
        if (after) {
          this.i++;
          return done({ ranges, plural: !!after[1] });
        }
        // "the last image" is a file, "the last" alone needs `bare`.
        if (bare && !this.fileish()) return done({ ranges }, false);
      }
      this.i = mark;
      return null;
    });
    if (!result) return null;
    if (
      this.at(
        "except",
        "but not",
        "except for",
        "other than",
        "apart from",
        "excluding",
        "but",
      )
    ) {
      this.try(() => {
        this.eat(
          "except for",
          "except",
          "but not",
          "other than",
          "apart from",
          "excluding",
          "but",
        );
        const except = this.pages({ bare: true });
        if (except) result.except = except;
        return except;
      });
    }
    const source = this.try(() => {
      if (!this.eat("of", "from", "in", "out of", "inside")) return null;
      const noun = this.noun();
      if (!noun || /^(?:image|logo|jpg|png)$/.test(noun.base ?? ""))
        return null;
      return noun;
    });
    if (source) result.source = source;
    result.raw = this.since(start);
    return result;
  }
  private fileish() {
    const w = singular(this.word);
    return w in NOUNS || this.word === "one" || this.word === "ones";
  }

  /** One file or group of files. */
  noun(inherit?: string): Noun | null {
    const start = this.i;
    const n: Noun = { files: [], gone: [], hints: [], except: [], raw: "" };
    const found = this.try(() => {
      const pre = this.eat(
        "all of",
        "both of",
        "each of",
        "every one of",
        "all",
        "both",
        "every",
        "each",
      );
      if (pre) {
        n.all = true;
        if (pre.startsWith("both")) n.count = 2;
      }
      let adjective = false;
      if (!pre) this.eat("only", "just");
      for (;;) {
        const w = this.word;
        if (this.eat("selected", "currently selected")) {
          n.near = true;
          continue;
        }
        if (this.eat("previous version", "previous file")) {
          n.previous = true;
          return true;
        }
        if (/^(?:this|that|these|those)$/.test(w)) n.near = true;
        if (NOISE.has(w)) {
          if (w === "my" || w === "our") n.near = undefined;
          this.i++;
          continue;
        }
        if (w.startsWith("file:")) {
          n.files.push(Number(w.slice(5)));
          this.i++;
          // "qa-A.pdf file"
          if (this.word in NOUNS && !VERB_LIKE.has(this.word)) this.i++;
          return true;
        }
        if (w.startsWith("gone:")) {
          n.gone.push(this.gone[Number(w.slice(5))]!);
          this.i++;
          return true;
        }
        if ((w === "a" || w === "an") && start === this.i) {
          this.i++;
          continue;
        }
        if (COLORS.includes(w)) {
          n.color = w;
          this.i++;
          adjective = true;
          // "blue and red images" is read by the list below.
          continue;
        }
        if (
          this.eat(
            "larger",
            "largest",
            "bigger",
            "biggest",
            "heavier",
            "heaviest",
            "longer",
            "longest",
            "large",
            "big",
          )
        ) {
          n.size = "largest";
          adjective = true;
          continue;
        }
        if (
          this.eat(
            "smaller",
            "smallest",
            "lighter",
            "lightest",
            "shorter",
            "shortest",
            "small",
          )
        ) {
          n.size = "smallest";
          adjective = true;
          continue;
        }
        if (this.eat("other", "another", "remaining", "rest of the")) {
          n.other = true;
          adjective = true;
          continue;
        }
        if (
          this.eat(
            "resulting",
            "finished",
            "combined",
            "merged",
            "edited",
            "compressed",
            "converted",
            "updated",
            "modified",
            "new",
          )
        ) {
          n.result = true;
          adjective = true;
          // "the new zip" may also be the file called new.zip.
          if (this.vocabulary.has(w)) n.hints.push(w);
          continue;
        }
        if (this.eat("original", "source")) {
          n.original = true;
          adjective = true;
          continue;
        }
        if (this.eat("scanned", "editable", "native", "transparent", "blank"))
          continue;
        if (
          this.eat(
            "newest",
            "latest",
            "most recent",
            "last uploaded",
            "last added",
          )
        ) {
          n.ordinal = "last";
          adjective = true;
          continue;
        }
        const ordinal = /^(\d+)th$/.exec(w);
        if (ordinal || w === "last" || w === "final") {
          this.i++;
          n.ordinal = ordinal ? Number(ordinal[1]) : "last";
          if (w === "final") n.result = true;
          if (ordinal && this.eat("to last")) n.ordinal = -Number(ordinal[1]);
          adjective = true;
          // "the last two images"
          const count =
            /^\d+$/.test(this.word) && singular(this.peek()) in NOUNS
              ? this.number()
              : null;
          if (count) {
            n.count = count;
          }
          continue;
        }
        if (
          /^\d+$/.test(w) &&
          // "2 images", "2 pdf files", "2 sales files"
          (singular(this.peek()) in NOUNS ||
            this.vocabulary.has(this.peek())) &&
          ((this.peek().endsWith("s") && singular(this.peek()) in NOUNS) ||
            (this.peek(2).endsWith("s") && singular(this.peek(2)) in NOUNS))
        ) {
          n.count = this.number()!;
          continue;
        }
        break;
      }
      // Pronouns
      if (!n.base && !adjective) {
        if (n.near && this.eat("one")) return (n.pronoun = "one");
        if (
          this.eat("thing", "lot", "whole thing", "entire thing", "whole lot")
        )
          return (n.pronoun = "one");
        if (this.eat("it all", "them all", "all of it", "all of them"))
          return (n.pronoun = "many");
        if (this.eat("it", "itself")) return (n.pronoun = "one");
        if (this.eat("them both", "both of them", "them", "they"))
          return (n.pronoun = "many");
        // "join all three"
        if (n.all && /^\d+$/.test(this.word) && !PAGE.test(this.peek())) {
          if (!(singular(this.peek()) in NOUNS)) {
            n.count = this.number()!;
            return (n.pronoun = "many");
          }
        }
        // "out of these two"
        if (n.near && /^\d+$/.test(this.word) && !PAGE.test(this.peek())) {
          n.count = this.number()!;
          return (n.pronoun = "many");
        }
        if (
          this.eat(
            "rest",
            "others",
            "other ones",
            "remaining ones",
            "everything else",
            "all the others",
          )
        )
          return (n.other = n.all = true);
        if (this.eat("everything")) return (n.all = true);
      }
      if (
        this.eat("result", "output", "outcome", "end result") ||
        (n.result && this.eat("version", "product", "copy", "one"))
      ) {
        n.ordinal = undefined;
        n.result = true;
        if (singular(this.word) in NOUNS) this.i++;
        return true;
      }
      // Name parts and nouns, in either order: "contract pdf", "beach photo", "logo".
      let noun = false;
      for (;;) {
        const w = this.word,
          one = singular(w);
        if (one in NOUNS) {
          const kinds = NOUNS[one]!;
          if (one === "logo") n.hints.push("logo");
          else if (
            this.vocabulary.has(w) &&
            !noun &&
            this.vocabulary.has(one) &&
            one !== "pdf" &&
            one !== "image"
          )
            n.hints.push(w);
          if (
            !n.base ||
            NOUNS[n.base]!.length === 0 ||
            (kinds.length && kinds.length < NOUNS[n.base]!.length)
          )
            n.base = one;
          if (w !== one) n.plural = true;
          noun = true;
          this.i++;
          // "image 2", "file number 3", but not "image 300 px".
          if (/^\d+$/.test(this.word) || this.at("number")) {
            this.eat("number");
            const v = this.number();
            if (v) {
              n.ordinal = v;
              n.plural = undefined;
            }
            return true;
          }
          continue;
        }
        if (!w || w.includes(":")) break;
        const single = w.endsWith("s") ? w.slice(0, -1) : w;
        if (
          (this.vocabulary.has(w) || this.vocabulary.has(single)) &&
          !STOP.has(w)
        ) {
          n.hints.push(w);
          if (n.all && single !== w) n.plural = true;
          this.i++;
          continue;
        }
        // "this PDF resume", "my invoice": what the document is, not which file.
        if (PAPERWORK.has(one) && this.peek() !== "size") {
          n.base ??= "document";
          if (w !== one) n.plural = true;
          noun = true;
          this.i++;
          continue;
        }
        // An unknown word in front of a noun describes something we can't see.
        if (
          !known(w) &&
          /^[a-z]{3,}$/.test(w) &&
          singular(this.peek()) in NOUNS &&
          !noun
        ) {
          n.hints.push(w);
          this.i++;
          continue;
        }
        break;
      }
      if (this.eat("one")) {
        n.base ??= inherit;
        return true;
      }
      if (this.eat("ones")) {
        n.base ??= inherit;
        n.plural = true;
        return true;
      }
      if (noun || n.hints.length) return true;
      if (n.count === 2 && n.all) {
        n.base = inherit;
        return true;
      }
      // "the first as page 7": an ordinal that borrows its noun.
      if (
        adjective &&
        (inherit || n.other || n.result || n.original || n.color)
      ) {
        n.base = inherit;
        return true;
      }
      // "this as a Word document"
      if (n.near && start < this.i)
        return (n.pronoun = /^(?:these|those)$/.test(this.words[this.i - 1]!)
          ? "many"
          : "one");
      if (n.all && pre !== "every" && pre !== "each") return true;
      return null;
    });
    if (!found) return null;
    // "called sunset", "named holiday photo"
    if (this.eat("called", "named", "titled", "labelled", "labeled", "name")) {
      const more = this.noun() ?? null;
      if (more) {
        n.files.push(...more.files);
        n.gone.push(...more.gone);
        n.hints.push(...more.hints);
      } else {
        const text =
          this.string() ??
          (this.word && !this.word.includes(":")
            ? this.words[this.i++]!
            : null);
        if (text) n.hints.push(...text.toLowerCase().split(/[\s._-]+/));
      }
    }
    // "the one I uploaded last"
    this.try(() => {
      this.eat("that", "which");
      const you = this.eat("you");
      if (!you && !this.eat("i", "we")) return null;
      this.eat("have", "had");
      let when = this.eat("just", "last", "first", "recently", "most recently");
      if (
        !this.eat(
          "uploaded",
          "added",
          "attached",
          "dropped",
          "gave",
          "sent",
          "selected",
          "inserted",
          "placed",
          "made",
          "created",
          "put in",
        )
      )
        return null;
      // "the picture you just added": the one the last step worked on.
      if (you) return (n.near = true);
      this.eat("you");
      when =
        this.eat(
          "last",
          "first",
          "most recently",
          "just now",
          "recently",
          "earlier",
        ) ?? when;
      if (when === "first") n.ordinal = 1;
      else if (when && when !== "earlier") n.ordinal = "last";
      return true;
    });
    n.raw = this.since(start);
    return n;
  }

  /** "except the logo", "but not beta.pdf". */
  exceptions(inherit?: string, all = false): Noun[] | null {
    return this.try(() => {
      if (
        // "all but the last PDF"
        !(all && this.eat("but")) &&
        !this.eat(
          "except for",
          "except",
          "but not",
          "other than",
          "apart from",
          "excluding",
          "not",
          "besides",
          "leaving out",
          "ignoring",
        )
      )
        return null;
      const skip = this.nouns(inherit);
      return skip.length ? skip : null;
    });
  }

  /** "image 1, image 2 and the logo". Stops before words that are not files. */
  nouns(inherit?: string): Noun[] {
    const list: Noun[] = [];
    const first = this.noun(inherit);
    if (!first) return list;
    list.push(first);
    const except = () => {
      const skip = this.exceptions(first.base ?? inherit, !!list.at(-1)!.all);
      if (skip) list.at(-1)!.except.push(...skip);
      return !!skip;
    };
    for (;;) {
      if (except()) continue;
      const mark = this.i;
      const adjacent =
        list.at(-1)!.files.length && /^(?:file|gone):/.test(this.word);
      if (
        !adjacent &&
        !this.eat(", and", ",", "and", "with", "then", "followed by")
      )
        break;
      const next =
        VERB_LIKE.has(this.word) && !this.word.startsWith("file:")
          ? null
          : this.noun(list[0]!.base ?? inherit);
      // "and it", "and the result" start a new instruction. "with the cover first" is an order.
      if (
        !next ||
        next.pronoun ||
        next.result ||
        this.at("1th", "at the beginning", "at the start", "at the end")
      ) {
        this.i = mark;
        break;
      }
      list.push(next);
    }
    // "the blue and red images": colours share the noun that follows the last one.
    const base = list.find((n) => n.base)?.base;
    if (list.length > 1 && base)
      for (const n of list)
        if (!n.base && !n.files.length && !n.gone.length && !n.hints.length)
          n.base = base;
    return list;
  }

  /** "a Word document", "JPG images", "PDF". Reads the target of a conversion. */
  format(): { format: Format; single: boolean; plural: boolean } | null {
    return this.try(() => {
      let single = false;
      while (
        this.eat(
          "a",
          "an",
          "the",
          "one",
          "editable",
          "fully",
          "searchable",
          "format",
          "type",
          "file",
          "real",
          "proper",
          "native",
          "new",
          "regular",
          "normal",
          "plain",
          "separate",
          "individual",
          "their",
          "own",
        ) ||
        (this.at("single", "combined", "1") &&
          (single = true) &&
          this.eat("single", "combined", "1"))
      ) {
        if (this.words[this.i - 1] === "one" || this.words[this.i - 1] === "1")
          single = true;
      }
      const w = this.word,
        one = FORMATS[w] ? w : w.replace(/s$/, "");
      // Repair a unique transposition only in a target slot. Short format
      // names are too close to ordinary words for general fuzzy matching.
      const candidates =
        !FORMATS[one] && one.length >= 3 && !known(one)
          ? Object.keys(FORMATS).filter(
              (k) =>
                k.length === one.length &&
                near(k, one) &&
                [...k].sort().join("") === [...one].sort().join(""),
            )
          : [];
      const format =
        FORMATS[one] ??
        (candidates.length === 1 ? FORMATS[candidates[0]!] : undefined);
      if (!format) return null;
      this.i++;
      // "Word document", "PDF file", "PNG images", "text file"
      while (
        this.eat(
          "document",
          "documents",
          "file",
          "files",
          "format",
          "version",
          "versions",
          "spreadsheet",
          "spreadsheets",
          "presentation",
          "presentations",
          "sheet",
          "sheets",
          "copy",
          "copies",
          "form",
        ) ||
        ((format === "jpeg" || format === "png" || format === "webp") &&
          this.eat("image", "images"))
      );
      return { format, single, plural: w !== one };
    });
  }
}

/** Name parts that would swallow grammar words if a file were called "page.pdf" or "final.pdf". */
const STOP = new Set(
  "the a an and or to of in on as at by for from with it this that page pages slide slides image images pdf file files first last new old final copy and then before after under below over into onto under kb mb document documents word excel presentation make them all each every end start top bottom left right center".split(
    " ",
  ),
);

/** Words that begin an instruction, so a list of files ends in front of them. */
export const VERB_LIKE = new Set(
  "stick pop move remove delete erase discard insert add place put attach append include merge combine join stitch concatenate compress shrink reduce squeeze resize scale convert turn change export save reverse swap exchange switch alternate interleave duplicate copy rotate flip mirror crop split separate break divide extract protect unlock encrypt decrypt watermark stamp number zip unzip pack bundle make create keep get bring replace undo redo take pull drop cut trim strip clear lower consolidate organize rename use set give send leave export lock shift relocate reorder sort clean format open unpack generate build do apply repeat same don't never preserve retain maintain".split(
    " ",
  ),
);

/** A request that was understood but needs something from the person. */
export class Trouble extends Error {}
