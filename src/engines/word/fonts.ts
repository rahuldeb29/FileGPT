import { FontNames } from "@pdf-lib/standard-fonts";
import { StandardFontEmbedder } from "pdf-lib";
import type { FontFacts, Word } from "./page";

/** Decides which font Word shows for a PDF font, and predicts how wide its text becomes. */

/** Reads a file from public/, from the site in a browser or from disk in Node. */
export type LoadAsset = (path: string) => Promise<Uint8Array>;

const OFFICE = [
  "Aptos",
  "Aptos Display",
  "Arial",
  "Arial Black",
  "Arial Narrow",
  "Arial Unicode MS",
  "Bahnschrift",
  "Baskerville Old Face",
  "Bell MT",
  "Bodoni MT",
  "Book Antiqua",
  "Bookman Old Style",
  "Calibri",
  "Calibri Light",
  "Cambria",
  "Cambria Math",
  "Candara",
  "Century",
  "Century Gothic",
  "Century Schoolbook",
  "Comic Sans MS",
  "Consolas",
  "Constantia",
  "Corbel",
  "Courier New",
  "Franklin Gothic Book",
  "Franklin Gothic Medium",
  "Garamond",
  "Georgia",
  "Gill Sans MT",
  "Goudy Old Style",
  "Impact",
  "Leelawadee UI",
  "Lucida Bright",
  "Lucida Console",
  "Lucida Sans",
  "Lucida Sans Unicode",
  "MS Gothic",
  "MS Mincho",
  "Malgun Gothic",
  "Meiryo",
  "Microsoft JhengHei",
  "Microsoft Sans Serif",
  "Microsoft YaHei",
  "Nirmala UI",
  "Palatino Linotype",
  "Perpetua",
  "Rockwell",
  "Segoe UI",
  "Segoe UI Black",
  "Segoe UI Emoji",
  "Segoe UI Light",
  "Segoe UI Semibold",
  "Segoe UI Semilight",
  "Segoe UI Symbol",
  "SimSun",
  "Sitka Text",
  "Sylfaen",
  "Symbol",
  "Tahoma",
  "Times New Roman",
  "Trebuchet MS",
  "Tw Cen MT",
  "Verdana",
  "Vrinda",
  "Webdings",
  "Wingdings",
  "Wingdings 2",
  "Wingdings 3",
  "Yu Gothic",
  "Yu Mincho",
];
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const office = new Map(OFFICE.map((name) => [squash(name), name]));
office.set("timesnewromanps", "Times New Roman");
office.set("couriernewps", "Courier New");
office.set("palatinolinotype", "Palatino Linotype");
office.set("gillsans", "Gill Sans MT");
/** Open fonts drawn to the same widths as a font Word already has. */
const twins: [RegExp, string][] = [
  [
    /^(?:liberationserif|tinos|nimbusroman|nimbusromno9l|texgyretermes|freeserif|termes|stix|times$)/,
    "Times New Roman",
  ],
  [
    /^(?:liberationsans(?!narrow)|arimo|nimbussans|nimbussanl|texgyreheros|freesans|helvetica(?!neue))/,
    "Arial",
  ],
  [
    /^(?:liberationmono|cousine|nimbusmon|texgyrecursor|freemono|courier$)/,
    "Courier New",
  ],
  [/^carlito/, "Calibri"],
  [/^caladea/, "Cambria"],
  [/^gelasio/, "Georgia"],
  [/^(?:texgyrepagella|urwpalladio|palladio|palatino)/, "Palatino Linotype"],
  [/^(?:texgyrebonum|urwbookman|bookman)/, "Bookman Old Style"],
  [
    /^(?:texgyreschola|centuryschl|centuryschoolbook|newcentury)/,
    "Century Schoolbook",
  ],
  [/^(?:texgyreadventor|urwgothic|avantgarde)/, "Century Gothic"],
  [/^arialnarrow|^liberationsansnarrow/, "Arial Narrow"],
];
/** Width of a space in ems, where a PDF leaves it as an empty gap. */
const spaces: Record<string, number> = {
  Arial: 0.278,
  Calibri: 0.226,
  "Calibri Light": 0.226,
  Cambria: 0.22,
  Consolas: 0.55,
  "Courier New": 0.6,
  Garamond: 0.25,
  Georgia: 0.241,
  "Segoe UI": 0.274,
  "Segoe UI Semibold": 0.275,
  Tahoma: 0.313,
  "Trebuchet MS": 0.301,
  Verdana: 0.352,
};
const style =
  /(?:bolditalic|boldoblique|semibolditalic|semibold|demibold|extrabold|ultrabold|bold|italic|oblique|regular|roman|medium|heavy|black|book|thin|extralight|ultralight|light|demi|it|psmt|mt|ps)$/;

