/**
 * Sentences made of a remark and a request, turned into the request alone:
 *
 *   this pdf is too heavy , bring it down to size:2048   → bring this pdf down to size:2048
 *   page 2 came out sideways , rotate it to the right    → rotate page 2 to the right
 *   don't compress it , just remove page 2               → remove page 2
 *
 * A remark is only dropped when the pronoun after it says what the remark was about, or when it
 * names a manner that changes nothing. Numbers, sizes, files and formats are never dropped.
 */
import { FORMATS, NOUNS } from "./lexicon";
import { VERB_LIKE } from "./reader";

const VERB = `(?:${[...VERB_LIKE].join("|")})`;
const KIND = `(?:${[...new Set([...Object.keys(NOUNS), ...Object.keys(FORMATS)])].join("|")})`;
const PAGES =
  "(?:(?:the )?(?:1th|last) (?:\\d+ )?(?:pages?|slides?)|(?:the )?(?:pages?|slides?) \\d+(?: (?:and|to|-|,|through) \\d+)*|(?:the )?\\d+th (?:page|slide))";
const THING = `(?:(?:the|this|these|my|that|those|our) )?(?:file:\\d+|scans?|${KIND}s?)`;
const START = "(?:^|(?<=(?:^| )(?:[,;.]|and|then|but|so) ))";
const END = "(?= ?(?:$|(?:[,;.]|and|then|but|so) ))";
/** Whole words up to the next stop. */
const SOME = "((?:(?!(?:[,;.]|then) )\\S+ )+?)";
/** The same, with nothing in it that could be a detail of the request. */
const REMARK = "((?:(?![,;.] )(?!\\S*[\\d:])\\S+ )+?)";
const JOIN = "(?:(?:[,;.]|and|so|please|just|kindly|can you|could you) )+";
const IT = "(?:it|them|this|that|these|those)";
const SMALLER = "(?:compress|shrink|reduce|squeeze|lower)";
const PICTURES = "(?:images?|jpgs?|pngs?)";
const SOUND = "(?:mp3|wav|flac|ogg|m4a|aac)";
const ONE = "(?:one|1|an?|a single|1 single)";
const FORMAT = `(?:${Object.keys(FORMATS)
  .filter((f) => !["image", "video", "audio"].includes(f))
  .join("|")})`;

type Change = string | ((...groups: string[]) => string);
const rule = (source: string, change: Change): [RegExp, Change] => [
  new RegExp(source, "g"),
  change,
];

