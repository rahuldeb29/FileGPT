import { PDFName, PDFRawStream, PDFDict } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { txtToDocx } from "./office";
import { getXml, readPkg, setXml, writePkg } from "./ooxml";
import type { EngineInput, Progress } from "./types";
import { analyzePage, pdfSource, type Run } from "./pdfAnalysis";
import {
  reconstruct,
  type LayoutDocument,
  type LayoutPage,
} from "./wordLayout";
import { sectionOf, writePage, spacer } from "./wordWriter";
import { buildDocument, type Media, type Written } from "./word/document";
import type { LoadAsset } from "./word/fonts";
import type { Node as LayoutNode, Page, Para } from "./word/layout";
import { readContent, type Image, type PageContent } from "./word/page";
import { mergeScan, scanContent } from "./word/scan";
import type { Picture, Scan, ScanInput } from "./wordScan";
import { detectGrids } from "./scanGeometry";
import { anchor } from "./wordObjects";
import type { Face } from "./pdfFaces";
import { auditGeometry } from "./wordAudit";
export interface Options {
  mode?: string;
  language?: string;
  notes?: string[];
  scan?: (i: number, page: ScanInput) => Promise<Scan>;
  visual?: (i: number) => Promise<Picture>;
  diagnostics?: (model: LayoutDocument) => void;
  corrections?: { dy: number; reserve: number }[];
  decodeImage?: (
    page: number,
    operator: number,
  ) => Promise<Uint8Array | undefined>;
  /** Reads a bundled file under public/, for fonts that travel inside the document. */
  loadAsset?: LoadAsset;
}
type Analysis = Awaited<ReturnType<typeof analyzePage>>;
/**
 * Reads a page for the native converter, or returns nothing when its text only exists in a scan,
 * lies hidden under one, or runs in a direction the native converter does not lay out.
 */
