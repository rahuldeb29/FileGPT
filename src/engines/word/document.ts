import { encodeXml, getXml, setXml, type Pkg } from "../ooxml";
import { mediaFingerprint, sameBytes } from "../mediaBytes";
import type { Face } from "../pdfFaces";
import { embedFaces } from "../wordObjects";
import { chooseFont, type LoadAsset, type Target } from "./fonts";
import { headings, layoutPage, parasOf, type Page } from "./layout";
import type { FontFacts, Image, PageContent, Word } from "./page";
import { findRunning } from "./running";
import { isScanFont } from "./scan";
import {
  blank,
  Numbering,
  writePage,
  writeRunning,
  type Chunk,
  type Defaults,
  type Env,
  type Margins,
} from "./write";

/** A page already written by the scan converter, with its own section settings. */
export type Written = { xml: string; section: string };
export type Media = { bytes: Uint8Array; ext: "png" | "jpg" };
export type BuildOptions = {
  flow: boolean;
  load?: LoadAsset;
  picture: (page: number, image: Image) => Promise<Media | undefined>;
  relationships: string[];
  warn: (message: string) => void;
  signal: AbortSignal;
  /** Fonts used by pages from the scan converter. */
  faces?: Face[];
};
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const W14 = "http://schemas.microsoft.com/office/word/2010/wordml";
const MC = "http://schemas.openxmlformats.org/markup-compatibility/2006";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const spaces = `xmlns:w="${W}" xmlns:r="${R}" xmlns:mc="${MC}" xmlns:w14="${W14}" mc:Ignorable="w14"`;
const tw = (points: number) => Math.round(points * 20);

