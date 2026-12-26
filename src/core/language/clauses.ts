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

/** Several files at once, however they are pointed at. */
const ALL = `(?:(?:these|those|them|both|everything|all(?: of)?(?: these| those| them)?|the)(?: \\d+)?(?: (?:${KIND})s)?)`;
const ANY = `(?:(?:all|both|every)(?: of)? )?(?:${THING}|${IT})`;
/** The word right before a verb that turns it into something else than a request. */
const ASKED =
  "(?<!\\b(?:don't|dont|not|never|no|to|should|can|can't|cannot|without|or) )";
/** What can't be the text of a stamp. */
const A_WORD = `(?!(?:${IT}|\\S+:\\S+|${KIND}s?|logo|signature|stamp|numbers?|watermark|text|word|something|anything|the|an?|my|our) )`;

const RULES: [RegExp, Change][] = [
  // "Photo size reduce to 25 kb", "… online", "… please help asap"
  rule(
    `${START}(?:the |my |this )?(${KIND}) (?:file )?size (?:reduce|reduction|compress)(?= |$)`,
    "reduce $1 size",
  ),
  rule("(?<=\\S )online(?= ?(?:[,;.] )?$)", ""),
  rule(
    "(?<=\\S )(?:[,;.] )?(?:please )?help(?: me| out)*(?: asap| urgently| urgent)?(?= ?(?:[,;.] )?$)",
    "",
  ),
  rule("^(pdf|file|image|document)'s (?=(?:way |much |far )?too )", "$1 is "),
  rule(
    `^(${THING}) (?:is|are) (?:just |still |way |far |much |a bit |really )*too (?:big|large|heavy|huge) (?:for|to)(?: (?!(?:[,;.]|and|then|but|so) )(?!\\S*[\\d:])\\S+){1,5}? ?(?:[,;.] )?$`,
    "compress $1",
  ),
  // "its sideways", "whats left"
  rule(
    `${START}its (?=(?:too|very|so|way|really|quite|still|just|a bit|not|all|sideways|upside|blurry|huge|heavy|big|large|tilted|crooked|rotated|wrong|blank|empty) )`,
    "it is ",
  ),
  rule(
    "(?<=\\S )its (?=(?:just |still |way |far |much |a bit |really )*(?:too|so|very) (?:big|large|heavy|huge|bulky)(?: |$))",
    "it is ",
  ),
  // "convert what is left": the result of the step before.
  rule(
    "(?<=\\S )(?:whats|what's|what is|whatever is|whatever's) (?:left|remaining)(?: over)?(?= |$)",
    "it",
  ),
  // "add page nos", "page no 4"
  rule(
    "\\bpage (?:nos?|nums?)(?: \\.)?(?= ?(?:$|(?:[,;.]|and|then|but|at|in|on|to) ))",
    "page numbers",
  ),
  rule("\\b(page|slide) (?:no|num|number)(?: \\.)? (?=\\d)", "$1 "),
  // "pages 4 5 and 6". A turn keeps its angle: "rotate pages 4 5 90".
  rule("\\b(pages|slides) (\\d+(?: \\d+)+)(?= |$)", (kind, list) => {
    const n = list.split(" ");
    return `${kind} ${/^(?:90|180|270)$/.test(n.at(-1)!) ? list : n.join(" , ")}`;
  }),
  // A limit by any other name.
  rule(
    "\\b(?:upto|up to|till|until|not more than|no more than) (?=size:)",
    "below ",
  ),
  // "It is too big for the portal" after a request is why, not what.
  rule(
    `(?<=\\S )(?:[,;.] )?(?:because |since |as )?(?:it|this|that|they) (?:is|are) (?:just |still |way |far |much |a bit |really )*(?:too|so|very) (?:big|large|heavy|huge|bulky)(?: (?:for|to)(?: (?!(?:[,;.]|and|then|but|so) )(?!\\S*[\\d:])\\S+){1,5}?)?${END}`,
    "",
  ),
  // "WhatsApp allows only 16 MB, reduce the video"
  rule(
    `${START}(?:(?:the|my|our|their) )?(?:(?![,;.] )(?!\\S*[\\d:])\\S+ ){1,3}?(?:only |just )?(?:allows?|accepts?|takes|permits?|supports?|lets me (?:send|upload))(?: (?:only|just|files|a file|below|under|a max(?:imum)? of|max(?:imum)?|at most|of))* (size:\\S+)(?: (?:files?|max(?:imum)?|only|per file|attachments?|each))*(?: (?:[,;.]|so|and))* (?=${VERB}\\b)`,
    "the limit is $1 , ",
  ),
  rule("\\b(this|that|my|the|these|those) snap(s?)(?= |$)", "$1 image$2"),
  // "need this in png", "want pdf of this", "make all these images webp"
  rule(
    `${START}(?:(?:i|we) )?(?:need|want|require) (${ANY}) (?:in|as|into|to) (?:an? )?(${FORMAT})(?: format| form| file)?${END}`,
    "convert $1 to $2",
  ),
  rule(
    `${START}(?:(?:i|we) )?(?:need|want|require) (?:an? |the )?(${FORMAT})(?: file| version| copy)? (?:of|from|out of) (${THING}|${IT})${END}`,
    "convert $2 to $1",
  ),
  rule(
    `${START}(?:make|turn|change|get) (${ANY}) (${FORMAT})${END}`,
    "convert $1 to $2",
  ),
  // "make one file out of these two"
  rule(
    `${START}(?:make|create|build|give me|get) (?:one|1|a single|1 single|one single|1 combined|a combined) (file|pdf|document|presentation|spreadsheet) (?:out of|from|with|of|using) (${ALL})${END}`,
    "combine $2 into 1 $1",
  ),
  // "join both, the appendix should be at the end"
  rule(
    "(?<=\\b(?:merge|combine|join|stitch) .*)[,;.] (?:and |but )?((?:(?![,;.] )(?:file:\\d+|(?!\\S*\\d)\\S+) ){1,4}?)(?:should|must|has to|needs to|goes|comes)(?: (?:be|come|go|stay))? (?:at )?(?:the )?(?:very )?(end|last|1th|start|beginning|top)(?= |$)",
    (what, where) =>
      `, put ${what.trim()} at the ${/end|last/.test(where) ? "end" : "beginning"}`,
  ),
  // "slide 7 should be slide 3"
  rule(
    `${START}(?:the )?(page|slide) (\\d+) (?:should|must|needs to|has to|ought to|is supposed to) (?:be|become|go to|come at|sit at|go at|move to) (?:the )?(?:(?:page|slide|position|number|at|as) )*(\\d+|1th|last)(?: (?:page|slide|one))?${END}`,
    (kind, from, to) =>
      `move ${kind} ${from} to ${/^\d+$/.test(to) ? "position " + to : "the " + (to === "last" ? "end" : "beginning")}`,
  ),
  // "move the image one page forward": the number counts pages, it doesn't name the image.
  rule(
    "(?<=\\b(?:move|shift|push|bring) (?:(?![,;.] )\\S+ ){1,5}?)(?<!\\bby )(one|an?|\\d+) (pages?|slides?) (?=(?:forwards?|ahead|later|further|backwards?|back|earlier)(?: |$))",
    "by $1 $2 ",
  ),
  // "to after page 2" is "after page 2".
  rule(
    "\\bto (?=(?:right |just |immediately )?(?:after|before|behind) (?:the )?(?:page|slide|\\d|1th|last))",
    "",
  ),
  rule(
    `${START}(?:(?:cut|reduce|make|shrink|resize|scale|bring) )?(?:(?:it|them|this|these) )?(?:(?:down )?to )?half (?:of )?(?:(?:the|its|their) )?(?:dimensions?|width and height|resolution|pixels?|pixel size)${END}`,
    "resize to pct:50",
  ),
  // A word written across the pages is a watermark.
  rule(
    `${START}(?:put|add|place|write|print|type|stamp) (?:the (?:word|text) )?${A_WORD}(\\S+) (?:diagonally )?(?:across|all over) (?:all|every|each|all the|the)(?: single)? pages?${END}`,
    "stamp $1 across every page",
  ),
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
  // "It is wrong, do this to it": the pronoun means the thing the remark was about. The comma is
  // often left out. What someone says not to do never becomes a request.
  rule(
    `${START}(${PAGES}|${THING}) (?:is|are|was|were|came out|come out|looks?|seems?|feels?) ${REMARK}(?:${JOIN})?${ASKED}(${VERB}|get rid of|bring|get) ${IT}(?= |$)`,
    (thing, _remark, verb) => `${verb} ${thing}`,
  ),
  // "It is sideways, turn it clockwise": still the same file, so only the remark goes.
  rule(
    `${START}(?:it|this|that|they|these|those) (?:is|are|was|were|came out|looks?|seems?) ${REMARK}(?:${JOIN})?${ASKED}(?=(?:${VERB}|get rid of|bring|get) (?:it|them)(?: |$))`,
    "",
  ),
  // "Don't compress it, just remove page 2"
  rule(
    `${START}(?:don't|do not) (${VERB})(?: (?:${IT}|anything|the (?:pdf|file|document|image)))? (?:[,;.] )?(?:and |but )?(?:just|only|instead) (?!\\1\\b)(?=${VERB}\\b)`,
    "",
  ),
  // An exception said as a request of its own.
  rule(
    `(?<=\\S )(?:[,;.] (?:but |and )?(?:skip|ignore|leave out|not)|(?:but|and) (?:skip|ignore|leave out)) (?!(?:more|over|above|bigger|larger|less|exceeding|beyond) |(?:the )?(?:pages?|slides?|(?!file:)\\S*\\d))${SOME}${END}`,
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
