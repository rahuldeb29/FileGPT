import { encodeXml } from "../ooxml";
import { naturalWidth, type Target } from "./fonts";
import {
  type ColumnsNode,
  type Line,
  type Node,
  type Page,
  type Para,
  type TableNode,
} from "./layout";
import { endOf, fragments } from "./lines";
import type { Image, Word } from "./page";
import {
  anchored,
  inlinePicture,
  pictureGraphic,
  shape,
  tidy,
  turnedText,
} from "./shapes";
import type { Edge } from "./tables";

/**
 * Writes the reconstructed structure as Word markup.
 *
 * Word places a line of exact height with its baseline four fifths of the way down, whatever
 * the font. Every vertical position here follows from that, in twentieths of a point.
 */
const RISE = 0.8;
const tw = (points: number) => Math.round(points * 20);
const clean = (s: string) =>
  encodeXml(s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""));

export type Defaults = {
  family: string;
  size: number;
  color: string;
  kern: boolean;
  ligatures: boolean;
};
export type Env = {
  flow: boolean;
  defaults: Defaults;
  targetOf: (w: Word) => Target;
  ligaturesOf: (w: Word) => boolean;
  /** Registers a relationship and returns its id. */
  link: (url: string) => string;
  picture: (page: number, image: Image) => string | undefined;
  numbering: Numbering;
  nextId: () => number;
  warn: (message: string) => void;
};