function addType(pkg: Pkg, part: string, type: string) {
  const types = getXml(pkg, "[Content_Types].xml")!;
  if (types.includes(`PartName="/${part}"`)) return;
  setXml(
    pkg,
    "[Content_Types].xml",
    types.replace(
      "</Types>",
      `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml"/></Types>`,
    ),
  );
}
function sectionXml(
  c: Chunk,
  options: {
    references: string;
    extra: string;
    title: boolean;
    header: number;
    footer: number;
  },
) {
  const { margins: m } = c;
  return (
    `<w:sectPr>${options.references}${c.page ? "" : '<w:type w:val="continuous"/>'}` +
    `<w:pgSz w:w="${tw(c.width)}" w:h="${tw(c.height)}"${c.width > c.height ? ' w:orient="landscape"' : ""}/>` +
    `<w:pgMar w:top="${tw(m.top)}" w:right="${tw(m.right)}" w:bottom="${tw(m.bottom)}" w:left="${tw(m.left)}" w:header="${tw(options.header)}" w:footer="${tw(options.footer)}" w:gutter="0"/>` +
    options.extra +
    (c.columns || '<w:cols w:space="720"/>') +
    (options.title ? "<w:titlePg/>" : "") +
    "</w:sectPr>"
  );
}
/** The look shared by most of the text, so runs only state what differs. */
function commonLook(
  pages: PageContent[],
  targets: Map<string, Target>,
  joined: (w: Word) => boolean,
  plain: boolean,
): Defaults {
  const count = <T>(pick: (w: Word) => T) => {
    const totals = new Map<T, number>();
    for (const p of pages)
      for (const w of p.words) {
        const v = pick(w);
        totals.set(v, (totals.get(v) ?? 0) + w.text.length);
      }
    return [...totals].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  return {
    family: count((w) => targets.get(w.font)?.family) ?? "Times New Roman",
    size: count((w) => Math.max(1, Math.round(w.size * 2) / 2)) ?? 11,
    color: plain ? "#000000" : (count((w) => w.color) ?? "#000000"),
    kern: !plain && !!count((w) => !!targets.get(w.font)?.kern),
    ligatures: !plain && !!count(joined),
  };
}

export async function buildDocument(
  pkg: Pkg,
  parts: (PageContent | Written)[],
  options: BuildOptions,
): Promise<{ pages: Page[] }> {
  const { flow, relationships, warn, signal } = options;
  const contents = parts.filter((p): p is PageContent => "words" in p);
  const mixed = contents.length < parts.length;
  // One font can serve many pages. Join what each page shows about it.
  const facts = new Map<string, FontFacts>();
  for (const page of contents)
    for (const [id, f] of page.fonts) {
      const known = facts.get(id);
      if (!known) facts.set(id, { ...f });
      else {
        known.kerned ||= f.kerned;
        known.ligatures ||= f.ligatures;
        known.space ??= f.space;
      }
    }
  const targets = new Map<string, Target>();
  const replaced = new Map<string, string>();
  for (const [id, f] of facts) {
    const t = await chooseFont(f, options.load);
    targets.set(id, t);
    if (!t.exact && !t.asset && !isScanFont(id))
      replaced.set(f.face.family, t.family);
  }
  if (replaced.size)
    warn(
      [...replaced]
        .slice(0, 6)
        .map(
          ([from, to]) => `${from} is shown as ${to}, fitted to the same width`,
        )
        .join(". ") + ".",
    );
  const fallback: Target = {
    family: "Times New Roman",
    bold: false,
    italic: false,
    exact: true,
    kern: false,
    space: 0.25,
  };
  const targetOf = (w: Word) => targets.get(w.font) ?? fallback;
  const running = mixed ? undefined : findRunning(contents);
  let pages = contents.map((c) => layoutPage(c, targetOf, false));
  const long = pages
    .flatMap((p) => parasOf(p.nodes))
    .filter((p) => p.lines.length > 3);
  if (long.filter((p) => p.align === "both").length > long.length * 0.5)
    pages = contents.map((c) => layoutPage(c, targetOf, true));
  const joined = (w: Word) =>
    targets.get(w.font)?.ligatures ?? !!facts.get(w.font)?.ligatures;
  const defaults = commonLook(contents, targets, joined, mixed);
  headings(pages, defaults.size, (w) => targetOf(w).bold);

  const media = new Map<string, string>();
  let mediaSize = 0;
  let pictureCount = 0;
  const stored = new Map<string, { bytes: Uint8Array; rel: string }[]>();
  for (const page of pages) {
    const images = [
      ...page.images,
      ...(function* walk(nodes): Generator<Image> {
        for (const n of nodes)
          if (n.kind === "picture") yield n.image;
          else if (n.kind === "columns")
            for (const c of n.cols) yield* walk(c.nodes);
      })(page.nodes),
    ];
    for (const image of images) {
      signal.throwIfAborted();
      const data = await options
        .picture(page.index, image)
        .catch(() => undefined);
      if (!data) {
        warn(`Some graphics on page ${page.index + 1} could not be extracted.`);
        continue;
      }
      // Logos repeat on every page. Store each picture once.
      const print = mediaFingerprint(data.bytes) + data.ext;
      const candidates = stored.get(print) ?? [];
      let rel = candidates.find((c) => sameBytes(c.bytes, data.bytes))?.rel;
      if (!rel) {
        mediaSize += data.bytes.length;
        if (mediaSize > 80_000_000 || pictureCount >= 400)
          throw Error("Too many embedded images.");
        pictureCount++;
        const name = "image" + pictureCount + "." + data.ext;
        rel = "img" + pictureCount;
        pkg.set("word/media/" + name, data.bytes);
        relationships.push(
          `<Relationship Id="${rel}" Type="${R}/image" Target="media/${name}"/>`,
        );
        candidates.push({ bytes: data.bytes, rel });
        stored.set(print, candidates);
      }
      media.set(page.index + ":" + image.z, rel);
    }
  }
  let ids = 5000;
  const links = new Map<string, string>();
  const env: Env = {
    flow,
    defaults,
    targetOf,
    ligaturesOf: joined,
    link: (url) => {
      if (!links.has(url)) {
        const id = "url" + (links.size + 1);
        links.set(url, id);
        relationships.push(
          `<Relationship Id="${id}" Type="${R}/hyperlink" Target="${encodeXml(url)}" TargetMode="External"/>`,
        );
      }
      return links.get(url)!;
    },
    picture: (page, image) => media.get(page + ":" + image.z),
    numbering: new Numbering(),
    nextId: () => ++ids,
    warn,
  };

  // Header and footer parts come first, because they bound the body's margins.
  let references = "",
    header = 36,
    footer = 36,
    headerEnd = 0;
  const sizes = new Map<string, Margins>();
  const sizeKey = (p: { width: number; height: number }) =>
    Math.round(p.width) + "x" + Math.round(p.height);
  for (const p of pages) {
    const m = sizes.get(sizeKey(p)) ?? {
      left: Infinity,
      right: Infinity,
      top: Infinity,
      bottom: Infinity,
    };
    if (p.nodes.length) {
      m.left = Math.min(m.left, p.x0);
      m.right = Math.min(m.right, p.width - p.x1);
      m.top = Math.min(m.top, p.top - 3.5);
      m.bottom = Math.min(m.bottom, p.height - p.bottom);
    }
    sizes.set(sizeKey(p), m);
  }
  for (const m of sizes.values()) {
    m.left = Number.isFinite(m.left)
      ? Math.max(0, Math.floor(m.left * 20) / 20)
      : 72;
    m.right = Number.isFinite(m.right)
      ? Math.max(0, Math.floor(m.right * 20) / 20)
      : 72;
    m.top = Number.isFinite(m.top) ? Math.max(0, Math.floor(m.top)) : 72;
    // Leave spare room below the last line, so a small edit does not start a new page.
    m.bottom = Number.isFinite(m.bottom)
      ? Math.max(0, Math.min(72, Math.floor(m.bottom - 16)))
      : 72;
  }
  if (running && pages.length) {
    const m = sizes.get(sizeKey(pages[0]))!;
    for (const side of ["header", "footer"] as const) {
      const part = running[side];
      if (!part) continue;
      const source = contents.at(-1)!;
      const page = layoutPage(
        { ...source, words: part.words, paths: part.paths, images: [] },
        targetOf,
        false,
        { x0: m.left, x1: source.width - m.right },
      );
      const first = parasOf(page.nodes)[0];
      if (!first) continue;
      const top = Math.max(
        0,
        first.lines[0].y - first.lines[0].size * 1.2 * 0.8 - 0.5,
      );
      const { xml, bottom } = writeRunning(page, env, m, top);
      const tag = side === "header" ? "hdr" : "ftr";
      setXml(pkg, `word/${side}.xml`, `<w:${tag} ${spaces}>${xml}</w:${tag}>`);
      addType(pkg, `word/${side}.xml`, side);
      relationships.push(
        `<Relationship Id="${side}" Type="${R}/${side}" Target="${side}.xml"/>`,
      );
      references += `<w:${side}Reference w:type="default" r:id="${side}"/>`;
      if (side === "header") {
        header = top;
        headerEnd = bottom;
      } else footer = Math.max(0, source.height - bottom);
    }
    m.top = Math.max(m.top, Math.ceil(headerEnd));
  }

  const chunks: (Chunk | Written)[] = [];
  let next = 0;
  for (const part of parts) {
    signal.throwIfAborted();
    if (!("words" in part)) {
      chunks.push(part);
      continue;
    }
    const page = pages[next++];
    const prev = chunks.at(-1);
    const joins =
      !!prev &&
      "blocks" in prev &&
      !prev.columns &&
      sizeKey(prev) === sizeKey(page);
    chunks.push(...writePage(page, env, sizes.get(sizeKey(page))!, joins));
  }
  // Close each section where the paper, margins or columns change.
  const body: string[] = [];
  let open: Chunk | Written | undefined,
    count = 0;
  const closing = (c: Chunk | Written) =>
    "blocks" in c
      ? sectionXml(c, {
          references: count === 0 ? references : "",
          extra:
            count === 0 && running && running.start !== 1
              ? `<w:pgNumType w:start="${running.start}"/>`
              : "",
          title: count === 0 && !!running?.skipsFirst,
          header,
          footer,
        })
      : c.section;
  for (const c of chunks) {
    const merges = open && "blocks" in c && c.joins && "blocks" in open;
    if (open && !merges) {
      const section = closing(open);
      count++;
      const last = body.at(-1)!;
      if (/^<w:p>/.test(last) && !last.includes("<w:sectPr>"))
        body[body.length - 1] = last.replace(
          "</w:pPr>",
          () => section + "</w:pPr>",
        );
      else body.push(blank(1).replace("</w:pPr>", () => section + "</w:pPr>"));
    }
    if (!merges) open = c;
    if ("blocks" in c) body.push(...c.blocks.map((b) => b.xml));
    else body.push(c.xml);
  }
  // Word needs a paragraph after a closing table.
  if (!/<\/w:p>$/.test(body.at(-1) ?? "")) body.push(blank(1));
  const section = open ? closing(open) : "";
  setXml(
    pkg,
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${spaces}><w:body>${body.join("")}${section}</w:body></w:document>`,
  );

  const scanned = body.some((b) => b.includes('<w:numId w:val="1"/>'));
  const numbering = env.numbering.xml(
    scanned
      ? '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#8226;"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="360"/></w:pPr></w:lvl>'
      : "",
  );
  if (numbering) {
    setXml(pkg, "word/numbering.xml", numbering);
    addType(pkg, "word/numbering.xml", "numbering");
    relationships.push(
      `<Relationship Id="lists" Type="${R}/numbering" Target="numbering.xml"/>`,
    );
  }
  setXml(pkg, "word/styles.xml", stylesXml(defaults, contents.length > 0));
  addType(pkg, "word/styles.xml", "styles");
  relationships.push(
    `<Relationship Id="styles" Type="${R}/styles" Target="styles.xml"/>`,
  );
  const faces: (Face & { alt?: string })[] = [];
  for (const [id, t] of targets) {
    const face = facts.get(id)!.face;
    if (t.asset && options.load) {
      if (
        faces.some(
          (f) =>
            f.family === t.family &&
            f.weight >= 600 === t.bold &&
            f.italic === t.italic,
        )
      )
        continue;
      const file = await options.load(t.asset).catch(() => undefined);
      if (file)
        faces.push({
          ...face,
          name: t.family,
          family: t.family,
          weight: t.bold ? 700 : 400,
          italic: t.italic,
          subset: false,
          embedded: true,
          file,
          alt: t.family.replace(/^LM([A-Za-z]+)(\d+) TT$/, "LM $1 $2"),
        });
    } else if (face.file && !face.subset && t.family === face.family)
      faces.push(face);
  }
  const others = options.faces ?? [];
  embedFaces(
    pkg,
    [...faces, ...others],
    relationships,
    others.length ? warn : () => {},
  );
  if (contents.length) {
    setXml(
      pkg,
      "word/settings.xml",
      `<w:settings xmlns:w="${W}">${faces.length ? "<w:embedTrueTypeFonts/>" : ""}<w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:noColumnBalance/><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/><w:compatSetting w:name="enableOpenTypeFeatures" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/></w:compat></w:settings>`,
    );
    addType(pkg, "word/settings.xml", "settings");
    relationships.push(
      `<Relationship Id="settings" Type="${R}/settings" Target="settings.xml"/>`,
    );
  }
  return { pages };
}
function stylesXml(d: Defaults, native: boolean) {
  const family = encodeXml(d.family);
  const heading = (n: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/>${native ? '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>' : ""}<w:uiPriority w:val="9"/><w:qFormat/><w:pPr>${native ? "" : "<w:keepNext/>"}<w:outlineLvl w:val="${n - 1}"/></w:pPr></w:style>`;
  return (
    `<w:styles ${spaces}>` +
    (native
      ? `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${family}" w:hAnsi="${family}" w:eastAsia="${family}" w:cs="${family}"/>${d.color === "#000000" ? "" : `<w:color w:val="${d.color.slice(1)}"/>`}${d.kern ? '<w:kern w:val="2"/>' : ""}<w:sz w:val="${d.size * 2}"/><w:szCs w:val="${d.size * 2}"/>${d.ligatures ? '<w14:ligatures w14:val="standard"/>' : ""}</w:rPr></w:rPrDefault>` +
        '<w:pPrDefault><w:pPr><w:widowControl w:val="0"/><w:suppressAutoHyphens/><w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
      : "") +
    [1, 2, 3].map(heading).join("") +
    "</w:styles>"
  );
}