export type Target = {
  /** Name written to the document. */
  family: string;
  bold: boolean;
  italic: boolean;
  /** Same outlines or same widths as the PDF, so measured widths carry over. */
  exact: boolean;
  /** Letters keep the PDF's pair kerning and ligatures in Word. */
  kern: boolean;
  smallCaps?: boolean;
  /** Joined letters such as "fi", when the font decides this rather than the PDF. */
  ligatures?: boolean;
  /** Bundled font to embed, relative to public/. */
  asset?: string;
  slot?: "Regular" | "Bold" | "Italic" | "BoldItalic";
  space: number;
  /** Letter widths in ems for fonts whose widths differ from the PDF's. */
  width?: (text: string) => number | undefined;
};

type Latin = {
  family: string;
  sizes?: number[];
  bold?: boolean;
  italic?: boolean;
};
/** Computer Modern, CM-Super and Latin Modern names, as TeX writes them. */
export function texFont(name: string): (Latin & { size: number }) | undefined {
  const n = name.replace(/^[A-Z]{6}\+/, "");
  const size = Number(n.match(/(\d{3,4})$/)?.[1] ?? 0) / 100;
  const design =
    size >= 5 ? size : Number(n.match(/(\d{1,2})(?!\d)/)?.[1] ?? 10);
  const pick = (family: string, bold = false, italic = false) => ({
    family,
    bold,
    italic,
    size: design,
  });
  let m = n.match(
    /^(?:sf|ec|tc)(rm|bx|ti|bi|sl|bl|cc|ss|sx|si|so|tt|it|st|bt)\d/i,
  );
  if (m)
    return {
      rm: pick("Roman"),
      bx: pick("Roman", true),
      ti: pick("Roman", false, true),
      bi: pick("Roman", true, true),
      sl: pick("RomanSlant"),
      bl: pick("RomanSlant", true),
      cc: pick("RomanCaps"),
      ss: pick("Sans"),
      sx: pick("Sans", true),
      si: pick("Sans", false, true),
      so: pick("Sans", true, true),
      tt: pick("Mono"),
      it: pick("Mono", false, true),
      st: pick("Mono", false, true),
      bt: pick("Mono", true),
    }[m[1].toLowerCase()];
  m = n.match(
    /^cm(bxti|bxsl|csc|tcsc|ssbx|ssdc|ssi|ssq|ss|sltt|itt|tt|mib|mi|bsy|sy|ex|bx|b|ti|sl|dunh|r|u)\d/i,
  );
  if (m)
    return {
      r: pick("Roman"),
      dunh: pick("Roman"),
      u: pick("Roman", false, true),
      bx: pick("Roman", true),
      b: pick("Roman", true),
      ti: pick("Roman", false, true),
      bxti: pick("Roman", true, true),
      sl: pick("RomanSlant"),
      bxsl: pick("RomanSlant", true),
      csc: pick("RomanCaps"),
      tcsc: pick("Mono"),
      ss: pick("Sans"),
      ssq: pick("Sans"),
      ssdc: pick("Sans", true),
      ssbx: pick("Sans", true),
      ssi: pick("Sans", false, true),
      tt: pick("Mono"),
      sltt: pick("Mono", false, true),
      itt: pick("Mono", false, true),
      mi: pick("Roman", false, true),
      mib: pick("Roman", true, true),
      sy: pick("Roman"),
      bsy: pick("Roman", true),
      ex: pick("Roman"),
    }[m[1].toLowerCase()];
  m = n.match(
    /^lm(romancaps|romanslant|romandemi|roman|sans|mono)[a-z]*?(\d+)-?(\w*)/i,
  );
  if (!m) return;
  const bold = /bold|demi/i.test(m[3]) || /demi/i.test(m[1]),
    italic = /italic|oblique/i.test(m[3]);
  const family = m[1].toLowerCase();
  return {
    ...pick(
      family === "romancaps"
        ? "RomanCaps"
        : family === "romanslant"
          ? "RomanSlant"
          : family === "sans"
            ? "Sans"
            : family === "mono"
              ? "Mono"
              : "Roman",
      bold,
      italic,
    ),
    size: Number(m[2]),
  };
}
const nearest = (n: number, list: number[]) =>
  list.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a));

