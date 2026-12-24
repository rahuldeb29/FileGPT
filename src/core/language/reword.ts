/**
 * Everyday sentence shapes, rewritten into the plain instruction the grammar reads:
 *
 *   how do i shrink a pdf                         → shrink a pdf
 *   pages 5 to 8 are not needed , take them out   → remove pages 5 to 8
 *   except for the logo , make every image 800 …  → make every image 800 … except the logo
 *
 * Rules only reorder or rename words that were said. They never add a file, a page or a number,
 * and whatever they leave unread still stops the parse.
 */
import { clauses } from "./clauses";
import { FORMATS, NOUNS } from "./lexicon";
import { VERB_LIKE } from "./reader";

const VERB = `(?:${[...VERB_LIKE].join("|")})`;
const KIND = `(?:${[...new Set([...Object.keys(NOUNS), ...Object.keys(FORMATS)])].join("|")})`;
const TYPE =
  "(?:pdf|word|docx|excel|xlsx|csv|tsv|json|xml|yaml|txt|png|jpg|webp|gif|heic|svg|tiff|bmp|mp4|mov|webm|mkv|avi|mp3|wav|flac|ogg|m4a|aac)";
const SOUND = "(?:mp3|wav|flac|ogg|m4a|aac)";
const PICTURE = "(?:png|jpg|webp|gif|heic|svg|tiff|bmp)";
/** The start of an instruction. */
const START = "(?:^|(?<=(?:^| )(?:[,;.]|and|then|but|so) ))";
/** The end of an instruction. The text always ends in a space. */
const END = "(?= ?(?:$|(?:[,;.]|and|then|but|so) ))";
/** Whole words up to the next stop, each with its space, so matching can't backtrack. */
const SOME = "((?:(?!(?:[,;.]|then) )\\S+ )+?)";
const SEND =
  "(?:upload|email|mail|send|share|submit|post|print|publish|attach|present|forward|hand)";
const SENDING =
  "(?:uploading|emailing|mailing|sending|sharing|submitting|posting|printing|publishing|attaching|presenting|forwarding)";
const CHANNEL =
  "(?:email|mail|gmail|outlook|whatsapp|telegram|instagram|facebook|slack|discord|teams|portal|website|web|boss|client|customer|teacher|office|printer)";
const POOR =
  "(?:blurry|fuzzy|pixelated|grainy|ugly|terrible|awful|horrible|bad|unreadable|worse|noisy)";
const SMALLER = "(?:compress|shrink|reduce|squeeze|lower)";

type Change = string | ((...groups: string[]) => string);
const rule = (source: string, change: Change): [RegExp, Change] => [
  new RegExp(source, "g"),
  change,
];

