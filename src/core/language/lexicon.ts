/**
 * Words the interpreter knows. Spelling fixes happen here and only here: file names, quoted text
 * and numbers are protected before any of this runs.
 */
import type { UKind } from "../docs/kinds";

const split = (s: string) => s.split(/\s+/).filter(Boolean);

/** Chat spellings and pure variants. Meaning-level synonyms live with the grammar. */
export const VARIANTS = new Map(
  split(`
  nd:and n:and &:and plus:and tht:that dat:that da:the teh:the ths:this wrd:word pls:please
  plz:please plse:please u:you ur:your rezise:resize pg:page pgs:pages pge:page ppt:presentation
  ppts:presentations pptx:presentation powerpoints:presentations powerpoint:presentation
  deck:presentation decks:presentations slideshow:presentation pic:image pics:images
  picture:image pictures:images photo:image photos:images photograph:image photographs:images
  foto:image fotos:images img:image imgs:images screenshot:image screenshots:images snapshot:image jpeg:jpg jpegs:jpgs
  doc:document docs:documents workbook:spreadsheet workbooks:spreadsheets
  movie:video movies:videos clip:video clips:videos song:audio songs:audios
  track:audio recording:audio recordings:audios archive:zip archives:zips bg:background
  bgs:backgrounds backdrop:background centre:center grey:gray optimise:compress
  optimize:compress organise:organize summarise:summarize recognise:recognize colour:color colours:colors
  thru:through til:until till:until pos:position w:with wo:without mv:move del:delete
  dup:duplicate yml:yaml markdown:md exif:metadata worksheet:sheet worksheets:sheets
  thx:thanks wanna:want gimme:give lemme:let aswell:also smol:small dont:don't doesnt:don't
  cant:can't lighten:compress stack:merge squash:compress crush:compress crunch:compress slim:compress downsize:compress
  decrease:reduce lessen:reduce diminish:reduce minimize:compress minimise:compress minify:compress condense:compress optimized:compressed
  club:merge interchange:swap glue:merge fuse:merge unite:merge staple:merge unify:merge amalgamate:merge
  slot:insert slip:insert slap:insert tack:insert shove:insert embed:insert
  eliminate:remove scrap:remove omit:remove axe:remove chuck:remove ditch:remove wipe:remove
  divide:split chop:cut slice:cut shorten:trim versions:version duplicates:duplicates
  enlarge:enlarge photograph's:image's shud:should shuld:should shoud:should
  resumes:resumes selfie:image selfies:images`).map(
    (pair) => pair.split(":") as [string, string],
  ),
);

/** Words a misspelling may be corrected to. */
const VOCABULARY = new Set(
  split(`move remove delete erase discard insert add place put attach append slide slides
  page pages merge combine join stitch compress shrink reduce squeeze resize scale convert
  turn change export save background backgrounds image images picture pictures photo photos
  reverse swap exchange alternate interleave position inside before after between duplicate
  copy presentation presentations powerpoint blank rotate clockwise counterclockwise flip
  mirror crop split separate extract protect unlock encrypt decrypt password watermark stamp
  number metadata document documents spreadsheet spreadsheets excel video audio archive
  second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth first beginning
  quality smaller larger under below original everything except without preserve searchable
  editable replace transparent corner bottom right center result previous version consolidate
  organize unzip pixels percent kilobytes megabytes converted compressed selected current
  email nothing everyone needed together single quarter empty excel whatsapp opposite finished resulting horizontally vertically degrees unchanged landscape portrait another resume invoice
  certificate receipt assignment brochure transcript dissertation signature`),
);

