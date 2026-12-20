import { PDFName, PDFRawStream, PDFDict } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { txtToDocx } from "./office";
import { getXml, readPkg, setXml, writePkg } from "./ooxml";
import type { EngineInput, Progress } from "./types";
import { analyzePage, pdfSource, type Run } from "./pdfAnalysis";
import { reconstruct, type LayoutDocument } from "./wordLayout";
import { sectionOf, writePage, spacer } from "./wordWriter";
import type { Picture, Scan, ScanInput } from "./wordScan";
import { detectGrids } from "./scanGeometry";
import { anchor, embedFaces } from "./wordObjects";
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
  const body: string[] = [];
  let pictureCount = 0,
    section = "",
    ocrPages = 0,
    count = 0,
    mediaSize = 0;
  // Promote only identical, unlinked running text on every selected page.
  const running = new Set<string>();
  const signature = (r: Run) =>
    [
      r.text,
      Math.round(r.x),
      Math.round(r.y),
      r.family,
      r.size,
      r.bold,
      r.italic,
      r.color,
      r.underline,
    ].join("|");
  let references = "";
  if (
    pages.length > 1 &&
    pages.length <= 40 &&
    options.mode !== "ocr" &&
    options.mode !== "visual"
  ) {
    const first = await analyzePage(input.bytes, reader, pages[0]);
    let candidates = first.runs.filter(
      (r) =>
        !r.url && (r.y < first.height * 0.065 || r.y > first.height * 0.94),
    );
    for (const i of pages.slice(1)) {
      if (!candidates.length) break;
      signal.throwIfAborted();
      const page = await analyzePage(input.bytes, reader, i);
      if (
        page.height !== first.height ||
        page.width !== first.width ||
        page.kind !== "native"
      ) {
        candidates = [];
        break;
      }
      const present = new Set(page.runs.filter((r) => !r.url).map(signature));
      candidates = candidates.filter((r) => present.has(signature(r)));
    }
    if (candidates.length < first.runs.length && first.kind === "native")
      for (const part of ["header", "footer"]) {
        const rows = candidates.filter(
          (r) => r.y < first.height / 2 === (part === "header"),
        );
        if (!rows.length || rows.length > 10) continue;
        const tag = part === "header" ? "hdr" : "ftr";
        const xml = writePage(
          reconstruct(pages[0], first.width, first.height, rows),
          true,
          [],
          () => "",
          () => {},
        ).xml;
        if (xml.includes("numPr")) continue;
        for (const r of rows) running.add(signature(r));
        setXml(
          pkg,
          "word/" + part + ".xml",
          "<w:" +
            tag +
            ' xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
            xml +
            "</w:" +
            tag +
            ">",
        );
        setXml(
          pkg,
          "[Content_Types].xml",
          getXml(pkg, "[Content_Types].xml")!.replace(
            "</Types>",
            '<Override PartName="/word/' +
              part +
              '.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.' +
              part +
              '+xml"/></Types>',
          ),
        );
        relationships.push(
          '<Relationship Id="' +
            part +
            '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/' +
            part +
            '" Target="' +
            part +
            '.xml"/>',
        );
        references +=
          "<w:" + part + 'Reference w:type="default" r:id="' + part + '"/>';
      }
  }
  const model: LayoutDocument = { pages: [] };
  const fonts = new Map<string, Face>();
  const warnings = new Set<string>();
  const warn = (s: string) => warnings.add(s);
  for (const [index, i] of pages.entries()) {
    signal.throwIfAborted();
    progress(index / pages.length, "Reading page " + (i + 1));
    if (visual) {
      const pic = await options.visual!(i);
      signal.throwIfAborted();
      if ((mediaSize += pic.bytes.length) > 80000000)
        throw Error("Visual Copy exceeds 80 MB. Select fewer pages.");
      model.pages.push(reconstruct(i, pic.width, pic.height, [], [], [pic]));
      continue;
    }
    const a = await analyzePage(input.bytes, reader, i);
    for (const f of a.faces.values()) fonts.set(f.fontId, f);
    let words = a.runs.filter((r) => !running.has(signature(r)));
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
      if (
        extra.length &&
        extra.filter((w) => (w.confidence ?? 100) < 50).length >
          extra.length * 0.15
      )
        warn(
          "Low OCR confidence on page " +
            (i + 1) +
            ". Check names and numbers.",
        );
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
    model.pages.push(page);
  }
  options.diagnostics?.(model);
  embedFaces(pkg, [...fonts.values()], relationships, warn);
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
  for (const [index, page] of model.pages.entries()) {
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
    const next = sectionOf(
      page.width,
      page.height,
      visual ? 0 : page.margin,
      part.top,
      references,
      visual ? 0 : page.right,
      visual ? 0 : page.bottom,
    );
    if (index) {
      const boundary =
        section === next ? '<w:r><w:br w:type="page"/></w:r>' : "";
      body.push(
        '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="1" w:lineRule="exact"/>' +
          (boundary ? "" : section) +
          "</w:pPr>" +
          boundary +
          "</w:p>",
      );
    }
    section = next;
    body.push(part.xml || spacer(1));
  }
  if (!visual && !count)
    throw Error("No readable words. Check OCR language and page orientation.");
  options.notes?.push(
    visual
      ? "Image-based Visual Copy. Text is not editable."
      : ocrPages
        ? "Local OCR used on " + ocrPages + " page(s). Typography is estimated."
        : "Native text extraction.",
    ...warnings,
  );
  if (body.join("").includes("<w:numPr>")) {
    relationships.push(
      '<Relationship Id="lists" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>',
    );
    setXml(
      pkg,
      "[Content_Types].xml",
      getXml(pkg, "[Content_Types].xml")!.replace(
        "</Types>",
        '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>',
      ),
    );
    setXml(
      pkg,
      "word/numbering.xml",
      '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/>' +
        '<w:lvlText w:val="&#8226;"/><w:pPr><w:ind w:left="360" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>' +
        '<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>' +
        "</w:numbering>",
    );
  }
  relationships.push(
    '<Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
  );
  setXml(
    pkg,
    "[Content_Types].xml",
    getXml(pkg, "[Content_Types].xml")!.replace(
      "</Types>",
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    ),
  );
  setXml(
    pkg,
    "word/styles.xml",
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      [1, 2]
        .map(
          (level) =>
            '<w:style w:type="paragraph" w:styleId="Heading' +
            level +
            '"><w:name w:val="heading ' +
            level +
            '"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="' +
            (level - 1) +
            '"/></w:pPr></w:style>',
        )
        .join("") +
      "</w:styles>",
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
  setXml(
    pkg,
    "word/document.xml",
    getXml(pkg, "word/document.xml")!.replace(
      /<w:p\/><w:sectPr>[\s\S]*?<\/w:sectPr>/,
      () => body.join("") + section,
    ),
  );
  if (
    !visual &&
    !/<w:t [^>]*>[^<]*\S[^<]*<\/w:t>/.test(getXml(pkg, "word/document.xml")!)
  )
    throw Error("No editable text could be written.");
  return { ...output, bytes: writePkg(pkg) };
}