const RULES: [RegExp, Change][] = [
  // "3, 7 n 9"
  rule("(?<=\\S )n (?=\\S)", "and "),
  // "Tool to split pages": a search phrase for the action itself.
  rule(
    `^(?:(?:an?|any|some|free|simple|good|best|online|the) )*(?:tool|software|app|application|program|website) (?:to|that can|which can) (?=${VERB}\\b)`,
    "",
  ),
  // What another service refuses is the reason. Whatever has a number in it stays.
  rule(
    `(?<=\\S )(?:[,;.] )?(?:because |since |as )?(?:the )?(?:whatsapp|gmail|outlook|email|mail|portal|site|website|form|server) (?:won't|wont|can't|cant|doesn't|doesnt|isn't|does not|will not|cannot|is not) ${REMARK}${END}`,
    "",
  ),
  rule(
    `${START}(?:(?:i|we) )?(?:need|want) (${IT}|${THING}) (?:to be )?(?:in |at )?(?:less than|under|below|within|max|maximum) (?=size:)`,
    "compress $1 below ",
  ),
  // "send pages 5 to 9 only" is a choice of pages, not a move.
  rule(
    `${START}(?:(?:just|only) (?:send|give|get|share|show)(?: me| us)? (${PAGES})|(?:send|give|get|share|show)(?: me| us)? (?:(?:just|only) (${PAGES})|(${PAGES}) only))${END}`,
    (a, b, c) => `keep only ${a || b || c}`,
  ),
  rule(
    `${START}(?:put|add|place|use|write|print) (?:the (?:word|text) )?(\\S+) (?:on|across|over) (?:all|every|each|all the|the) pages? as (?:a )?watermark${END}`,
    "stamp $1 across every page",
  ),
  rule(
    `${START}(?:give|put|add) (?:(?:every|each|all(?: the)?) pages? (?:a |its )?numbers?|(?:a )?numbers? (?:on|to) (?:every|each|all(?: the)?) pages?)${END}`,
    "add page numbers",
  ),
  rule(
    `${START}(?:make|create|give me) (?:separate |smaller |small )*(?:pdfs|files|documents|parts) (?:of|with) (\\d+) pages(?: each| per file)?${END}`,
    "split it every $1 pages",
  ),
  rule(
    `${START}(?:make|turn|get) (them|these|those) (?:all )?(?:into |in |as )?(?:1|one|a single) (file|pdf|document|presentation|spreadsheet)${END}`,
    "combine $1 into 1 $2",
  ),
  rule(
    `^(${FORMAT}) (?:for|of) (all of (?:them|these|those)|all|everything|each of them)${END}`,
    "convert everything to $1",
  ),
  rule(
    `${START}(?:give|send|get) me (${FORMAT})s?${END}`,
    "convert them to $1",
  ),
  rule("\\bthe (?:whole |entire )?lot(?= |$)", "everything"),
  rule(
    `^(?:i |we )?(?:need|want|have) to (?:type|write|edit|change (?:things|something)|make changes) (?:in|on|into) (${THING}) ${JOIN}(?:make|turn|convert) it (?:in)?(?:to )?(?:an? )?(${KIND})(?= |$)`,
    "convert $1 to $2",
  ),
  // Forms of address and set phrases.
  rule("^(?:yaar|bhai|bro|dude|buddy|mate|sir|madam|boss) (?:, )?", ""),
  rule(
    " (?:, )?(?:yaar|bhai|bro|dude|buddy|mate|sir|madam)(?= ?(?:[,;.] )?$)",
    "",
  ),
  rule("\\bdo the needful(?: (?:and|,|by))*", ""),
  rule(
    " ?\\b(?:in|within) (?:an? )?(?:reasonable|short|decent)(?: amount of)? time(?= |$)",
    "",
  ),
  rule(
    "^(?:what is )?(?:the |a )?(?:proper|right|correct|good|recommended|ideal) way (?:to|of) ",
    "how to ",
  ),
  rule(
    `^(?:is there|are there|do you have)(?: (?:some|any|an?|sort|kind|type|of))* (?=${KIND} (?:to|2) ${KIND} converter\\b)`,
    "",
  ),
  rule(
    `\\b(?:drastically|massively|dramatically|significantly|greatly|seriously|considerably) (?=${SMALLER}\\b)`,
    "strongly ",
  ),
  rule(`\\bconvert from (${KIND}) to (?=${KIND}\\b)`, "convert $1 to "),
  rule(
    "\\bto (?:the |a )?(?:minimal|minimum|smallest|lowest)(?: possible)? size(?= |$)",
    "as small as possible",
  ),
  rule("\\bwithout losing (?:too )?much quality\\b", "without losing quality"),
  // "It is wrong, fix that": the remark says what is wanted.
  rule(
    `${START}(${THING}|${PAGES}) (?:isn't|is not|aren't|are not) (?:text )?(?:searchable|selectable) ${JOIN}(?:fix|make|do|change|correct) ${IT}(?: searchable| selectable)?${END}`,
    "make $1 searchable",
  ),
  rule(
    `${START}(${PAGES}|${THING}) (?:is|are|came out|looks?) upside down ${JOIN}(?:fix|flip|rotate|turn|correct) ${IT}${END}`,
    "rotate $1 upside down",
  ),
  rule(
    `${START}(?:flip|rotate|turn|fix) (${PAGES}|${THING}) (?:, )?(?:because |since |as )?(?:it is|its|they are) upside down${END}`,
    "rotate $1 upside down",
  ),
  // "It is wrong, do this to it": the pronoun means the thing the remark was about.
  rule(
    `${START}(${PAGES}|${THING}) (?:is|are|was|were|came out|come out|looks?|seems?|feels?) ${REMARK}${JOIN}(${VERB}|get rid of|bring|get) ${IT}(?= |$)`,
    (thing, _remark, verb) => `${verb} ${thing}`,
  ),
  // "Don't compress it, just remove page 2"
  rule(
    `${START}(?:don't|do not) (${VERB})(?: (?:${IT}|anything|the (?:pdf|file|document|image)))? (?:[,;.] )?(?:and |but )?(?:just|only|instead) (?!\\1\\b)(?=${VERB}\\b)`,
    "",
  ),
  // An exception said as a request of its own.
  rule(
    `(?<=\\S )[,;.] (?:but |and )?(?:skip|ignore|leave out|not) (?!(?:more|over|above|bigger|larger|less|exceeding|beyond) |(?:the )?(?:pages?|slides?|\\S*\\d))${SOME}${END}`,
    "except $1",
  ),
  rule(
    `\\bwithout (?:turning|converting|making|changing) (?:the |its |any )?(?:pages?|text|it|them) (?:in)?to ${PICTURES}(?= |$)`,
    "without rasterizing",
  ),
  // Pages by another name.
  rule("\\b(?:the )?(?:cover|title|front|opening) page(?= |$)", "page 1"),
  rule(
    `${START}(?:drop|lose|toss|throw away|throw out|kill|leave out|skip) (?=${PAGES}(?: |$))`,
    "remove ",
  ),
  rule(
    "\\b(?:on|as|onto|in) (?:a |its own |their own )?(?:new |own |separate )+page (?=(?:right )?(?:after|before) )",
    "",
  ),
  rule("\\bat the very (?=(?:end|beginning|start|top|bottom)\\b)", "at the "),
  rule(
    "\\b(?:into|as|with) (?:one |1 |a |an |separate )*(?:file|pdf|document)s? (?:per|for each|for every) page(?= |$)",
    "into single pages",
  ),
  rule(
    `${START}(?:cut|break|divide|split) ${SOME}up (?=every |into )`,
    "split $1",
  ),
  // Files by when they arrived.
  rule(
    `\\b(?:the )?(${KIND}|one) (?:(?:that )?(?:i |was )(?:just )?)?(?:uploaded|added|attached) (last|latest|most recently|1th)(?= |$)`,
    (noun, when) =>
      `the ${when === "1th" ? "1th" : "last"} ${noun === "one" ? "file" : noun}`,
  ),
  rule(
    `\\bthe (last|latest|1th) (${KIND}) (?:that )?i (?:just )?(?:uploaded|added|attached)(?= |$)`,
    (when, noun) => `the ${when === "1th" ? "1th" : "last"} ${noun}`,
  ),
  // Limits and dimensions.
  rule(
    "(?:\\b(?:to|at|under|below) )?(size:\\S+) (?:max|maximum|tops|or less|or under|or below|or smaller)(?= |$)",
    "below $1",
  ),
  rule(
    `${START}make ${SOME}((?:px:)?\\d{2,5}) (wide|high|tall)(?= |$)`,
    "resize $1to $2 $3",
  ),
  // Text, sound and editable copies.
  rule(
    `${START}(?:(?:get|give|copy|extract) (?:me )?)?(?:the |all the |all )(?:words|text|writing) (?:in|from|of|inside|on) (${THING}) (?:as|into|to|in) (?:a )?(?:plain |raw |simple )?(?:text|txt)(?: file)?${END}`,
    "extract the text from $1",
  ),
  rule(
    `${START}(?:extract|rip|grab|pull|save|export|get|take) (?:out )?(?:just |only )?the (?:audio|sound|music|soundtrack)(?: track)?(?: out)?(?: (?:of|from) (${THING}))? (?:as|to|into|in) (?:an? )?(${SOUND})(?: file)?${END}`,
    (thing, to) => `convert ${thing || "it"} to ${to}`,
  ),
  rule(
    `${START}(?:extract|rip|grab|pull) (?:out )?(?:just |only )?the (?:audio|sound|music|soundtrack)(?: track)?(?: out)?(?: (?:of|from) (${THING}))?${END}`,
    (thing) => `convert ${thing || "it"} to mp3`,
  ),
  rule(
    `${START}(?:make|create|get|give)(?: me)? an? (${KIND}) (?:version|copy)(?: (?:of|from|out of) (${THING}|${IT}))?(?= |$)`,
    (to, thing) => `convert ${thing || "it"} to ${to}`,
  ),
  rule(
    `${START}make (${THING}) editable in (?:microsoft |ms )?(word|excel)(?= |$)`,
    "convert $1 to $2",
  ),
  // One document out of everything.
  rule(
    `^(?:(?:i |we )?(?:have|need|want|got) to )(?:submit|send|upload|give|deliver|hand in|provide|attach) ${ONE} (${KIND}) ((?:(?:below|under|at most|of at most) )?size:\\S+ )?(?:with|of|containing|from|out of|including) (?:all (?:of )?(?:this|these|them|the files|my files)|everything|these(?: files)?)${END}`,
    (kind, size) =>
      `combine everything into 1 ${kind}${size ? ` and compress it below size:${size.split("size:")[1]!.trim()}` : ""}`,
  ),
  // Order said as a sentence.
  rule(
    `^(?!${VERB}\\b)(?!(?:the )?(?:pages?|slides?)\\b)((?:(?![,;.] )\\S+ ){1,4}?)1th (?:, )?(?:and )?then ((?:(?![,;.] )\\S+ ){1,4}?)(?:, )?(?:(?:in(?:to)? |as )?${ONE} (?:file|pdf|document|presentation)|together|merged) ?$`,
    (a, b) => `merge ${a.trim()} and ${b.trim()}`,
  ),
  rule(
    `${START}(?:put|place|keep) ${SOME}(before|after) ${SOME}(?:in|into|as) ${ONE} (${KIND})${END}`,
    (a, side, b, kind) =>
      `merge ${(side === "before" ? a : b).trim()} and ${(side === "before" ? b : a).trim()} into 1 ${kind}`,
  ),
];

/** The instruction without its remarks. `text` ends in a space, and so does the result. */
export function clauses(text: string): string {
  let out = text;
  for (const [from, to] of RULES) {
    const next =
      typeof to === "string"
        ? out.replace(from, to)
        : out.replace(from, (_, ...groups) =>
            to(...groups.map((g) => (typeof g === "string" ? g : ""))),
          );
    if (next !== out) out = next.replace(/ {2,}/g, " ").trim() + " ";
  }
  return out;
}