/** List formats, shared by every list that looks the same. */
export class Numbering {
  private formats: string[] = [];
  private lists: { format: number; start?: number }[] = [];
  private keys = new Map<string, number>();
  private running?: { key: string; value: number; id: number };
  constructor(private offset = 1) {}
  private format(key: string, level: string) {
    if (!this.keys.has(key)) {
      this.keys.set(key, this.formats.length);
      this.formats.push(level);
    }
    return this.keys.get(key)!;
  }
  bullet(text: string, properties: string) {
    const key = text + properties;
    const known = this.keys.has(key);
    const format = this.format(
      key,
      `<w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${clean(text)}"/><w:lvlJc w:val="left"/><w:pPr/>${properties}`,
    );
    if (!known) this.lists.push({ format });
    return this.lists.findIndex((l) => l.format === format) + 1 + this.offset;
  }
  ordered(
    value: number,
    format: string,
    pattern: string,
    properties: string,
    at: number,
  ) {
    const key = format + pattern + properties + Math.round(at);
    if (this.running?.key === key && this.running.value + 1 === value) {
      this.running.value = value;
      return this.running.id;
    }
    const index = this.format(
      key,
      `<w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${clean(pattern)}"/><w:lvlJc w:val="left"/><w:pPr/>${properties}`,
    );
    this.lists.push({ format: index, start: value });
    const id = this.lists.length + this.offset;
    this.running = { key, value, id };
    return id;
  }
  /** `first` holds markup for the list the scan converter uses, when it is needed. */
  xml(first: string) {
    if (!this.lists.length && !first) return "";
    return (
      '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      (first
        ? `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${first}</w:abstractNum>`
        : "") +
      this.formats
        .map(
          (f, i) =>
            `<w:abstractNum w:abstractNumId="${i + 10}"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0">${f}</w:lvl></w:abstractNum>`,
        )
        .join("") +
      (first ? '<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>' : "") +
      this.lists
        .map(
          (l, i) =>
            `<w:num w:numId="${i + 1 + this.offset}"><w:abstractNumId w:val="${l.format + 10}"/>${
              l.start === undefined
                ? ""
                : `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${l.start}"/></w:lvlOverride>`
            }</w:num>`,
        )
        .join("") +
      "</w:numbering>"
    );
  }
}

/** Half-point size Word can store. */
const stored = (size: number) => Math.max(1, Math.round(size * 2) / 2);
type Fit = { scale: number; spacing: number };
type Run = { props: string; url?: string; content: string; plain: boolean };
/** Paragraph markup kept open, so spacing, page and section breaks can still be added. */
export type Block = { xml: string; para: boolean };

function runProps(
  w: Word,
  env: Env,
  fit: Fit,
  options: { plain?: boolean; lower?: number } = {},
) {
  const t = env.targetOf(w);
  const d = env.defaults;
  const size = stored(w.size);
  const name = clean(t.family);
  const spacing = tw(w.tracking) + fit.spacing;
  const shift = Math.round(((w.shift ?? 0) - (options.lower ?? 0)) * 2);
  const ligatures = env.ligaturesOf(w);
  const parts =
    (t.family !== d.family
      ? `<w:rFonts w:ascii="${name}" w:hAnsi="${name}" w:eastAsia="${name}" w:cs="${name}"/>`
      : "") +
    (t.bold ? "<w:b/><w:bCs/>" : "") +
    (t.italic ? "<w:i/><w:iCs/>" : "") +
    (t.smallCaps || w.smallCaps ? "<w:smallCaps/>" : "") +
    (w.strike && !options.plain ? "<w:strike/>" : "") +
    (w.color !== d.color ? `<w:color w:val="${w.color.slice(1)}"/>` : "") +
    (spacing ? `<w:spacing w:val="${spacing}"/>` : "") +
    (fit.scale !== 100 ? `<w:w w:val="${fit.scale}"/>` : "") +
    (t.kern !== d.kern ? `<w:kern w:val="${t.kern ? 2 : 0}"/>` : "") +
    (shift ? `<w:position w:val="${shift}"/>` : "") +
    (size !== d.size
      ? `<w:sz w:val="${size * 2}"/><w:szCs w:val="${size * 2}"/>`
      : "") +
    (w.underline && !options.plain ? '<w:u w:val="single"/>' : "") +
    (ligatures !== d.ligatures
      ? `<w14:ligatures w14:val="${ligatures ? "standard" : "none"}"/>`
      : "");
  return parts ? "<w:rPr>" + parts + "</w:rPr>" : "";
}
const styleKey = (w: Word) =>
  w.font + "|" + w.size.toFixed(2) + "|" + (w.stretch || 1).toFixed(3);
/** Words set by separate commands can still touch, such as a bold term and its colon. */
const touching = (a: Word, b: Word) =>
  b.x - endOf(a) - Math.max(a.tracking, b.tracking) <
  Math.min(a.size, b.size) * 0.13;

/**
 * Compares the width Word will give the text with the width it has in the PDF, and closes the
 * difference with letter spacing or horizontal scaling. One value per style keeps runs whole.
 */
function fits(lines: Line[], env: Env, spaced: boolean): Map<string, Fit> {
  const sums = new Map<
    string,
    { source: number; result: number; letters: number }
  >();
  for (const line of lines)
    for (const frag of line.frags)
      frag.words.forEach((w, i) => {
        const s = sums.get(styleKey(w)) ?? { source: 0, result: 0, letters: 0 };
        const t = env.targetOf(w);
        const size = stored(w.size);
        s.source += w.width - w.tracking * (w.advances.length - 1);
        s.result += naturalWidth(w, t) * size;
        s.letters += w.advances.length;
        const next = frag.words[i + 1];
        if (spaced && next && next.font === w.font && !touching(w, next)) {
          s.source += next.x - endOf(w) - w.tracking * 2;
          s.result += t.space * size;
          s.letters++;
        }
        sums.set(styleKey(w), s);
      });
  const out = new Map<string, Fit>();
  for (const [key, { source, result, letters }] of sums) {
    const ratio = result > 0 ? source / result : 1;
    let fit: Fit = { scale: 100, spacing: 0 };
    if (Math.abs(ratio - 1) > 0.0045 && letters) {
      const letter = result / letters;
      const twips = Math.round((ratio - 1) * letter * 20);
      const percent = Math.max(50, Math.min(200, Math.round(ratio * 100)));
      const bySpacing = Math.abs(twips / 20 / letter - (ratio - 1)),
        byScale = Math.abs(percent / 100 - ratio);
      fit =
        Math.abs(ratio - 1) < 0.045 && bySpacing <= byScale + 0.002
          ? { scale: 100, spacing: twips }
          : { scale: percent, spacing: 0 };
    }
    out.set(key, fit);
  }
  return out;
}

function addText(runs: Run[], props: string, text: string, url?: string) {
  const last = runs.at(-1);
  if (last && last.props === props && last.url === url && last.plain)
    last.content += text;
  else runs.push({ props, url, content: text, plain: true });
}
/** A word divided or joined over a line end carries on without a space. */
const unspaced = (last: Word, first: Word) =>
  /[\u2010\u2013\u2014/]$/.test(last.text) ||
  (/\p{L}-$/u.test(last.text) && /^\p{Ll}/u.test(first.text));

type Area = { from: number; width: number };
type State = { cursor: number };

class Writer {
  blocks: Block[] = [];
  constructor(
    private env: Env,
    private area: Area,
    private state: State,
    private cell = false,
  ) {}

  private natural(words: Word[], fit: Map<string, Fit>) {
    let width = 0;
    words.forEach((w, i) => {
      const t = this.env.targetOf(w),
        size = stored(w.size),
        f = fit.get(styleKey(w))!;
      const letters = w.advances.length;
      width +=
        (naturalWidth(w, t) * size * f.scale) / 100 +
        letters * (f.spacing / 20 + w.tracking);
      const next = words[i + 1];
      if (next && !touching(w, next))
        width += this.space(this.spacer(w, next, fit), fit);
    });
    return width;
  }
  private space(w: Word, fit: Map<string, Fit>) {
    const f = fit.get(styleKey(w))!;
    return (
      (this.env.targetOf(w).space * stored(w.size) * f.scale) / 100 +
      f.spacing / 20 +
      w.tracking
    );
  }
  /**
   * The space between two words takes the look of the side that draws no line through it, or
   * whose own space is closer to the gap in the PDF.
   */
  private spacer(a: Word, b: Word, fit: Map<string, Fit>) {
    const lined = (w: Word) => !!(w.underline || w.strike);
    if (lined(a) !== lined(b)) return lined(a) ? b : a;
    if (a.font === b.font && a.size === b.size) return a;
    const gap = b.x - endOf(a);
    return Math.abs(this.space(b, fit) - gap) + 0.05 <
      Math.abs(this.space(a, fit) - gap)
      ? b
      : a;
  }
  private addRuns(
    runs: Run[],
    words: Word[],
    fit: Map<string, Fit>,
    tighten = 0,
    lower = 0,
  ) {
    const fitOf = (w: Word) => {
      const f = fit.get(styleKey(w))!;
      return tighten ? { ...f, spacing: f.spacing - tighten } : f;
    };
    const push = (props: string, text: string, url?: string) =>
      addText(runs, props, text, url);
    words.forEach((w, i) => {
      const prev = words[i - 1];
      if (prev && !touching(prev, w)) {
        const side = this.spacer(prev, w, fit);
        const both = prev.url === w.url ? w.url : undefined;
        push(
          runProps(side, this.env, fitOf(side), {
            plain: !(
              (prev.underline || prev.strike) &&
              (w.underline || w.strike)
            ),
            lower,
          }),
          " ",
          both,
        );
      }
      const props = runProps(w, this.env, fitOf(w), { lower });
      if (!w.fields) return push(props, w.text, w.url);
      for (const { text, field } of w.fields)
        if (!field) push(props, text);
        else
          for (const content of [
            '<w:fldChar w:fldCharType="begin"/>',
            `<w:instrText xml:space="preserve"> ${field} </w:instrText>`,
            '<w:fldChar w:fldCharType="separate"/>',
            `<w:t>${clean(text)}</w:t>`,
            '<w:fldChar w:fldCharType="end"/>',
          ])
            runs.push({ props, content, plain: false });
    });
  }
  private write(runs: Run[]) {
    let xml = "";
    for (let i = 0; i < runs.length;) {
      const { url } = runs[i];
      let part = "";
      do {
        const r = runs[i++];
        part += `<w:r>${r.props}${r.plain ? `<w:t xml:space="preserve">${clean(r.content)}</w:t>` : r.content}</w:r>`;
      } while (i < runs.length && runs[i].url === url);
      xml += url
        ? `<w:hyperlink r:id="${this.env.link(url)}" w:history="1">${part}</w:hyperlink>`
        : part;
    }
    return xml;
  }

  gap(points: number) {
    const height = Math.max(1, tw(points));
    this.blocks.push({ xml: blank(height), para: true });
    this.state.cursor += height;
  }
  /** Moves down to a position before something that cannot carry its own spacing. */
  private advance(to: number) {
    const gap = tw(to) - this.state.cursor;
    const last = this.blocks.at(-1);
    if (last?.para) {
      if (gap > 0) {
        last.xml = last.xml.replace('w:after="0"', `w:after="${gap}"`);
        this.state.cursor += gap;
      }
    } else this.gap(Math.max(0.05, gap / 20));
  }

  para(p: Para, next: Node | undefined, pageBreak = false) {
    const { env, area, state } = this;
    const { flow } = env;
    const { lines } = p;
    const head = lines[0];
    const spaced = p.align !== "both";
    const fit = fits(lines, env, spaced);
    if (flow)
      for (const key of fit.keys()) fit.set(key, { scale: 100, spacing: 0 });
    const tallest = Math.max(
      ...lines.flatMap((l) =>
        l.frags.flatMap((f) => f.words.map((w) => (w.shift ? 0 : w.size))),
      ),
    );
    // Height of a line, and where the first one starts.
    let height = tw(p.pitch),
      lower = 0;
    if (lines.length === 1) {
      height = tw(tallest * 1.2);
      const roomAbove = (tw(head.y) - state.cursor) / RISE;
      if (height > roomAbove)
        height = Math.max(tw(tallest), Math.floor(roomAbove));
      const below = next && this.startOf(next);
      if (below !== undefined && !p.rule) {
        const gap = tw(below) - tw(head.y),
          room = gap / (1 - RISE);
        if (height > room) {
          height = Math.max(tw(tallest * 0.98), Math.floor(room));
          // A large title can sit closer to the text below than its own line allows.
          if (height > room && !flow)
            lower =
              Math.round(
                (Math.min(height * (1 - RISE) - gap, height * 0.25) / 20) * 2,
              ) / 2;
        }
      }
    }
    let border = "",
      extra = 0;
    if (p.rule) {
      const drop = p.rule.y - p.rule.weight / 2 - head.y;
      const space = Math.max(
        0,
        Math.min(31, Math.round(drop - 0.24 * tallest)),
      );
      const exact = tw((drop - space) / (1 - RISE));
      if (!flow && exact >= tw(tallest * 0.95) && exact <= tw(tallest * 1.8))
        height = exact;
      const eighths = Math.max(2, Math.min(96, Math.round(p.rule.weight * 8)));
      border = `<w:pBdr><w:bottom w:val="single" w:sz="${eighths}" w:space="${space}" w:color="${p.rule.color.slice(1)}"/></w:pBdr>`;
      extra = space * 20 + Math.round((eighths * 20) / 8);
    }
    const target = tw(head.y - lower) - Math.round(height * RISE);
    let before = target - state.cursor;
    const lost = before < 0 ? -before : 0;
    before = Math.max(0, before);
    if (flow) before = Math.min(before, 480);

    // Where the text may run, and where Word would break it on its own.
    const origin = area.from;
    let left = p.left,
      right = p.right;
    const single = lines.length === 1;
    const words = lines.map((l) => l.frags.flatMap((f) => f.words));
    const widths = lines.map((l) =>
      l.frags.length > 1
        ? l.frags.at(-1)!.x0 - l.x0 + this.natural(l.frags.at(-1)!.words, fit)
        : this.natural(words[lines.indexOf(l)], fit),
    );
    if (p.align === "center") {
      const mid = (head.x0 + head.x1) / 2;
      left = p.from;
      right = 2 * mid - left;
      if (right > p.to + 0.5) {
        right = p.to;
        left = 2 * mid - right;
      }
      const need = Math.max(...widths) * 1.01 + 1;
      if (right - left < need) {
        left = mid - need / 2;
        right = mid + need / 2;
      }
    }
    if (p.align === "right") {
      right = head.x1;
      left = Math.min(p.from, right - Math.max(...widths) * 1.01 - 1);
    }
    const inset = (i: number) => (i === 0 ? p.first : 0);
    const breaks = lines.map(() => false);
    const squeeze = lines.map(() => 0);
    if (p.align === "left" || p.align === "both") {
      const following = (i: number) => {
        const last = words[i].at(-1)!,
          w = words[i + 1][0];
        const glued = unspaced(last, w) || /-$/.test(last.text);
        return (glued ? 0 : this.space(last, fit)) + this.natural([w], fit);
      };
      if (p.align === "left") {
        const low = Math.max(...widths.map((w, i) => w + inset(i)));
        const high = Math.min(
          ...widths.slice(0, -1).map((w, i) => w + inset(i) + following(i)),
        );
        const wanted = right - left;
        const slack = p.size * 0.12;
        let room = Math.max(wanted, low + slack);
        if (!single && low + slack * 2 < high)
          room = Math.min(Math.max(wanted, low + slack), high - slack);
        else if (!single)
          room = Math.max(low + slack, Math.min(wanted, low * 1.02));
        right = left + room;
        if (this.cell && right > p.to) right = Math.max(p.to, left + low + 0.3);
      }
      const room = right - left;
      lines.forEach((_, i) => {
        const has = room - inset(i);
        const letters = words[i].reduce((n, w) => n + w.advances.length + 1, 0);
        // Word shrinks the spaces of a justified line by about a fifth to fit one more word.
        const give =
          p.align === "both"
            ? (words[i].length - 1) * this.space(words[i][0], fit)
            : 0;
        if (widths[i] - give * 0.14 > has - 0.15 && letters && !flow)
          squeeze[i] = Math.ceil(
            ((widths[i] - give * 0.1 - has + 0.3) * 20) / letters,
          );
        if (i === lines.length - 1) return;
        // Break by hand only where Word, left alone, would break elsewhere.
        breaks[i] =
          widths[i] + following(i) - give * 0.28 < has + p.size * 0.06;
      });
    }
    if (flow) breaks.fill(false);
    // Chinese, Japanese and Thai break between any letters, so keep the printed lines.
    else if (
      words.some((l) =>
        l.some((w) =>
          /[\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(w.text),
        ),
      )
    )
      breaks.fill(true, 0, lines.length - 1);

    const marker = p.marker;
    let list = "",
      hanging = 0,
      stops = p.stops;
    if (marker) {
      const look = marker.word;
      const t = look && env.targetOf(look);
      const name = clean(t?.family ?? env.defaults.family);
      // TeX's symbol bullet is larger than the one in its text fonts.
      const symbol =
        !!t?.asset &&
        !!look &&
        look.advances[0].width < 0.6 &&
        /[•◦]/.test(look.text);
      const em = look?.size ?? p.size;
      const size = stored(em * (symbol ? 1.35 : 1)) * 2;
      hanging = left - marker.x + (symbol ? em * 0.276 : 0);
      // A marker wider than its indent would push the text to the next tab stop.
      const wide = symbol
        ? em * 1.06
        : look && t
          ? naturalWidth(look, t) * em
          : 0;
      const letters = [...marker.text].length;
      const tight =
        wide > hanging - 0.4
          ? `<w:spacing w:val="${-Math.ceil(((wide - hanging + 0.6) * 20) / letters)}"/>`
          : "";
      const full =
        `<w:rPr><w:rFonts w:ascii="${name}" w:hAnsi="${name}" w:hint="default"/>` +
        (t?.bold ? "<w:b/>" : '<w:b w:val="0"/>') +
        (t?.italic ? "<w:i/>" : '<w:i w:val="0"/>') +
        `<w:color w:val="${marker.color.slice(1)}"/>${tight}${symbol ? '<w:position w:val="-1"/>' : ""}<w:sz w:val="${size}"/><w:u w:val="none"/></w:rPr>`;
      const id = marker.ordered
        ? env.numbering.ordered(
            marker.ordered.value,
            marker.ordered.format,
            marker.ordered.pattern,
            full,
            marker.x,
          )
        : env.numbering.bullet(marker.text, full);
      list = `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr>`;
      if (Math.abs(p.first) > 1)
        stops = [{ at: left + p.first, align: "left" }, ...stops];
    }
    const tabs = stops
      .map((s) => ({ ...s, pos: tw(s.at - origin) }))
      .filter(
        (s, i, a) => s.pos > 0 && a.findIndex((o) => o.pos === s.pos) === i,
      )
      .sort((a, b) => a.pos - b.pos)
      .map(
        (s) =>
          `<w:tab w:val="${s.align}"${s.dots ? ' w:leader="dot"' : ""} w:pos="${s.pos}"/>`,
      )
      .join("");
    const first = marker
      ? -hanging
      : p.align === "left" || p.align === "both"
        ? p.first
        : 0;
    const indentLeft = tw(left - origin),
      indentRight = tw(origin + area.width - right),
      indentFirst = tw(first);
    const indent =
      indentLeft || indentRight || indentFirst
        ? `<w:ind${indentLeft ? ` w:left="${indentLeft}"` : ""}${indentRight ? ` w:right="${indentRight}"` : ""}${
            indentFirst > 0
              ? ` w:firstLine="${indentFirst}"`
              : indentFirst < 0
                ? ` w:hanging="${-indentFirst}"`
                : ""
          }/>`
        : "";
    const drifting = lost > 60 && !flow && !this.cell && !marker;
    const frame = drifting
      ? `<w:framePr w:w="${tw(right - left)}" w:wrap="none" w:vAnchor="page" w:hAnchor="page" w:x="${tw(left)}" w:y="${tw(head.y) - Math.round(height * RISE)}"/>`
      : "";
    const natural = flow ? Math.max(height, tw(tallest * 1.15)) : height;
    const props =
      (p.heading ? `<w:pStyle w:val="Heading${p.heading}"/>` : "") +
      (pageBreak ? "<w:pageBreakBefore/>" : "") +
      frame +
      list +
      border +
      (tabs ? `<w:tabs>${tabs}</w:tabs>` : "") +
      `<w:spacing w:before="${drifting ? 0 : before}" w:after="0" w:line="${natural}" w:lineRule="${flow ? "atLeast" : "exact"}"/>` +
      (drifting ? "" : indent) +
      (p.align === "left" || drifting ? "" : `<w:jc w:val="${p.align}"/>`);
    const runs: Run[] = [];
    lines.forEach((line, i) => {
      line.frags.forEach((frag, k) => {
        if (k)
          runs.push({
            props: runProps(
              frag.words[0],
              env,
              { scale: 100, spacing: 0 },
              { plain: true },
            ),
            content: "<w:tab/>",
            plain: false,
          });
        this.addRuns(runs, frag.words, fit, squeeze[i], lower);
      });
      if (i === lines.length - 1) return;
      const last = words[i].at(-1)!;
      if (breaks[i]) runs.push({ props: "", content: "<w:br/>", plain: false });
      else if (!unspaced(last, words[i + 1][0]))
        addText(
          runs,
          runProps(last, env, fit.get(styleKey(last))!, { plain: true }),
          " ",
          last.url === words[i + 1][0].url ? last.url : undefined,
        );
    });
    this.blocks.push({
      xml: `<w:p><w:pPr>${props}</w:pPr>${this.write(runs)}</w:p>`,
      para: true,
    });
    if (!drifting) state.cursor += before + natural * lines.length + extra;
  }
  /** Highest point the next element needs, so the current line leaves room for it. */
  private startOf(n: Node): number {
    if (n.kind !== "para") return n.top;
    return (
      n.lines[0].y - RISE * (n.lines.length > 1 ? n.pitch : n.lines[0].size)
    );
  }

  table(t: TableNode) {
    const { env, area, state } = this;
    const { xs, ys } = t.grid;
    // Word adds the top border to the height of the first row.
    const thick = (e?: Edge) => (e ? Math.max(0.25, e.weight) : 0);
    this.advance(
      ys[0] -
        Math.max(
          0,
          ...t.cells.map(({ cell }) => (cell.row ? 0 : thick(cell.top))),
        ),
    );
    const border = (name: string, e?: Edge) =>
      e
        ? `<w:${name} w:val="single" w:sz="${Math.max(2, Math.min(96, Math.round(e.weight * 8)))}" w:space="0" w:color="${e.color.slice(1)}"/>`
        : "";
    let xml =
      `<w:tbl><w:tblPr><w:tblW w:w="${tw(xs.at(-1)! - xs[0])}" w:type="dxa"/><w:tblInd w:w="${tw(xs[0] - area.from)}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>` +
      xs
        .slice(1)
        .map((x, i) => `<w:gridCol w:w="${tw(x) - tw(xs[i])}"/>`)
        .join("") +
      "</w:tblGrid>";
    for (let r = 0; r + 1 < ys.length; r++) {
      const height = tw(ys[r + 1]) - tw(ys[r]);
      xml += `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${height}" w:hRule="${env.flow ? "atLeast" : "exact"}"/>${r === 0 && ys.length > 3 ? "<w:tblHeader/>" : ""}</w:trPr>`;
      const row = t.cells
        .filter(({ cell }) => cell.row <= r && cell.row + cell.rows > r)
        .sort((a, b) => a.cell.col - b.cell.col);
      for (const { cell, nodes } of row) {
        const from = xs[cell.col],
          to = xs[cell.col + cell.cols];
        const inner = new Writer(
          env,
          {
            from: from + thick(cell.left),
            width: to - from - thick(cell.left),
          },
          { cursor: tw(ys[cell.row]) },
          true,
        );
        const start = cell.row === r;
        if (start) inner.nodes(nodes);
        if (!inner.blocks.at(-1)?.para)
          inner.blocks.push({ xml: blank(20), para: true });
        const sides =
          border("top", cell.top) +
          border("left", cell.left) +
          border("bottom", cell.bottom) +
          border("right", cell.right);
        xml +=
          `<w:tc><w:tcPr><w:tcW w:w="${tw(to) - tw(from)}" w:type="dxa"/>` +
          (cell.cols > 1 ? `<w:gridSpan w:val="${cell.cols}"/>` : "") +
          (cell.rows > 1
            ? `<w:vMerge w:val="${start ? "restart" : "continue"}"/>`
            : "") +
          (sides ? `<w:tcBorders>${sides}</w:tcBorders>` : "") +
          (cell.fill
            ? `<w:shd w:val="clear" w:color="auto" w:fill="${cell.fill.slice(1)}"/>`
            : "") +
          `</w:tcPr>${inner.blocks.map((b) => b.xml).join("")}</w:tc>`;
      }
      xml += "</w:tr>";
    }
    this.blocks.push({ xml: xml + "</w:tbl>", para: false });
    state.cursor = tw(ys.at(-1)!);
  }
  /** Columns inside a column or cell. Sections cannot nest, so a plain table holds them. */
  columnsTable(n: ColumnsNode) {
    const { env, area, state } = this;
    this.advance(n.top - 1);
    const start = state.cursor;
    const xs = n.cols.map((c) => c.x0).concat(n.x1);
    let bottom = start;
    const cells = n.cols.map((c, i) => {
      const inner = new Writer(
        env,
        { from: xs[i], width: xs[i + 1] - xs[i] },
        { cursor: start },
        true,
      );
      inner.nodes(c.nodes);
      if (!inner.blocks.at(-1)?.para)
        inner.blocks.push({ xml: blank(20), para: true });
      bottom = Math.max(bottom, inner.state.cursor);
      return `<w:tc><w:tcPr><w:tcW w:w="${tw(xs[i + 1]) - tw(xs[i])}" w:type="dxa"/></w:tcPr>${inner.blocks.map((b) => b.xml).join("")}</w:tc>`;
    });
    this.blocks.push({
      xml:
        `<w:tbl><w:tblPr><w:tblW w:w="${tw(xs.at(-1)! - xs[0])}" w:type="dxa"/><w:tblInd w:w="${tw(xs[0] - area.from)}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>` +
        xs
          .slice(1)
          .map((x, i) => `<w:gridCol w:w="${tw(x) - tw(xs[i])}"/>`)
          .join("") +
        `</w:tblGrid><w:tr>${cells.join("")}</w:tr></w:tbl>`,
      para: false,
    });
    state.cursor = bottom;
  }
  inline(image: Image, page: number, pageBreak = false) {
    const { env, area, state } = this;
    const rel = env.picture(page, image);
    if (!rel) return;
    const before = env.flow ? 120 : Math.max(0, tw(image.y) - state.cursor);
    const wide = Math.min(1, env.flow ? area.width / image.width : 1);
    const box = {
      ...image,
      width: image.width * wide,
      height: image.height * wide,
    };
    this.blocks.push({
      xml:
        `<w:p><w:pPr>${pageBreak ? "<w:pageBreakBefore/>" : ""}<w:spacing w:before="${before}" w:after="0" w:line="240" w:lineRule="auto"/>` +
        `<w:ind w:left="${Math.max(0, tw(image.x - area.from))}"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr><w:r><w:rPr><w:noProof/><w:sz w:val="2"/></w:rPr>${inlinePicture(box, env.nextId(), rel)}</w:r></w:p>`,
      para: true,
    });
    state.cursor += before + tw(box.height) + 4;
  }
  nodes(list: Node[], page = 0, pageBreak = false) {
    list.forEach((n, i) => {
      const fresh = pageBreak && i === 0;
      if (n.kind === "para") this.para(n, list[i + 1], fresh);
      else {
        if (fresh && n.kind !== "picture") {
          this.blocks.push({
            xml: blank(1).replace("<w:pPr>", "<w:pPr><w:pageBreakBefore/>"),
            para: true,
          });
          this.state.cursor += 1;
        }
        if (n.kind === "table") this.table(n);
        else if (n.kind === "picture") this.inline(n.image, page, fresh);
        else if (this.env.flow)
          n.cols.forEach((c) => this.nodes(c.nodes, page));
        else this.columnsTable(n);
      }
    });
  }
}
/** An empty line of a given height, in twentieths of a point. */
export const blank = (height: number, inside = "") =>
  `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.max(1, height)}" w:lineRule="exact"/></w:pPr>${inside}</w:p>`;