async function nativeContent(
  reader: PDFDocumentProxy,
  page: number,
  a: Analysis,
  scanner: boolean,
): Promise<PageContent | undefined> {
  if (a.kind === "scan" || a.kind === "unsupported") return;
  const content = await readContent(reader, page, a.faces);
  if (content.unsupported) return;
  const { images, width, height } = content;
  const covers = images.filter(
    (i) => i.width * i.height > width * height * 0.45,
  );
  content.words = content.words.filter(
    (w) =>
      !covers.some(
        (i) =>
          i.z > w.z &&
          w.x + w.width / 2 > i.x &&
          w.x + w.width / 2 < i.x + i.width &&
          w.y > i.y &&
          w.y - w.size * 0.5 < i.y + i.height,
      ),
  );
  const letters = content.words.reduce((n, w) => n + w.text.length, 0);
  if (!letters || content.unreadable > Math.max(2, letters * 0.04)) return;
  // A few typed words on a page-sized picture usually label a scan.
  if (scanner && covers.length && content.words.length < 40) return;
  return content;
}
/** The original JPEG behind a picture, when Word can show it as it is. */
async function originalJpeg(
  bytes: Uint8Array,
  page: number,
  image: Image,
): Promise<Uint8Array | undefined> {
  if (!image.upright || !image.pixels) return;
  const name = PDFName.of;
  const found: PDFRawStream[] = [];
  const seen = new Set<unknown>();
  const visit = (resources: PDFDict | undefined, depth: number) => {
    const objects = resources?.lookupMaybe(name("XObject"), PDFDict);
    if (!objects || seen.has(objects) || depth > 4) return;
    seen.add(objects);
    for (const key of objects.keys()) {
      const o = objects.lookup(key);
      if (!(o instanceof PDFRawStream) || seen.has(o)) continue;
      seen.add(o);
      if (o.dict.get(name("Subtype")) === name("Form"))
        visit(o.dict.lookupMaybe(name("Resources"), PDFDict), depth + 1);
      else if (
        Number(o.dict.lookup(name("Width"))) === image.pixels!.width &&
        Number(o.dict.lookup(name("Height"))) === image.pixels!.height
      )
        found.push(o);
    }
  };
  visit((await pdfSource(bytes)).getPage(page).node.Resources(), 0);
  if (found.length !== 1) return;
  const { dict } = found[0];
  if (["SMask", "Mask", "Decode"].some((k) => dict.has(name(k)))) return;
  const filter = dict.lookup(name("Filter"))?.toString();
  if (filter !== "/DCTDecode" && filter !== "[ /DCTDecode ]") return;
  const data = found[0].getContents();
  // The frame header states the components. Four means CMYK, which Word shows wrongly.
  for (let i = 2; i + 9 < data.length && data[i] === 0xff;) {
    const mark = data[i + 1];
    if (mark >= 0xc0 && mark <= 0xc2)
      return data[i + 9] === 4 ? undefined : data;
    i += 2 + (data[i + 2] << 8) + data[i + 3];
  }
}
/** Describes a native page in the shape the geometry checks understand. */
function outline(page: Page): LayoutPage {
  const blocks: LayoutPage["blocks"] = [];
  const paragraph = (p: Para) => {
    const x = Math.min(...p.lines.map((l) => l.x0)),
      y = p.lines[0].top;
    return {
      kind: p.heading
        ? ("heading" as const)
        : p.marker
          ? ("list" as const)
          : ("paragraph" as const),
      page: page.index,
      confidence: 100,
      align: p.align,
      pitch: p.pitch,
      size: p.size,
      x,
      y,
      width: Math.max(...p.lines.map((l) => l.x1)) - x,
      height: p.lines.at(-1)!.bottom - y,
      lines: p.lines.map((l) => ({
        x: l.x0,
        y: l.top,
        width: l.x1 - l.x0,
        height: l.bottom - l.top,
        baseline: l.y,
        size: l.size,
        runs: [],
      })),
    };
  };
  const picture = (i: Image) =>
    blocks.push({
      kind: "picture",
      page: page.index,
      confidence: 100,
      x: i.x,
      y: i.y,
      width: i.width,
      height: i.height,
      picture: { ...i, bytes: new Uint8Array() },
    });
  const add = (nodes: LayoutNode[]) => {
    for (const n of nodes)
      if (n.kind === "para") blocks.push(paragraph(n));
      else if (n.kind === "picture") picture(n.image);
      else if (n.kind === "columns") n.cols.forEach((c) => add(c.nodes));
      else
        blocks.push({
          kind: "table",
          page: page.index,
          confidence: 100,
          border: n.cells.some((c) => c.cell.top ?? c.cell.left),
          x: n.x0,
          y: n.top,
          width: n.x1 - n.x0,
          height: n.bottom - n.top,
          grid: { x: n.grid.xs, y: n.grid.ys, cells: [] },
          cells: n.cells.map(({ cell, nodes }) => ({
            row: cell.row,
            col: cell.col,
            rows: cell.rows,
            cols: cell.cols,
            x: n.grid.xs[cell.col],
            y: n.grid.ys[cell.row],
            width: n.grid.xs[cell.col + cell.cols] - n.grid.xs[cell.col],
            height: n.grid.ys[cell.row + cell.rows] - n.grid.ys[cell.row],
            paragraphs: nodes.flatMap((c) =>
              c.kind === "para" ? [paragraph(c)] : [],
            ),
          })),
        });
  };
  add(page.nodes);
  page.images.forEach(picture);
  return {
    page: page.index,
    width: page.width,
    height: page.height,
    blocks,
    margin: page.x0,
    angle: 0,
  };
}
/** The original bytes of a page's only picture, when Word can show them as they are. */
async function onlyJpeg(bytes: Uint8Array, page: number, shown: number) {
  const objects = (await pdfSource(bytes))
    .getPage(page)
    .node.Resources()
    ?.lookupMaybe(PDFName.of("XObject"), PDFDict);
  const [first, ...more] = objects?.keys() ?? [];
  if (!first || more.length || shown !== 1) return;
  const image = objects!.lookup(first);
  if (!(image instanceof PDFRawStream)) return;
  const is = (key: string, ...values: string[]) =>
    values.some((v) => image.dict.get(PDFName.of(key)) === PDFName.of(v));
  if (
    is("Subtype", "Image") &&
    is("Filter", "DCTDecode") &&
    is("ColorSpace", "DeviceRGB", "DeviceGray") &&
    !image.dict.has(PDFName.of("SMask"))
  )
    return image.getContents();
}
export async function pdfWord(
  input: EngineInput,
  reader: PDFDocumentProxy,
  pages: number[],
  progress: Progress,
  signal: AbortSignal,
  options: Options = {},
) {
  if (pages.length > 150) throw Error("Select up to 150 pages.");
  const flow = options.mode === "flow",
    visual = options.mode === "visual";
  if (visual && pages.length > 40)
    throw Error("Choose up to 40 pages for Visual Copy.");
  if (visual && !options.visual)
    throw Error("Visual Copy requires the local browser renderer.");
  if (options.mode === "ocr" && !options.scan)
    throw Error("OCR conversion requires the local browser recognizer.");
  const output = txtToDocx({ name: input.name, bytes: new Uint8Array() })
    .outputs[0];
  const pkg = readPkg(output.bytes, output.name);
  const relationships: string[] = [];
  let pictureCount = 0,
    ocrPages = 0,
    /** Pages whose text in Word really came from OCR. */
    readPages = 0,
    count = 0,
    mediaSize = 0;
  const model: LayoutDocument = { pages: [] };
  const fonts = new Map<string, Face>();
  /** Pages in order: read natively, or an index into the pages kept by the scan converter. */
  const parts: (PageContent | number)[] = [];
  const scanned = (page: LayoutPage) => parts.push(model.pages.push(page) - 1);
  const warnings = new Set<string>();
  const warn = (s: string) => warnings.add(s);
  const checkConfidence = (runs: Run[], page: number) => {
    if (
      runs.length &&
      runs.filter((w) => (w.confidence ?? 100) < 50).length > runs.length * 0.15
    )
      warn(
        "Low OCR confidence on page " +
          (page + 1) +
          ". Check names and numbers.",
      );
  };
  for (const [index, i] of pages.entries()) {
    signal.throwIfAborted();
    progress(index / pages.length, "Reading page " + (i + 1));
    if (visual) {
      const pic = await options.visual!(i);
      signal.throwIfAborted();
      if ((mediaSize += pic.bytes.length) > 80000000)
        throw Error("Visual Copy exceeds 80 MB. Select fewer pages.");
      scanned(reconstruct(i, pic.width, pic.height, [], [], [pic]));
      continue;
    }
    const a = await analyzePage(input.bytes, reader, i);
    if (options.mode !== "ocr") {
      const content = await nativeContent(reader, i, a, !!options.scan);
      if (content) {
        if (a.kind === "mixed" && a.scans.length && options.scan) {
          if (++ocrPages > 40)
            throw Error("Choose up to 40 pages requiring OCR.");
          const { width, height, scans } = a;
          const scan = await options.scan(i, { width, height, regions: scans });
          signal.throwIfAborted();
          if (
            mergeScan(
              content,
              scanContent(i, width, height, scan),
              new Set(scans.map((s) => s.z)),
              scan.textOnly,
            )
          ) {
            readPages++;
            checkConfidence(scan.runs, i);
          }
        }
        if ((count += content.words.length) > 200000)
          throw Error("Too many text runs.");
        if (content.unreadable)
          warn(
            content.unreadable +
              " symbols on page " +
              (i + 1) +
              " could not be read.",
          );
        if (content.gradients)
          warn("Colour gradients on page " + (i + 1) + " were left out.");
        parts.push(content);
        continue;
      }
    }
    for (const f of a.faces.values()) fonts.set(f.fontId, f);
    let words = a.runs;
    let pictures: Picture[] = [];
    let grids = detectGrids(
      a.rules.map((r) => ({ at: r.y, start: r.x, end: r.x + r.width })),
      a.vertical.map((r) => ({ at: r.x, start: r.y, end: r.y + r.height })),
    );
    let angle = 0;
    const force = options.mode === "ocr" && a.kind !== "mixed";
    if ((a.kind !== "native" || force) && options.scan) {
      if (++ocrPages > 40) throw Error("Choose up to 40 pages requiring OCR.");
      const scan = await options.scan(i, {
        width: a.width,
        height: a.height,
        regions: a.kind === "mixed" ? a.scans : [],
      });
      signal.throwIfAborted();
      if (scan.runs.length && a.kind !== "unsupported") {
        readPages++;
        checkConfidence(scan.runs, i);
        const content = scanContent(i, a.width, a.height, scan);
        if ((count += content.words.length) > 200000)
          throw Error("Too many text runs.");
        parts.push(content);
        continue;
      }
      if (force && scan.runs.length) words = [];
      const extra = scan.runs.filter(
        (w) =>
          !words.some(
            (r) =>
              Math.abs(r.y - w.y) < r.size &&
              w.x + w.width / 2 >= r.x - 2 &&
              w.x + w.width / 2 <= r.x + r.width + 2,
          ),
      );
      if (extra.length) readPages++;
      checkConfidence(extra, i);
      words = words.concat(extra);
      angle = scan.angle;
      // A rendered page may contain the same rules as the native PDF paths.
      // Keep a single grid so the second pass cannot emit a blank duplicate.
      grids = grids.concat(
        scan.grids.filter(
          (g) =>
            !grids.some(
              (native) =>
                Math.abs(native.x[0] - g.x[0]) < 5 &&
                Math.abs(native.y[0] - g.y[0]) < 5 &&
                Math.abs(native.x.at(-1)! - g.x.at(-1)!) < 5 &&
                Math.abs(native.y.at(-1)! - g.y.at(-1)!) < 5,
            ),
        ),
      );
      pictures = [...scan.pictures];
    }
    // A photo or a wordless scan still belongs in the document, as the picture it is.
    const bare = !words.length && !a.bad && a.images.length > 0;
    if (!words.length && !bare && (a.kind !== "unsupported" || a.bad))
      throw Error(
        "No readable text on page " +
          (i + 1) +
          ". Check OCR language, orientation and page selection in the browser.",
      );
    if ((count += words.length) > 100000) throw Error("Too many text runs.");
    const decoded = new Set<number>();
    const photo = bare
      ? await onlyJpeg(input.bytes, i, a.images.length)
      : undefined;
    if (photo) {
      const box = a.images[0]!;
      pictures = [{ ...box, bytes: photo }];
      decoded.add(box.z);
    } else if (bare) pictures = [];
    if (options.decodeImage) {
      for (const box of a.images) {
        if (decoded.has(box.z)) continue;
        if (
          box.width <= 0 ||
          box.height <= 0 ||
          (!bare &&
            a.scans.includes(box) &&
            (a.kind === "scan" ||
              words.some(
                (r) =>
                  r.confidence !== undefined &&
                  r.x >= box.x &&
                  r.x <= box.x + box.width &&
                  r.y >= box.y &&
                  r.y <= box.y + box.height,
              )))
        )
          continue;
        if (!bare && box.width * box.height > a.width * a.height * 0.75)
          continue;
        signal.throwIfAborted();
        const bytes = await options
          .decodeImage(i, box.z)
          .catch(() => undefined);
        if (bytes) {
          pictures.push({ ...box, bytes, format: "png" });
          decoded.add(box.z);
        }
      }
    }
    if (bare) {
      if (!pictures.length)
        throw Error(
          "No readable text on page " +
            (i + 1) +
            ", and its picture could not be extracted.",
        );
      warn(
        "Page " +
          (i + 1) +
          " has no readable text, so it was kept as a picture.",
      );
    } else if (!options.scan || a.kind === "native" || a.kind === "mixed") {
      const objects = (await pdfSource(input.bytes))
        .getPage(i)
        .node.Resources()
        ?.lookupMaybe(PDFName.of("XObject"), PDFDict);
      if (objects && a.images.length) {
        // Resource dictionary order is independent of paint order. Only use
        // the stream fallback when the mapping is unambiguous.
        const direct = objects.keys().filter((key) => {
          const o = objects.lookup(key);
          return (
            o instanceof PDFRawStream &&
            o.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")
          );
        });
        if (direct.length === 1 && !a.forms && !a.inline)
          for (const key of objects.keys()) {
            const obj = objects.lookup(key);
            if (
              !(obj instanceof PDFRawStream) ||
              obj.dict.get(PDFName.of("Subtype")) !== PDFName.of("Image")
            )
              continue;
            for (const b of a.images) {
              if (
                decoded.has(b.z) ||
                (options.scan && a.scans.includes(b)) ||
                b.width * b.height > a.width * a.height * 0.75 ||
                obj.dict.get(PDFName.of("Filter")) !== PDFName.of("DCTDecode")
              )
                continue;
              pictures.push({ ...b, bytes: obj.getContents() });
              decoded.add(b.z);
            }
          }
        if (a.images.some((b) => !decoded.has(b.z) && !a.scans.includes(b)))
          warn("Some graphics on page " + (i + 1) + " could not be extracted.");
      }
    }
    const page = reconstruct(
      i,
      a.width,
      a.height,
      words,
      grids,
      pictures,
      angle,
    );
    page.rotation = a.rotation;
    page.correction = options.corrections?.[index]?.dy ?? 0;
    page.fitReserve = options.corrections?.[index]?.reserve ?? 0;
    page.rules = [
      ...a.fills,
      ...[...a.rules, ...a.vertical].filter(
        (b) =>
          !grids.some(
            (g) =>
              b.x >= g.x[0] - 3 &&
              b.y >= g.y[0] - 3 &&
              b.x + b.width <= g.x.at(-1)! + 3 &&
              b.y + b.height <= g.y.at(-1)! + 3,
          ) &&
          !words.some(
            (r) =>
              r.underline && Math.abs(r.y - b.y) < 4 && Math.abs(r.x - b.x) < 4,
          ),
      ),
    ];
    if (words.some((w) => Math.abs(w.rotation ?? 0) > 1))
      warn("Rotated text on page " + (i + 1) + " may read horizontally.");
    const audit = auditGeometry(page);
    if (audit.overflow || audit.overlaps)
      warn(
        "Page " +
          (i + 1) +
          " has " +
          audit.overflow +
          " regions outside its bounds and " +
          audit.overlaps +
          " potentially overlapping regions.",
      );
    scanned(page);
  }
  function image(
    pic: Picture,
    maxWidth: number,
    maxHeight: number,
    left?: number,
  ) {
    const id = ++pictureCount,
      data = pic.bytes;
    if (!visual) mediaSize += data.length;
    if (mediaSize > 80000000 || id > 200)
      throw Error("Too many embedded images.");
    const scale = Math.min(maxWidth / pic.width, maxHeight / pic.height, 1);
    const w = pic.width * scale,
      h = pic.height * scale;
    const dim =
      'cx="' + Math.round(w * 12700) + '" cy="' + Math.round(h * 12700) + '"';
    const ext = pic.format ?? "jpg";
    pkg.set("word/media/" + id + "." + ext, data);
    relationships.push(
      '<Relationship Id="pic' +
        id +
        '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/' +
        id +
        "." +
        ext +
        '"/>',
    );
    const xml =
      '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="' +
      Math.round(h * 20) +
      '" w:lineRule="exact"/>' +
      (left === undefined
        ? '<w:jc w:val="center"/>'
        : '<w:ind w:left="' + Math.round(left * 20) + '"/>') +
      '</w:pPr><w:r><w:drawing xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><wp:inline><wp:extent ' +
      dim +
      '/><wp:docPr id="' +
      id +
      '" name="Picture ' +
      id +
      '"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="' +
      id +
      '" name="Image"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="pic' +
      id +
      '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ' +
      dim +
      '/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
    if (!flow && !visual && left !== undefined) {
      const graphic = xml.slice(
        xml.indexOf("<a:graphic>"),
        xml.indexOf("</wp:inline>"),
      );
      return anchor(pic, id, graphic);
    }
    return xml;
  }
  const written = model.pages.map((page): Written => {
    const part = visual
      ? {
          top: 0,
          xml: image(
            (page.blocks[0] as { picture: Picture }).picture,
            page.width - 2,
            page.height - 9,
          ),
        }
      : writePage(page, flow, relationships, image, warn);
    return {
      xml: part.xml || spacer(1),
      section: sectionOf(
        page.width,
        page.height,
        visual ? 0 : page.margin,
        part.top,
        "",
        visual ? 0 : page.right,
        visual ? 0 : page.bottom,
      ),
    };
  });
  progress(0.95, "Preserving layout");
  const built = await buildDocument(
    pkg,
    parts.map((p) => (typeof p === "number" ? written[p] : p)),
    {
      flow,
      load: options.loadAsset,
      relationships,
      warn,
      signal,
      faces: [...fonts.values()],
      picture: async (page, picture): Promise<Media | undefined> => {
        if (picture.data) return picture.data;
        const jpeg = await originalJpeg(input.bytes, page, picture).catch(
          () => undefined,
        );
        if (jpeg) return { bytes: jpeg, ext: "jpg" };
        const png = await options.decodeImage?.(page, picture.z);
        return png && { bytes: png, ext: "png" };
      },
    },
  );
  if (options.diagnostics) {
    let next = 0;
    options.diagnostics({
      pages: parts.map((p) =>
        typeof p === "number" ? model.pages[p] : outline(built.pages[next++]),
      ),
    });
  }
  if (!visual && !count)
    throw Error("No readable words. Check OCR language and page orientation.");
  options.notes?.push(
    visual
      ? "Image-based Visual Copy. Text is not editable."
      : readPages
        ? "Text on " +
          (readPages === 1 ? "1 page" : readPages + " pages") +
          " was read from a scan on this device. Its font is estimated."
        : "The text in Word is the PDF's own text, ready to edit.",
    ...warnings,
  );
  if (relationships.length) {
    setXml(
      pkg,
      "[Content_Types].xml",
      getXml(pkg, "[Content_Types].xml")!.replace(
        "</Types>",
        '<Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/></Types>',
      ),
    );
    setXml(
      pkg,
      "word/_rels/document.xml.rels",
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        relationships.join("") +
        "</Relationships>",
    );
  }
  if (
    !visual &&
    !/<w:t [^>]*>[^<]*\S[^<]*<\/w:t>/.test(getXml(pkg, "word/document.xml")!)
  )
    throw Error("No editable text could be written.");
  return { ...output, bytes: writePkg(pkg) };
}