const RULES: [RegExp, Change][] = [
  // Words about the manner, not the result.
  rule(
    " ?\\b(?:for free|in bulk|in one go|in one pass|in 1 go|(?:most )?(?:easily|efficiently|properly|correctly|effectively))\\b",
    "",
  ),
  rule(
    " ?\\b(?:recursively|automatically|losslessly (?=lossless)|(?:all )?at once|all at the same time|at the same time)(?= |$)",
    "",
  ),
  rule("\\bdirect from\\b", "from"),
  rule(
    `(?<=(?:^|[,;.] |\\b(?:to|and|then|or|can|i|you) ))(?:automated |automatic )?(?:batch|bulk|mass) (?=(?:${VERB}|converting|merging|compressing|resizing|renaming)\\b)`,
    "",
  ),
  // "lossless", said as a manner.
  rule(`\\blosslessly (${VERB}) ${SOME}${END}`, "$1 $2without losing quality "),
  rule(`(${VERB}) ${SOME}losslessly${END}`, "$1 $2without losing quality "),
  // "how to simply …", "how can I maximally …"
  rule(
    `(?<=(?:^|\\b(?:to|i|we|you|can) ))(?:simply|quickly|just|actually|really|automatically|conveniently) (?=${VERB}\\b)`,
    "",
  ),
  rule(
    `\\b(?:maximum|maximally|max|heavily|strongly|aggressively) (${SMALLER}) ${SOME}${END}`,
    "$1 $2as much as possible ",
  ),
  // "JPG to PDF conversion", "PDF to Word conversion software"
  rule(
    `(?<=\\S )(?:conversion|converter|convertor|converting)(?: (?:software|tool|app|program|utility))?${END}`,
    "",
  ),
  rule(
    `${START}(merg|combin|convert|compress|split|rotat|resiz|crop|extract|delet|remov|insert)(?:ing|e of|ion of|sion of|ing of) (?=\\S)`,
    (stem) =>
      ({
        merg: "merge",
        combin: "combine",
        rotat: "rotate",
        resiz: "resize",
        delet: "delete",
        remov: "remove",
      })[stem] ?? stem,
  ),
  // "How do I …", "is there a way to …"
  rule(
    `^(?:(?:(?:what is|what's) )?(?:the )?(?:best|easiest|fastest|quickest|simplest|easy|quick|simple) way (?:to|of|for)|(?:is there|there is) (?:a|an|any)(?: (?:free|easy|quick|simple|fast|good|simpler|better))? way (?:to|of)|is it possible to|looking for a way to|(?:(?:i )?(?:am|i'm) )?(?:trying|looking|hoping) to|how (?:to|do i|do we|do you|would i|should i|does one)|how|can|could|be able to|able to) (?=(?:not )?${VERB}\\b)`,
    "",
  ),
  rule(
    `(?<!into )\\b(?:multiple|several|many|various|(?:2|one) or more|an? (?:bunch|number|series|set|directory|folder|batch|pile|lot) (?:full )?of|lots of|hundreds of|dozens of|thousands of|\\d{3,}) (?=(?:\\S+ )?(?:${KIND}s|${TYPE}|office documents)\\b)`,
    "",
  ),
  // "image PNG", "an m4a sound file", "Word document": one thing said twice.
  rule(`\\bimages? (?=${PICTURE}\\b)`, ""),
  rule(`\\b(${SOUND}) (?:audio|sound|music|song)(?= |$)`, "$1"),
  rule(
    "\\b(?:microsoft|ms) (?=(?:office|word|excel|powerpoint|presentation)\\b)",
    "",
  ),
  rule("\\b(?:a )?valid (?=(?:json|csv|xml|yaml|pdf)\\b)", ""),
  rule(
    "\\b(?:iphone|ipad|android|mac|windows|web|browser|whatsapp|tv) (?:playable|compatible|friendly|ready|supported) (?=\\S)",
    "",
  ),
  // "screenshots in PNG to JPG", "audio from OGG to MP3", "images from JPEG to PNG"
  rule(
    `\\b(?:images?|files?|screenshots?|photos?|pictures?|audio|sound|music|videos?|documents?)(?: files?)? (?:in|from) (${TYPE})s? (?:format )?(?=(?:to|into) )`,
    "$1s ",
  ),
  // "video files, i.e. MKV to MP4"
  rule(
    `\\b(?:images?|files?|audio|videos?|documents?)(?: files?)? (?:, )?(?:i ?[.]? ?e|e ?[.]? ?g|for example|such as|like)(?: [.:,])* (${TYPE})s? (?=(?:to|into) )`,
    "$1s ",
  ),
  // A remark about the file in brackets: "my PDF (two pages) to …"
  rule(
    `(?<=\\b${KIND}s? ), \\d+ (?:pages?|slides?|images?) ,? ?(?=(?:to|into|under|below|so) )`,
    "",
  ),
  rule("(?<=\\S) , (?=(?:with|using|via) ocr\\b)", " "),

  rule(
    ` ?\\b(?:in|from|inside|within) (?:a|the|this|my|one|the same) (?:directory|folder)(?= |$)`,
    "",
  ),
  rule(`\\b(${KIND})'s(?=$| (?:to|into|in|as|and|[,;.])(?: |$))`, "$1s"),
  rule(
    `\\b(${PICTURE})s? or (${PICTURE}s?)(?= (?:images? |files? )?(?:to|into|as) )`,
    "$1s and $2s",
  ),
  // What to leave alone about the picture data.
  rule(
    "\\bwithout (?:any )?(?:re ?encoding|recompressing|recompression|compressing|compression)(?: (?:it|them|the images?))?(?= |$)",
    "keeping lossless quality",
  ),
  rule(
    "\\bwithout (?:any )?(?:downsampling|resampling|downscaling)(?: (?:it|them|the images?))?(?= |$)",
    "without losing quality",
  ),
  rule(
    " ?\\bby (?:reducing|lowering|decreasing|dropping) (?:the )?(?:image )?(?:quality|resolution)(?: of (?:the |its |their )?images)?(?= |$)",
    "",
  ),
  rule(
    "\\bwithout (?:a |making (?:it |a )|creating a |getting a )?(?:huge|big|large|massive|giant|bloated)(?: (?:file size|size|file|pdf))?(?= |$)",
    "and compress it",
  ),
  rule(
    `(?<=\\b${SMALLER} (?:the |a |this |my |our )?)pdf (?:full |made )?of (?:scanned )?(?:images|pages|scans)\\b`,
    "pdf",
  ),
  // Tools named as things: "PDF to Word converter", "PDF merger".
  rule(
    `^(?:an? |the )?(${KIND}) (?:to|2) (${KIND}) (?:converter|conversion|convertor)(?= ?$)`,
    "$1 to $2",
  ),
  rule(
    `^(?:an? )?(${KIND})(?: files?)? (?:merger|joiner|combiner)(?= ?$)`,
    "merge $1s",
  ),
  rule(
    `^(?:an? )?(${KIND})(?: files?)? (?:compressor|optimizer|reducer|shrinker)(?= ?$)`,
    "compress $1",
  ),
  rule(`^(?:an? )?(${KIND})(?: files?)? splitter(?= ?$)`, "split $1"),
  // "JPG to PDF" is about every JPG.
  rule(`${START}(${TYPE}) (to|into) (?=${TYPE}${END})`, "$1s $2 "),
  rule(`\\b(to|into|as) (${TYPE}) (?:images?|videos?|audio)${END}`, "$1 $2"),
  rule(
    `\\b(${TYPE}) and (${TYPE}) (?:images|files|videos|documents|pictures)(?= |$)`,
    "$1s and $2s",
  ),
  rule("\\bscreen (?:recording|capture|record)(s|'s)?(?= |$)", "video$1"),
  rule(
    `(?<=\\b(?:${SMALLER.slice(3)} (?:(?!and |then |[,;.] )\\S+ )*?\\S+)'s (?:file ?)?size(?= |$)`,
    "",
  ),
  rule(`\\b(${VERB}) or \\1\\b`, "$1"),
  rule(`\\b(${KIND}) \\1(?= |$|s)`, "$1"),
  // "Export to CSV from Excel"
  rule(
    `${START}(convert|export|save) (?:to|as) (${TYPE}) from (?:an? |the |my )?(${TYPE})${END}`,
    "$1 $3s to $2",
  ),
  rule("\\btransform (?=[^,;.]+ (?:to|into) )", "convert "),
  rule(
    "(?<=\\b(?:remove|delete|cut|take out) [^,;.]+?) (?:[,;.] )?and (?:then )?(?:glue|put|stitch|join|stick|merge)(?: (?:it|them|the rest|everything))? back together(?: again)?",
    "",
  ),
  rule(
    "\\bin the (?:correct|right|proper|same|original|given|displayed|listed) order\\b",
    "in this order",
  ),
  rule(
    "\\b(?:with(?:out)?) (?:much|any|significant|noticeable|visible|major|big)(?: (?:quality))? loss(?: of quality| in quality)?\\b",
    "without losing quality",
  ),
  rule(
    "(?<=\\b(?:merge|combine|join) [^,;.]+?) into (?:a |the )?(?:larger|bigger|big|large|long|longer|single|combined|whole|complete) (?=(?:document|file|pdf|word|presentation|spreadsheet)\\b)",
    " into one ",
  ),
  // One document out of several files.
  rule(
    "(?:\\b(?:a|an|one|1|single) )*\\b(?:multi ?paged?|multiple page|many page) (?=(?:pdf|document)\\b)",
    "one ",
  ),
  rule(
    `\\buse ${SOME}to (?:make|create|build|form) (?=(?:a|an|one|1) (?:single |new )?${KIND}\\b)`,
    "convert $1into ",
  ),
  rule(
    `(?<=\\b(?:merge|combine|join|stitch|convert|turn) [^,;.]+) to (?:get|make|create|form|produce|have|give) (?=(?:a|an|one|1) (?:single |new |combined )?${KIND}\\b)`,
    " into ",
  ),
  rule(
    "\\b(?:merge|combine|join|append)(?: and| or)? (merge|combine|join)\\b",
    "$1",
  ),
  rule(
    " ?\\b(?:(?:according to|by|in (?:the )?order of|ordered by|sorted by|based on) (?:their |the )?(?:file )?names?|alphabetically|in alphabetical order)(?= |$)",
    " by-name",
  ),
  rule(`${START}(?!${VERB}\\b)((?:\\S+ )*?)together (?=(?:in|into|as) )`, "$1"),
  // Scans and text recognition.
  rule(
    "\\b(?:make|create|generate|build) (?:an? )?searchable (?:pdfs?|documents?)(?: files?)?(?: (?:using|with|via) ocr)? (?:from|of|out of) ",
    "ocr ",
  ),
  rule(
    "\\bmake (?:the |its |this |my )?(?:scanned )?text (?:searchable|selectable|copyable|readable by search)\\b",
    "ocr",
  ),
  rule(
    "(?<=\\bmake [^,;.]+?) (?:text )?(?:selectable|copyable|text searchable)\\b",
    " searchable",
  ),
  rule(
    "\\bsearchable ,? ?(?:by |with |using |via )?ocr\\b(?: ,)?",
    "searchable",
  ),
  // Beginning and ending a document with something.
  rule(
    `${START}(?:start|begin|open) (?:the |this |my )?(?:pdf|document|presentation|file) (?:off )?with ${SOME}${END}`,
    (thing) => `insert ${thing.trim()} as page 1`,
  ),
  rule(
    `${START}(?:end|finish|close) (?:the |this |my )?(?:pdf|document|presentation|file) (?:off )?with ${SOME}${END}`,
    (thing) => `insert ${thing.trim()} at the end`,
  ),
  rule("\\b(?:straight|immediately) (?=(?:after|before)\\b)", "right "),
  rule("(?<=\\S )(?:and )?nothing (?:else|more)(?= ?(?:$|[,;.] ))", ""),
  // Limits.
  rule(
    "\\bkeep ((?:it|this|that|them|(?:the|this|my) [a-z]+(?: [a-z]+)?) )(?=(?:under|below|within|less than|smaller than|up to|at most|no more than|at) (?:most )?size:)",
    "get $1",
  ),
  rule(
    `\\bbring ${SOME}down (?:to )?(?=(?:below |under )?size:)`,
    "compress $1to ",
  ),
  rule(
    "\\b(?:can't|cannot|can not|must not|mustn't|should not|shouldn't|may not) (?:be|go|get)(?: any)? (?:more|bigger|larger|over|above|higher|heavier)(?: than)?(?= size:)",
    "must be below",
  ),
  rule(
    `${START}(?:(?:this|it|that|the) )?(?:${KIND} )?(?:has|needs|have|got|is going|will have|must) (?:to )?(?:go|be sent|be emailed|be uploaded|be shared|be submitted|be posted)(?: (?:(?!and|then|so|keep|make)[a-z]+)){0,4}? ${CHANNEL} (?:, )?(?:so |and )?(?=\\S)`,
    "",
  ),
  rule(`(?<=\\S) (?:to|for) print(?:ing)?${END}`, ""),
  rule(` ?\\bbefore (?:i|we) ${SEND}\\b(?: (?!and |then |so )[a-z]+)*`, ""),
  rule(
    ` ?\\bbefore ${SENDING}\\b(?: (?:it|this|them|that|these|online|the [a-z]+|to [a-z]+(?: [a-z]+)?))*`,
    "",
  ),
  rule(
    `${START}(?:make (?:it|this) )?as (?:small|tiny|light) as (?:you can(?: get (?:it|this))?|it can (?:be|get)|it gets|can be)\\b`,
    "make it as small as possible",
  ),
  rule(
    "\\b(?:i |we )?(?:don't|do not|doesn't) (?:really )?(?:care|mind|worry|bother)(?: (?:about|if|how|for|what))? (?:the )?(?:image )?(?:quality|looks?|it looks?|it gets|it is)\\b(?: [a-z]+)*?" +
      END,
    "any-quality",
  ),
  rule(
    "\\b(?:the )?(?:image )?quality (?:doesn't|does not|don't|isn't|is not|not) (?:really )?(?:matter|matters|important|an issue|a concern|needed)\\b(?: at all| much)?",
    "any-quality",
  ),
  rule(
    "\\b(?:regardless of|whatever|no matter) (?:the )?quality\\b",
    "any-quality",
  ),
  rule(
    `\\b(?:i |we )?(?:don't|do not) want (it|them|this|that|the [a-z]+)(?: to (?:be|look|get|become|come out|end up|appear))? (?=(?:too |so |all |very |any )?${POOR}\\b)`,
    "don't make $1 ",
  ),
  // Taking things out.
  rule(
    `${START}take (?!(?:out|off|away|back|that|it all)\\b)${SOME}(?:out|off|away)(?= |$)(?! and (?:put|place|move|insert))( of(?= ))?`,
    (thing, of) => `remove ${thing.trim()}${of ? " from" : ""}`,
  ),
  rule(
    `${START}(?:i |we )?(?:don't|do not|no longer) (?:need|want) (?!it|them|any|to\\b|the (?:quality|size))(?![^,;.]* to )${SOME}(?:any ?more |anymore )?${END}`,
    (thing) => `remove ${thing.trim()}`,
  ),
  rule(
    `${START}((?:the |my )?(?:pages?|slides?|1th|last|\\d)[^,;.]*?) (?:(?:is|are) (?:not|no longer)|isn't|aren't) (?:needed|required|necessary|useful|relevant|wanted)(?: any ?more| anymore)?`,
    "remove $1",
  ),
  rule(
    "(?<=\\bremove [^,;.]+?) (?:[,;.] )?(?:and |so |just )?(?:remove|delete|drop|cut|discard|get rid of|take out) (?:them|it|those|that)(?: out| off)?(?= |$)",
    "",
  ),
  rule(
    "(?<=\\bremove [^,;.]+?) (?:[,;.] )?(?:and |so |just )?take (?:them|it|those|that) (?:out|off|away)(?= |$)",
    "",
  ),
  // Keeping a part.
  rule(
    `${START}from ${SOME}(?:i |we )?(?:only|just)(?: (?:need|want|keep))? ${SOME}${END}`,
    (source, part) => `keep only ${part.trim()} from ${source.trim()}`,
  ),
  rule(
    `${START}(?:give|make|create|build|get|generate)(?: me)?(?: (?:a|an|one|1|another))?(?: (?:new|separate|single|smaller|shorter))? (?:pdf|document|file|presentation)(?: that (?:only )?(?:has|contains)| with| containing| of| from)(?: only| just)? (?=(?:the )?(?:(?:1th|last) (?:\\d+ )?pages?|pages?(?! number)|\\d+(?:th)? |odd |even ))`,
    "extract ",
  ),
  // Order.
  rule(
    `(?:\\b(pages?|slides?) )?\\b(\\d+(?:th)?|last) and (?:the )?(?:(?:page|slide) )?(\\d+(?:th)?|last)(?: (?:page|slide)s?)? (?:should |must |needs? to |have to |can )?(?:trade|swap|switch|exchange|change) (?:places?|positions?|spots?)`,
    (noun, a, b) => `swap ${noun ? noun + " " : "pages "}${a} and ${b}`,
  ),
  rule(
    "\\b(?:turn|flip|switch) (?:the )?(?:(?:page|slide) order|order of (?:the )?(?:pages|slides)|pages|slides) around\\b",
    "reverse the pages",
  ),
  rule(
    "\\b(?:put |arrange |sort |order )?(?:the |all |all the )?(?:pages|slides) (?:in |into )?(?:the |an )?(?:opposite|reverse|reversed|backwards?)(?: order)?(?= |$)",
    "reverse the pages",
  ),
  rule(
    "(?<=\\breverse [^,;.]+?) (?:, )?so (?:that )?(?:the )?last (?:page |slide |one )?(?:is|comes|goes|becomes|will be) (?:the )?1th(?: (?:one|page|slide))?",
    "",
  ),
  rule(
    "\\btake back(?: (?:the|my|that))?(?: (?:last|previous|latest))?(?: (?:change|step|edit|one|thing|action|move))?(?= |$)",
    "undo",
  ),
  // Turning and cropping pictures.
  rule("\\b(?:a |one |1 )?three quarters? turn\\b", "deg:270"),
  rule("\\b(?:a |one |1 )?half(?: a)? turn\\b", "deg:180"),
  rule(
    "\\b(?:a |one |1 )?quarter(?: of a)? turn\\b|\\ba quarter (?=(?:to the (?:left|right)|clockwise|counterclockwise)\\b)",
    "deg:90 ",
  ),
  rule(
    `\\bturn ${SOME}(?=(?:by )?deg:|(?:to the )?(?:left|right)\\b|clockwise|counterclockwise|upside down|sideways)`,
    "rotate $1",
  ),
  rule(
    `\\bcut ${SOME}(?:down )?(?:to|into) (?=(?:an? )?(?:perfect )?square\\b|ratio:|dim:)`,
    "crop $1to ",
  ),
  rule(
    `\\bmake ${SOME}(?:an? )?(?:perfect )?square${END}`,
    (thing) => `crop ${thing.trim()} to a square`,
  ),
  rule(
    `\\bcut ${SOME}(?:up )?into (?=(?:files|parts|pieces|chunks|sections|halves|half|\\d+|separate|individual|single|equal)\\b)`,
    "split $1into ",
  ),
  rule(
    "\\binto (?:files|parts|pieces|chunks|sections|documents|pdfs) (?:of|with) (\\d+) (pages?|slides?)(?: each)?",
    "into files of $1 $2",
  ),
  rule(
    "\\binto (?:(?:individual|separate|different|single|its|their|own) )+(?:pdf )?(?=pages\\b)",
    "into single ",
  ),
  // Formats.
  rule(
    `(?<=\\b(?:convert|change|turn|export) )(?:an? )?(${TYPE}) (?=(?:files? )?(?:to|into) )`,
    "$1s ",
  ),
  rule(" ?\\b(?:back )?to me\\b(?: back)?", ""),
  rule(
    `${START}(?:edit|modify|work on|update) ${SOME}in (?:microsoft |ms )?(word|excel)(?= |$)`,
    "convert $1to $2",
  ),
  rule(
    `${START}give (?:me )?(?=(?:a|an) ${KIND}(?: file| version| copy| image| document)?${END})`,
    "convert it to ",
  ),
  rule(
    `\\b(unzip|unpack|extract) ${SOME}(?:in|into|to) (?:a|an|one|1|the same)(?: single| new)? (?:directory|folder)(?: structure)?(?= |$)`,
    "$1 $2",
  ),
  rule(
    `${START}(?:(?:just|only) )?(?!${VERB}\\b)${SOME}(?:in|into|as|inside) (?:a|an|one|1)(?: single)? zip(?: file| folder)?${END}`,
    (list) => `zip ${list.trim()}`,
  ),
  // An exception said first.
  rule(
    `${START}(?:except(?: for)?|apart from|other than|excluding|besides|leaving out|not counting|ignoring) ${SOME}(?:, )?(${VERB} (?:(?!(?:[,;.]|and|then) )\\S+ )+)`,
    (who, what) => `${what.trim()} except ${who.trim()} `,
  ),
];