export type Margins = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};
export type Chunk = {
  blocks: Block[];
  width: number;
  height: number;
  margins: Margins;
  columns: string;
  /** Starts a new page, or carries on below the previous part. */
  page: boolean;
  /** A page can join the section before it when nothing about the paper changes. */
  joins: boolean;
};
/** Writes one page as one or more parts, split where the number of columns changes. */
export function writePage(
  page: Page,
  env: Env,
  margins: Margins,
  joins: boolean,
): Chunk[] {
  const area = {
    from: margins.left,
    width: page.width - margins.left - margins.right,
  };
  const state = { cursor: tw(margins.top) };
  const chunks: Chunk[] = [];
  const chunk = (blocks: Block[], columns = ""): Chunk => ({
    blocks,
    width: page.width,
    height: page.height,
    margins,
    columns,
    page: !chunks.length,
    joins: joins && !chunks.length && !columns,
  });
  const plain = (nodes: Node[]) => {
    if (!nodes.length) return;
    const w = new Writer(env, area, state);
    const breaks = joins && !chunks.length;
    w.nodes(nodes, page.index, breaks);
    if (w.blocks.length) chunks.push(chunk(w.blocks));
  };
  let run: Node[] = [];
  for (const n of page.nodes) {
    if (n.kind !== "columns" || env.flow) {
      run.push(n);
      continue;
    }
    // A section starts right below the last line, so leave the rest of the gap to the columns.
    plain(run);
    run = [];
    const top = state.cursor;
    let bottom = top;
    const blocks: Block[] = [];
    const cols = n.cols.map((c, i) => {
      const next = n.cols[i + 1];
      const gutter = next ? next.x0 - c.x1 : 0;
      const from = i ? c.x0 : area.from;
      return { from, to: next ? c.x1 + gutter * 0.45 : area.from + area.width };
    });
    n.cols.forEach((c, i) => {
      const inner = { cursor: top + (i ? 1 : 0) };
      const w = new Writer(
        env,
        { from: cols[i].from, width: cols[i].to - cols[i].from },
        inner,
      );
      w.nodes(c.nodes, page.index);
      if (i)
        blocks.push({
          xml: blank(1, '<w:r><w:br w:type="column"/></w:r>'),
          para: true,
        });
      blocks.push(...w.blocks);
      bottom = Math.max(bottom, inner.cursor);
    });
    state.cursor = bottom;
    chunks.push(
      chunk(
        blocks,
        `<w:cols w:num="${cols.length}" w:equalWidth="0">` +
          cols
            .map(
              (c, i) =>
                `<w:col w:w="${tw(c.to - c.from)}"${cols[i + 1] ? ` w:space="${tw(cols[i + 1].from - c.to)}"` : ""}/>`,
            )
            .join("") +
          "</w:cols>",
      ),
    );
  }
  plain(run);
  if (!chunks.length)
    chunks.push(
      chunk([
        {
          xml: joins
            ? blank(20).replace("<w:pPr>", "<w:pPr><w:pageBreakBefore/>")
            : blank(20),
          para: true,
        },
      ]),
    );
  const drawings = drawingsOf(page, env, area);
  if (drawings) {
    const first = chunks[0].blocks[0];
    if (first.para)
      first.xml = first.xml.replace("</w:pPr>", () => "</w:pPr>" + drawings);
    else chunks[0].blocks.unshift({ xml: blank(1, drawings), para: true });
  }
  if (state.cursor > tw(page.height - margins.bottom) && !env.flow)
    env.warn(
      `Content may extend past page ${page.index + 1}. Check pagination in Word.`,
    );
  return chunks;
}
/** Everything placed by position: shapes behind the text, pictures and turned text. */
function drawingsOf(page: Page, env: Env, area: Area) {
  let xml = "";
  let order = 1;
  if (env.flow) {
    for (const image of page.images) {
      const w = new Writer(env, area, { cursor: 0 });
      w.inline(image, page.index);
      xml += w.blocks[0]?.xml.match(/<w:r>.*<\/w:r>/)?.[0] ?? "";
    }
    return xml;
  }
  const { shapes, dropped } = tidy(page.shapes, page.images);
  if (dropped)
    env.warn(
      `Page ${page.index + 1} has a very detailed drawing. ${dropped} of its shapes were left out.`,
    );
  const items = [
    ...shapes.map((s) => ({
      z: s.z,
      write: (n: number) => shape(s, env.nextId(), n),
    })),
    ...page.images.map((image) => ({
      z: image.z,
      write: (n: number) => {
        const rel = env.picture(page.index, image);
        if (!rel) return "";
        const id = env.nextId();
        const covered = overText(page, image);
        return anchored(image, id, pictureGraphic(image, id, rel), {
          z: n,
          behind: covered,
        });
      },
    })),
  ].sort((a, b) => a.z - b.z);
  for (const i of items) xml += i.write(order++);
  for (const { words, angle } of page.turned) {
    const r = (angle * Math.PI) / 180;
    // Lay the words out level, then turn each line back into place.
    const level = words.map((w) => ({
      ...w,
      angle: 0,
      x: w.x * Math.cos(r) + w.y * Math.sin(r),
      y: -w.x * Math.sin(r) + w.y * Math.cos(r),
    }));
    for (const f of fragments(level)) {
      const height = f.size * 1.25,
        width = f.x1 - f.x0 + f.size * 0.6;
      const cx = f.x0 + width / 2,
        cy = f.y - RISE * height + height / 2;
      const px = cx * Math.cos(r) - cy * Math.sin(r),
        py = cx * Math.sin(r) + cy * Math.cos(r);
      const w = new Writer(env, { from: f.x0, width }, { cursor: 0 }, true);
      w.para(
        {
          kind: "para",
          lines: [{ ...f, frags: [f] }],
          from: f.x0,
          to: f.x0 + width,
          align: "left",
          left: f.x0,
          first: 0,
          right: f.x0 + width,
          pitch: 0,
          size: f.size,
          stops: [],
        },
        undefined,
      );
      const content = w.blocks[0].xml.replace(
        /<w:spacing w:before="\d+" w:after="0" w:line="\d+"/,
        `<w:spacing w:before="0" w:after="0" w:line="${tw(height)}"`,
      );
      xml += turnedText(
        { x: px - width / 2, y: py - height / 2, width, height },
        angle,
        env.nextId(),
        order++,
        content,
      );
    }
  }
  return xml;
}
function overText(page: Page, image: Image) {
  const hit = (n: Node): boolean =>
    n.kind === "para"
      ? n.lines.some(
          (l) =>
            l.x0 < image.x + image.width - 2 &&
            l.x1 > image.x + 2 &&
            l.y - l.size * 0.3 > image.y &&
            l.y - l.size * 0.3 < image.y + image.height,
        )
      : n.kind === "table"
        ? n.cells.some((c) => c.nodes.some(hit))
        : n.kind === "columns"
          ? n.cols.some((c) => c.nodes.some(hit))
          : false;
  return page.nodes.some(hit);
}
/** Repeated text at the top or bottom of the page, for a header or footer part. */
export function writeRunning(
  page: Page,
  env: Env,
  margins: Margins,
  top: number,
) {
  const area = {
    from: margins.left,
    width: page.width - margins.left - margins.right,
  };
  const state = { cursor: tw(top) };
  const w = new Writer(env, area, state);
  w.nodes(page.nodes, page.index);
  const drawings = drawingsOf(page, env, area);
  if (drawings && w.blocks[0]?.para)
    w.blocks[0].xml = w.blocks[0].xml.replace(
      "</w:pPr>",
      () => "</w:pPr>" + drawings,
    );
  return {
    xml: w.blocks.map((b) => b.xml).join(""),
    bottom: state.cursor / 20,
  };
}