/** Everyday words that are one slip away from the vocabulary. Never corrected. */
const COMMON = new Set(
  split(`more file files order over into make made take then from them last keep only this with
  never don't instead than that there these those here have will well were when where what
  which while your some same such sure said each also best better both call care case come
  could down does done easy even ever every fine fire full gave give gone good great hand hard
  help high home hope idea just kind know land late later least left less life like line list
  little live long look looks lose lost love main many mark mean might mind mine most much must
  name near need next nice nine note once open part past pick plan play post rest role rule safe
  sale seen self sell send side size skip small soft sort spot start stay still stop talk tell
  text thank thanks thing think time told took tool tree true type upon used user very view wait
  walk want wide wish work year zero boss store stage paper group table sheet sheets cover shop
  drop shape range force print point points sharp sharper chapter chapters appendix summary
  report letter memo logo color blue green black white brown orange purple yellow pink gray
  about above again being bring close doing found house leave light limit lower other paste
  plain press quick quite reach ready round score serve share short since smart south space speed
  stand state story strip study stuff style super terms their title today total touch tower
  train treat trend trial tried trust truth twice until upper using usual value visit voice watch
  water wheel whole whose within would write wrong yours zones ratio pixel phone month night
  noise north novel offer often heavy shows bigger biggest largest longest shortest finish
  alone along fuzzy blurry grainy crisp clear clean legible decent lossy minimum maximum rename
  xls xlsx merged moved deleted removed added inserted placed rotated turned turning making saving
  mirrored flipped cropped replaced scaled resized changed charge chance grammar french spanish
  german english seconds minute minutes lock locked album mode more means email shift shape
  stick stack sticky image-only exported squares square large huge tiny switch slip slide slot
  pop trim snip clip grip ship skip strip stamp swap snap wrap scrap bind blend mix mixed match
  patch catch batch fetch reading reader spread spreads posted hosted listed tested rested
  border boarder pack packed packs lack track paced paged pages' aged imaged mirage manage
  managed ranges change's exact extra external expert expect except accept copies copied
  pasted tasted wasted removes moves mover merges emerge verge adds ads odd and end ends
  saves saver savage sale safe scan scans scanned scale's sealed sizes sized resizing rotates
  location notation rotation convention conversion conversions versions verse verses reverse's
  stated states dates rates plates plate plane plan plant replant place's lace race trace
  ordinal original's signal formal normal forms formats former farmer format formatted
  blank's bank bland blink plank flank black back pack rack sack numbers numbered lumber
  member under's wonder ponder thunder hunder below's bellow yellow mellow fellow
  third thirds bird gird tenth tent tents month sixth fifth fist first's list lists
  corner's coroner center's enter enters inter renter quantity qualify equality
  results resulted insult consult adult presenting present presents prevent
  converter merger splitter compressor joiner combiner quarters turns straight
  places trade trades finalize finalise readable readability clarity legibility sharpness rasterize flatten`),
);

/** One insertion, deletion, substitution or transposition. */
export function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length > b.length) return near(b, a);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] &&
      a[i + 1] === b[i] &&
      a.slice(i + 2) === b.slice(i + 2))
  );
}