/** Text to swap inside a Word file: "change 2025 to 2026 everywhere". */
const SWAP = new RegExp(
  `${START}(?:change|replace|switch|update|correct) (?:the word |the year |the name )?(\\d{3,}|[a-z]{2,}) (?:to|into|with|by) (\\d{3,}|[a-z]{2,})((?: (?:everywhere|throughout|in all places|all over|wherever it appears))?)(?= |$)`,
  "g",
);

export function reword(words: readonly string[], strings: string[]): string[] {
  let text = words.join(" ") + " ";
  // Running the rules twice lets one shape uncover another, such as "how do i take … out".
  for (let pass = 0; pass < 2; pass++) {
    text = clauses(text);
    for (const [from, to] of RULES) {
      const next =
        typeof to === "string"
          ? text.replace(from, to)
          : text.replace(
              from,
              (_, ...groups) =>
                to(...groups.map((g) => (typeof g === "string" ? g : ""))) +
                " ",
            );
      if (next !== text) text = next.replace(/ {2,}/g, " ").trim() + " ";
    }
  }
  text = text.replace(SWAP, (all, a: string, b: string, scope: string) => {
    // Plain words are only text when the request says "everywhere". Years speak for themselves.
    if (!scope && !(/^\d+$/.test(a) && /^\d+$/.test(b))) return all;
    return `replace str:${strings.push(a) - 1} with str:${strings.push(b) - 1}${scope}`;
  });
  return text.split(" ").filter(Boolean);
}
