/**
 * Turns an instruction into a canonical word string. Real file names, quoted text, sizes,
 * dimensions and numbers become opaque tokens first, so nothing later can split or "correct"
 * them:
 *
 *   Insert qa-blue.jpg as page two, then get it under half a meg
 *   insert file:1 as page 2 then get it below size:512
 */
import { distance, known, numberWord, spell, VARIANTS } from "./lexicon";

export interface Named {
  readonly id?: string;
  readonly name: string;
  /** Earlier names of the same file, such as the one it was added with. */
  readonly aliases?: readonly string[];
}
/** UTF-16 offsets into the unmodified composer draft, including the @. */
export interface AttachmentMention {
  readonly start: number;
  readonly end: number;
  readonly id: string;
}
export interface Lexed {
  readonly ambiguous?: { name: string; indices: number[]; start: number };
  readonly stale?: boolean;
  readonly invalidNumber?: boolean;
  /** Canonical words separated by single spaces. */
  readonly words: string[];
  /** Quoted text, by `str:n`. */
  readonly strings: string[];
  /** Names that look like files but aren't in the workspace, by `gone:n`. */
  readonly gone: string[];
}

const EXTENSIONS =
  "pdf|jpe?g|png|webp|gif|bmp|tiff?|heic|avif|svg|docx?|pptx?|xlsx?|csv|tsv|json|xml|ya?ml|txt|md|zip|rar|7z|tar|gz|mp4|mov|webm|mkv|avi|mp3|wav|ogg|flac|m4a|aac";
const FILE_LIKE = new RegExp(
  `^[\\p{L}\\d][\\p{L}\\d_()+-]*(?:\\.[\\p{L}\\d_()+-]+)*\\.(?:${EXTENSIONS})(?![\\p{L}\\d_-]|\\.[\\p{L}\\d])`,
  "iu",
);
const END = "(?![\\p{L}\\d]|[-_.][\\p{L}\\d])";
/** Verbs that may also be file names. "scan" and "copy" stay words unless an article is used. */
const VERBISH =
  /^(?:scan|copy|edit|sign|print|order|crop|zip|export|import|convert|final|draft|page|new|old)$/;

export const stemOf = (name: string) => name.replace(/\.[^.]+$/, "");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Spaces, hyphens and underscores are interchangeable in a typed file name. */
const loose = (s: string) =>
  s
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) =>
      // "chapter 1" may stand for chapter1, but "page 2" is a page.
      part
        .split(/(?<=\p{L})(?=\d)/u)
        .map(escape)
        .join(/^(?:page|slide|position|sheet)\d/i.test(part) ? "" : "[\\s_-]*"),
    )
    .join("[\\s_-]+");

/** Can the bare stem stand for the file anywhere in a sentence? */
function distinctive(stem: string) {
  if (/[\d_-]/.test(stem) && /\p{L}/u.test(stem)) return stem.length > 2;
  if (/\s/.test(stem)) return true;
  const word = stem.toLowerCase();
  return word.length > 3 && !known(word) && !VERBISH.test(word);
}

function names(files: readonly Named[]) {
  const list: { re: RegExp; index: number; length: number }[] = [];
  const named = files.flatMap((f, index) =>
    [f.name, ...(f.aliases ?? [])].map((name, n) => ({ name, index, n })),
  );
  const stems = new Map<string, Set<number>>();
  for (const { name, index } of named) {
    const stem = stemOf(name).toLowerCase();
    stems.set(stem, (stems.get(stem) ?? new Set()).add(index));
  }
  named.forEach(({ name, index, n }) => {
    // The same name twice is ambiguous: leave it for the resolver to ask about.
    const again = n
      ? named.some((f) => f.name === name && f.index !== index)
      : files.some((f, i) => i !== index && f.name === name);
    if (again) return;
    list.push({
      re: new RegExp("^" + loose(name) + END, "iu"),
      index,
      length: name.length,
    });
    const stem = stemOf(name);
    if (distinctive(stem) && stems.get(stem.toLowerCase())!.size === 1)
      list.push({
        re: new RegExp("^" + loose(stem) + END, "iu"),
        index,
        length: stem.length,
      });
  });
  return list.sort((a, b) => b.length - a.length);
}