const standard = new Map<FontNames, StandardFontEmbedder>();
export function standardWidth(name: FontNames) {
  if (!standard.has(name)) standard.set(name, StandardFontEmbedder.for(name));
  const font = standard.get(name)!;
  const known = new Map<string, number | undefined>();
  return (text: string) => {
    if (!known.has(text)) {
      let width: number | undefined;
      try {
        width = font.widthOfTextAtSize(text, 1);
      } catch {
        /* A character outside the Western set. */
      }
      known.set(text, width);
    }
    return known.get(text);
  };
}
type Parsed = {
  unitsPerEm: number;
  hasGlyphForCodePoint(code: number): boolean;
  glyphForCodePoint(code: number): { advanceWidth: number };
};
const parsed = new WeakMap<Uint8Array, Promise<Parsed>>();
async function assetWidth(bytes: Uint8Array) {
  if (!parsed.has(bytes))
    parsed.set(
      bytes,
      import("@pdf-lib/fontkit").then(
        (kit) => kit.default.create(bytes) as unknown as Parsed,
      ),
    );
  const font = await parsed.get(bytes)!;
  return (text: string) => {
    let width = 0;
    for (const c of text) {
      const code = c.codePointAt(0)!;
      if (!font.hasGlyphForCodePoint(code)) return undefined;
      width += font.glyphForCodePoint(code).advanceWidth / font.unitsPerEm;
    }
    return width;
  };
}

export async function chooseFont(
  facts: FontFacts,
  load: LoadAsset | undefined,
): Promise<Target> {
  const { face } = facts;
  const bold = face.weight >= 600,
    italic = face.italic;
  const slot = (b: boolean, i: boolean) =>
    b ? (i ? "BoldItalic" : "Bold") : i ? "Italic" : "Regular";
  const tex = texFont(face.name);
  if (tex && load) {
    let { family } = tex;
    const { size } = tex;
    const b = !!tex.bold,
      i = !!tex.italic;
    if (family === "Roman")
      family +=
        b && i
          ? 10
          : nearest(size, b || i ? [8, 9, 10, 12] : [8, 9, 10, 12, 17]);
    else family += 10;
    const file =
      "latin-modern/word/lm" +
      family.toLowerCase() +
      "-" +
      slot(b, i).toLowerCase() +
      ".ttf";
    const bytes = await load(file).catch(() => undefined);
    if (bytes) {
      const width = await assetWidth(bytes);
      return {
        family: "LM" + family + " TT",
        bold: b,
        italic: i,
        exact: false,
        kern: true,
        ligatures: true,
        asset: file,
        slot: slot(b, i),
        space: width(" ") ?? 0.333,
        width,
      };
    }
  }
  let key = squash(face.name);
  let family = office.get(key);
  let named = family;
  while (!family) {
    const shorter = key.replace(style, "");
    if (shorter === key || !shorter) break;
    key = shorter;
    named = family = office.get(key);
  }
  family ??= twins.find(([pattern]) => pattern.test(squash(face.name)))?.[1];
  // A complete font with an open licence travels inside the document under its own name.
  if (!family && face.file && !face.subset)
    return {
      family: face.family,
      bold,
      italic,
      exact: true,
      kern: facts.kerned,
      space: facts.space ?? 0.25,
    };
  if (family) {
    // "Segoe UI Semibold" is a family of its own. Bold on top would thicken it again.
    const own = /semibold|black|light|medium|semilight/i.test(named ?? "");
    return {
      family,
      bold: own ? /bold/i.test(face.name.replace(/semibold/i, "")) : bold,
      italic,
      exact: true,
      kern: facts.kerned,
      space: facts.space ?? spaces[family] ?? 0.25,
    };
  }
  const base = face.fallback.startsWith("Courier")
    ? "Courier"
    : face.fallback.startsWith("Times")
      ? "Times"
      : "Helvetica";
  const variant =
    (bold ? "Bold" : "") +
    (italic ? (base === "Times" ? "Italic" : "Oblique") : "");
  const width = standardWidth(
    (base +
      (variant
        ? "-" + variant
        : base === "Times"
          ? "-Roman"
          : "")) as FontNames,
  );
  return {
    family:
      base === "Courier"
        ? "Courier New"
        : base === "Times"
          ? "Times New Roman"
          : "Arial",
    bold,
    italic,
    exact: false,
    kern: false,
    space: width(" ") ?? 0.25,
    width,
  };
}
/** Width in ems that Word will give this word, before any scaling. */
export function naturalWidth(word: Word, target: Target) {
  const em = word.size * (word.stretch || 1);
  const letters = word.advances.length;
  const measured = (word.width - word.tracking * (letters - 1)) / em;
  if (target.exact || !target.width) return measured;
  let source = 0,
    result = 0;
  for (const { text, width } of word.advances) {
    source += width;
    const small = word.smallCaps && text !== text.toUpperCase();
    result +=
      (small
        ? (target.width(text.toUpperCase()) ?? width / 0.8) * 0.8
        : target.width(text)) ?? width;
  }
  // Kerning and ligatures survive in the bundled fonts, so scale the kerned width.
  return target.kern && source > 0 ? (measured * result) / source : result;
}