/** Edit distance with transpositions. Used for file names and long words. */
export function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => {
    const row = Array<number>(b.length + 1).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(
        d[i - 1]![j]! + 1,
        d[i]![j - 1]! + 1,
        d[i - 1]![j - 1]! + Number(a[i - 1] !== b[j - 1]),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  return d[a.length]![b.length]!;
}

export const known = (word: string) =>
  VOCABULARY.has(word) ||
  COMMON.has(word) ||
  VARIANTS.has(word) ||
  numberWord(word) !== null;

const once = (w: string) => w.replace(/(.)\1+/g, "$1");
const letters = (w: string) => [...w].sort().join("");
/** Same letters with two neighbours swapped, or a letter doubled or halved: never another word. */
const slip = (a: string, b: string) =>
  once(a) === once(b) ||
  (a.length === b.length && letters(a) === letters(b) && near(a, b));

const SPELLED = new Map<string, string>();
/** The same words are read again on every key press, so each is only looked up once. */
export function spell(word: string): string {
  let is = SPELLED.get(word);
  if (is === undefined) {
    if (SPELLED.size > 2000) SPELLED.clear();
    SPELLED.set(word, (is = correct(word)));
  }
  return is;
}
function correct(word: string): string {
  const fixed = VARIANTS.get(word);
  if (fixed) return fixed;
  if (word.length < 4 || known(word)) return word;
  const slips = [...VOCABULARY, ...COMMON, ...VARIANTS.keys()].filter(
    (k) => k.length > 3 && slip(word, k),
  );
  if (slips.length) {
    const all = new Set(slips.map((k) => VARIANTS.get(k) ?? k));
    if (all.size === 1) return [...all][0]!;
  }
  let close = [...VOCABULARY].filter((k) => near(word, k));
  if (!close.length && word.length >= 8)
    close = [...VOCABULARY].filter(
      (k) => k.length >= 7 && distance(word, k) === 2,
    );
  // "pags" is one slip from both page and pages. Keep the number that was typed.
  if (new Set(close.map((k) => k.replace(/s$/, ""))).size !== 1) return word;
  const hit =
    close.find((k) => k.endsWith("s") === word.endsWith("s")) ?? close[0]!;
  return VARIANTS.get(hit) ?? hit;
}

const UNITS = split(
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen",
);
const ORDINALS = split(
  "zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth",
);
const TENS = split(
  "zero ten twenty thirty forty fifty sixty seventy eighty ninety",
);

/** A number word, or null. */
export function numberWord(
  word: string,
): { value: number; ordinal: boolean } | null {
  let i = UNITS.indexOf(word);
  if (i >= 0) return { value: i, ordinal: false };
  i = ORDINALS.indexOf(word);
  if (i > 0) return { value: i, ordinal: true };
  i = TENS.indexOf(word);
  if (i > 0) return { value: i * 10, ordinal: false };
  i = TENS.indexOf(word.replace(/ieth$/, "y"));
  if (i >= 2) return { value: i * 10, ordinal: true };
  return null;
}

/** What a file can be turned into, by the words people use. */
export type Format = UKind | "image" | "video" | "audio";
export const FORMATS: Readonly<Record<string, Format>> = {
  pdf: "pdf",
  word: "docx",
  docx: "docx",
  presentation: "pptx",
  excel: "xlsx",
  xlsx: "xlsx",
  spreadsheet: "xlsx",
  csv: "csv",
  tsv: "tsv",
  json: "json",
  xml: "xml",
  yaml: "yaml",
  text: "txt",
  txt: "txt",
  md: "md",
  jpg: "jpeg",
  png: "png",
  webp: "webp",
  gif: "gif",
  image: "image",
  mp4: "mp4",
  webm: "webm",
  mov: "mov",
  mkv: "mkv",
  avi: "avi",
  mp3: "mp3",
  wav: "wav",
  aac: "aac",
  flac: "flac",
  ogg: "ogg",
  m4a: "m4a",
  audio: "audio",
  video: "video",
  html: "html",
  svg: "svg",
  heic: "heic",
  avif: "avif",
  tiff: "tiff",
  bmp: "bmp",
};

export const IMAGE_KINDS: readonly UKind[] = [
  "jpeg",
  "png",
  "webp",
  "gif",
  "bmp",
  "avif",
  "heic",
  "tiff",
  "svg",
];
const VIDEO: UKind[] = ["mp4", "mov", "webm", "mkv", "avi"];
const AUDIO: UKind[] = ["mp3", "wav", "ogg", "flac", "m4a", "aac"];

/** Nouns that name files, and the kinds they cover. Empty means any file. */
export const NOUNS: Readonly<Record<string, readonly UKind[]>> = {
  image: IMAGE_KINDS,
  logo: IMAGE_KINDS,
  jpg: ["jpeg"],
  png: ["png"],
  webp: ["webp"],
  gif: ["gif"],
  svg: ["svg"],
  heic: ["heic"],
  pdf: ["pdf"],
  presentation: ["pptx", "ppt"],
  office: ["docx", "pptx", "xlsx", "doc", "ppt", "xls"],
  word: ["docx", "doc"],
  docx: ["docx"],
  document: [
    "pdf",
    "docx",
    "pptx",
    "xlsx",
    "doc",
    "ppt",
    "xls",
    "txt",
    "md",
    "html",
  ],
  spreadsheet: ["xlsx", "xls"],
  excel: ["xlsx", "xls"],
  xls: ["xls"],
  xlsx: ["xlsx"],
  csv: ["csv"],
  tsv: ["tsv"],
  json: ["json"],
  xml: ["xml"],
  yaml: ["yaml"],
  txt: ["txt"],
  md: ["md"],
  video: VIDEO,
  audio: AUDIO,
  mp4: ["mp4"],
  mov: ["mov"],
  webm: ["webm"],
  mkv: ["mkv"],
  avi: ["avi"],
  mp3: ["mp3"],
  wav: ["wav"],
  flac: ["flac"],
  ogg: ["ogg"],
  m4a: ["m4a"],
  aac: ["aac"],
  zip: ["zip", "gz", "tar", "7z", "rar"],
  file: [],
  attachment: [],
  upload: [],
  item: [],
};

export const COLORS = split(
  "red orange yellow green blue purple pink brown black white gray",
);

/** Requests people make that no registered operation can do. The reply says so plainly. */
export const CANNOT: Readonly<Record<string, string>> = {
  translate: "translate text",
  summarize: "summarize documents",
  email: "send email",
  mail: "send email",
  send: "send files to anyone",
  post: "post files online",
  share: "share files online",
  publish: "publish files",
  upload: "upload files anywhere",
  sign: "sign documents from an instruction. Edit PDF can place a signature",
  print: "print",
  proofread: "proofread text",
  rewrite: "rewrite text",
  brighten: "adjust brightness",
  darken: "adjust brightness",
  sharpen: "sharpen images",
  blur: "blur images",
  colorize: "recolor images",
  recolor: "recolor images",
  redact: "redact securely",
  transcribe: "transcribe audio",
  subtitle: "add subtitles",
  caption: "add captions",
  mute: "remove a soundtrack",
  stabilize: "stabilize video",
  draw: "draw pictures",
  paint: "draw pictures",
  explain: "explain documents",
  upscale: "upscale images",
  enhance: "enhance images",
  retouch: "retouch images",
  animate: "animate pictures",
  trim: "trim audio or video",
  fix: "correct content",
  correct: "correct content",
  improve: "rewrite or improve content",
};