const UNIT =
  "(kb|kib|k|kilobytes?|kbs|mb|mib|m|mbs|megs?|megabytes?|gb|gib|gigs?|gigabytes?|bytes?)";
const scaleOf = (unit: string) =>
  /^k/i.test(unit)
    ? 1
    : /^m/i.test(unit)
      ? 1024
      : /^g/i.test(unit)
        ? 1048576
        : 1 / 1024;
const round = (n: number) => Math.round(n * 1000) / 1000;

type Rule = [RegExp, (m: RegExpExecArray) => string];
const NUMBER = "(\\d{1,3}(?:,\\d{3})+|\\d+(?:[.,]\\d+)?|\\.\\d+)";
const value = (s: string) =>
  Number(
    /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", "."),
  );
const FRACTION: Record<string, number> = {
  "half a": 0.5,
  "half an": 0.5,
  half: 0.5,
  "a half": 0.5,
  "quarter of a": 0.25,
  "a quarter of a": 0.25,
  "a third of a": 1 / 3,
  "three quarters of a": 0.75,
  "one and a half": 1.5,
  "a couple of": 2,
  "a couple": 2,
  "a few": NaN,
  a: 1,
  an: 1,
  one: 1,
  a_single: 1,
};
const RULES: Rule[] = [
  // Format names that contain a digit stay one word.
  [/^\.?(mp3|mp4|m4a|7z)(?![\p{L}\d])/iu, (m) => m[1]!.toLowerCase()],
  [
    new RegExp("^" + NUMBER + "\\s*" + UNIT + "(?![\\p{L}\\d])", "iu"),
    (m) => "size:" + round(value(m[1]!) * scaleOf(m[2]!)),
  ],
  [
    new RegExp(
      "^(half an?|(?:a )?quarter of a|a third of a|three quarters of a|one and a half|a couple(?: of)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty)\\s+(megs?|megabytes?|mb|kb|kilobytes?|gigabytes?|gb)(?![\\p{L}])",
      "iu",
    ),
    (m) => {
      const word = m[1]!.toLowerCase();
      const n = FRACTION[word] ?? numberWord(word)?.value ?? 1;
      return "size:" + round(n * scaleOf(m[2]!));
    },
  ],
  [
    // "page 6 by 180 degrees" is a page and an angle.
    /^(\d+)\s*(?:x|×|by)\s*(\d+)(?!\d|\s*(?:°|deg))(?:\s*(?:px|pixels?))?(?![\p{L}\d])/iu,
    (m) => `dim:${m[1]}x${m[2]}`,
  ],
  [/^(\d{1,2})\s*:\s*(\d{1,2})(?!\d)/, (m) => `ratio:${m[1]}/${m[2]}`],
  [/^(\d+)\s*-?\s*(?:px|pixels?|pixles?)(?![\p{L}])/iu, (m) => "px:" + m[1]],
  [/^(\d{3,4})p(?![\p{L}\d])/iu, (m) => "lines:" + m[1]],
  [
    /^(\d+(?:\.\d+)?)\s*(?:%|percent|pct|per cent)(?![\p{L}])/iu,
    (m) => "pct:" + m[1],
  ],
  [/^(\d+)\s*(?:°|degrees?|deg)(?![\p{L}])/iu, (m) => "deg:" + m[1]],
  [/^(\d+(?:\.\d+)?)\s*(?:pts?|points?)(?![\p{L}])/iu, (m) => "pt:" + m[1]],
  [
    /^(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?|mins?|minutes?)(?![\p{L}])/iu,
    (m) => "dur:" + m[1],
  ],
  [/^(\d+)(?:st|nd|rd|th)(?![\p{L}\d])/iu, (m) => m[1] + "th"],
  [/^#\s*(\d+)/, (m) => m[1]!],
  [/^(\d+)/, (m) => m[1]!],
];

const PAIRS: [string, string][] = [
  ['"', '"'],
  ["“", "”"],
  ["‘", "’"],
  ["'", "'"],
  ["`", "`"],
];
function quoted(text: string, at: number) {
  for (const [open, close] of PAIRS) {
    if (text[at] !== open) continue;
    // An apostrophe inside a word is not a quote.
    if (open === "'" && at > 0 && /[\p{L}\d]/u.test(text[at - 1]!)) continue;
    let end = at + 1;
    for (;;) {
      end = text.indexOf(close, end);
      if (end < 0) break;
      if (close !== "'" && close !== "’") break;
      if (!/[\p{L}\d]/u.test(text[end + 1] ?? " ")) break;
      end++;
    }
    if (end > at + 1) return { value: text.slice(at + 1, end), end: end + 1 };
  }
  return null;
}

export function lex(
  text: string,
  files: readonly Named[],
  mentions: readonly AttachmentMention[] = [],
  answers?: Readonly<Record<string, string>>,
): Lexed {
  const words: string[] = [],
    strings: string[] = [],
    gone: string[] = [];
  const list = names(files);
  const bound = new Map(mentions.map((m) => [m.start, m]));
  const stale = () => ({ words, strings, gone, stale: true });
  if (bound.size !== mentions.length) return stale();
  // Parts of real file names are never "corrected".
  const parts = new Set(
    files.flatMap((f) =>
      [f.name, ...(f.aliases ?? [])].flatMap((n) =>
        n.toLowerCase().split(/[^\p{L}]+/u),
      ),
    ),
  );
  const find = (s: string) => {
    const hit = list.find(({ re }) => re.exec(s)?.[0].length === s.length);
    return hit ? hit.index : -1;
  };
  const missing = (name: string) => {
    // A close, unique spelling of an attached name is that file.
    const key = name.toLowerCase();
    const scored = files
      .map((f, i) => ({
        i,
        d:
          Math.abs(key.length - f.name.length) > 2
            ? Infinity
            : distance(key, f.name.toLowerCase()),
      }))
      .filter(({ d }) => d <= (key.length > 8 ? 2 : 1));
    return scored.length === 1
      ? "file:" + scored[0]!.i
      : "gone:" + (gone.push(name) - 1);
  };
  let at = 0;
  const source = text.replace(/ /g, " ");
  outer: while (at < source.length) {
    const rest = source.slice(at);
    const c = rest[0]!;
    if (c === "\n") {
      words.push(";");
      at++;
      continue;
    }
    if (/\s/.test(c)) {
      at++;
      continue;
    }
    const mention = c === "@";
    const start = mention ? at + 1 : at;
    const quote = quoted(source, start);
    const binding = bound.get(at);
    if (binding) {
      const index = files.findIndex((f) => f.id === binding.id);
      const token = text.slice(at, binding.end);
      if (
        index < 0 ||
        !mention ||
        binding.end > text.length ||
        (token !== "@" + JSON.stringify(files[index]!.name) &&
          token !== "@" + files[index]!.name)
      )
        return stale();
      words.push("file:" + index);
      bound.delete(at);
      at = binding.end;
      continue;
    }
    // Typed mentions must resolve uniquely. A missing @name must never
    // drift to a similarly spelled attachment after a removal.
    if (mention || quote) {
      const here = source.slice(start);
      const matches = files.flatMap((f, i) =>
        [f.name, ...(f.aliases ?? [])].flatMap((name) => {
          const value = quote?.value ?? here.slice(0, name.length);
          if (
            !name ||
            value.toLowerCase() !== name.toLowerCase() ||
            (!quote &&
              !/^(?:$|[\s,;!?)\]]|\.(?:\s|$))/.test(here.slice(name.length)))
          )
            return [];
          return [{ i, name }];
        }),
      );
      if (matches.length) {
        const name = matches.reduce((a, b) =>
          a.name.length >= b.name.length ? a : b,
        ).name;
        const indices = [
          ...new Set(
            matches
              .filter((m) => m.name.length === name.length)
              .map((m) => m.i),
          ),
        ];
        const index =
          indices.length === 1
            ? indices[0]
            : indices.find((i) => files[i]!.id === answers?.["mention:" + at]);
        if (index === undefined)
          return {
            words,
            strings,
            gone,
            ambiguous: { name, indices, start: at },
          };
        words.push("file:" + index);
        at = quote?.end ?? start + name.length;
        continue;
      }
    }
    if (quote) {
      const index = mention ? -1 : find(quote.value.trim());
      words.push(
        index >= 0
          ? "file:" + index
          : mention
            ? "gone:" + (gone.push(quote.value) - 1)
            : "str:" + (strings.push(quote.value) - 1),
      );
      at = quote.end;
      continue;
    }
    const here = source.slice(start);
    const fresh = start === 0 || !/[\p{L}\d]/u.test(source[start - 1]!);
    if (fresh && !mention)
      for (const { re, index } of list) {
        const m = re.exec(here);
        if (m) {
          words.push("file:" + index);
          at = start + m[0].length;
          continue outer;
        }
      }
    if (mention) {
      const m = /^[^\s,;]+/.exec(here);
      if (!m) {
        return stale();
      }
      const name = m[0].replace(/[.!?]+$/, "");
      words.push("gone:" + (gone.push(name) - 1));
      at = start + name.length;
      continue;
    }
    const url = /^(?:https?:\/\/|www\.)\S+/i.exec(rest);
    if (url) {
      words.push("str:" + (strings.push(url[0]) - 1));
      at += url[0].length;
      continue;
    }
    const like = FILE_LIKE.exec(rest);
    if (like && fresh) {
      words.push(missing(like[0]));
      at += like[0].length;
      continue;
    }
    // "with password tiger42": letters and digits together can only be the password itself.
    if (
      fresh &&
      (words.at(-1) === "password" ||
        (/^(?:is|as|to)$/.test(words.at(-1) ?? "") &&
          words.at(-2) === "password"))
    ) {
      const secret = /^[^\s"'“”‘’`]+/.exec(rest)?.[0].replace(/[.,;]+$/, "");
      if (
        secret &&
        secret.length > 3 &&
        /\p{L}/u.test(secret) &&
        /\d/.test(secret) &&
        // "tiger42!" could end the sentence or the password, so that still needs quotes.
        !/[!?)]$/.test(secret) &&
        !/^\d+(?:\p{L}{1,3}|pixels?|percent|x\d+)$/iu.test(secret)
      ) {
        words.push("str:" + (strings.push(secret) - 1));
        at += secret.length;
        continue;
      }
    }
    // "lock it with pass 7788": after a lock and "pass" or "pin", digits alone are enough.
    if (
      fresh &&
      /^(?:pass|passcode|pin|password)$/.test(words.at(-1) ?? "") &&
      words.at(-2) === "with" &&
      words.some((w) => /^(?:lock|protect|encrypt|secure)$/.test(w))
    ) {
      const pin = /^\d{4,}(?=\s*(?:$|[,;.]?\s|[.!]$))/.exec(rest)?.[0];
      if (pin) {
        words[words.length - 1] = "password";
        words.push("str:" + (strings.push(pin) - 1));
        at += pin.length;
        continue;
      }
    }
    // Names and quotes are already consumed. Don't silently drop a minus
    // sign and run a positive request. Numeric page ranges keep their dash.
    if (
      (c === "-" || c === "−") &&
      /^[-−]\s*\.?\d/.test(rest) &&
      !/\d\s*$/.test(source.slice(0, at)) &&
      (fresh || c === "−")
    )
      return { words, strings, gone, invalidNumber: true };
    for (const [re, make] of RULES) {
      const m = re.exec(rest);
      if (!m) continue;
      // "a" and "one" only count when a unit follows, which the pattern requires.
      const token = make(m);
      if (/^dim:(?:0+x|\d+x0+$)/.test(token))
        return { words, strings, gone, invalidNumber: true };
      words.push(token);
      at += m[0].length;
      continue outer;
    }
    const word = /^[\p{L}][\p{L}'’]*/u.exec(rest)?.[0];
    if (word) {
      const plain = word.toLowerCase().replace(/’/g, "'").replace(/'+$/, "");
      words.push(
        parts.has(plain) ? (VARIANTS.get(plain) ?? plain) : spell(plain),
      );
      at += word.length;
      // "image1" and "page2" are a word and a number.
      continue;
    }
    const arrow = /^(?:[-=–—]+>|→|➜)/.exec(rest);
    if (arrow) {
      words.push("as");
      at += arrow[0].length;
      continue;
    }
    // "a .pdf" names a format, it doesn't end a sentence.
    if (
      c === "." &&
      /^\.[\p{L}]/u.test(rest) &&
      !/\S$/.test(source.slice(0, at))
    ) {
      at++;
      continue;
    }
    if (c === "," || c === ";" || c === "(" || c === ")") words.push(",");
    else if (c === "." || c === "!" || c === "?") words.push(".");
    else if (c === "&" || c === "+") words.push("and");
    else if (c === "<" || c === "≤") words.push("below");
    else if (/[-–—]/.test(c)) {
      const between =
        /\d\s*$/.test(source.slice(0, at)) && /^[-–—]\s*\d/.test(rest);
      const open =
        /\d$/.test(source.slice(0, at)) && /^[-–—](?=\s|$|,)/.test(rest);
      const dash = /\s$/.test(source.slice(0, at)) && /^[-–—]+\s/.test(rest);
      if (between) words.push("-");
      else if (open) words.push("-", "last");
      else if (dash) words.push(words.length ? "," : "");
    } else if (c === ">") words.push("to");
    at++;
  }
  return bound.size
    ? stale()
    : { words: numbers(words.filter(Boolean)), strings, gone };
}

const COUNTED =
  /^(?:pages?|slides?|images?|pdfs?|files?|documents?|presentations?|spreadsheets?|sheets?|blank|copy|copies|parts?|pieces|equal)$/;
const BEFORE_NUMBER =
  /^(?:page|pages|slide|slides|position|image|number|through|and|to|-|first|last|every)$/;

/** Number words become digits: "twenty first" → 21th, "page two" → page 2. */
function numbers(words: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    // Both "second-last" and "second last" have lost the separator here.
    // A comma, conjunction or numeric range is still an explicit token.
    if (w === "last" && /^(?:[2-9]|[1-9]\d+)th$/.test(out.at(-1) ?? ""))
      out.push("to");
    const n = numberWord(w);
    if (!n) {
      out.push(w);
      continue;
    }
    let { value: total, ordinal } = n;
    const next = numberWord(words[i + 1] ?? "");
    if (total >= 20 && !ordinal && next && next.value > 0 && next.value < 10) {
      total += next.value;
      ordinal = next.ordinal;
      i++;
    } else if (
      total === 1 &&
      !ordinal &&
      // "the blue one" is a noun, "page one" is a number.
      (!COUNTED.test(words[i + 1] ?? "") ||
        // "the blue one page 2"
        /^(?:\d|one$|two$|three$|four$|five$|six$)/.test(words[i + 2] ?? "")) &&
      !/^(?:page|slide|position|image|number)$/.test(words[i - 1] ?? "")
    ) {
      out.push("one");
      continue;
    } else if (
      !ordinal &&
      total > 1 &&
      !COUNTED.test(words[i + 1] ?? "") &&
      !BEFORE_NUMBER.test(words[i - 1] ?? "") &&
      !/^(?:the|these|those|all|to|as|of|after|before)$/.test(
        words[i - 1] ?? "",
      )
    ) {
      out.push(String(total));
      continue;
    }
    out.push(total + (ordinal ? "th" : ""));
  }
  return out;
}
