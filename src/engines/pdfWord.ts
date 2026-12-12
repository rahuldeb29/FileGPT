import { PDFDocument, PDFName, PDFRawStream, PDFDict } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { txtToDocx } from "./office";
import { encodeXml, getXml, readPkg, setXml, writePkg } from "./ooxml";
import type { EngineInput, Progress } from "./types";

type Run = {
  x: number;
  y: number;
  width: number;
  size: number;
  text: string;
  family: string;
};
function paragraph(row: Run[]) {
  return (
    "<w:p>" +
    row
      .map((r, i) => {
        const size = Math.max(12, Math.min(144, Math.round(2 * r.size)));
        const gap = i > 0 && row[i - 1].x + row[i - 1].width + 2 < r.x;
        const font = /mono/i.test(r.family)
          ? "Courier New"
          : /^serif$/i.test(r.family)
            ? "Times New Roman"
            : "Arial";
        return (
          '<w:r><w:rPr><w:rFonts w:ascii="' +
          font +
          '"/><w:sz w:val="' +
          size +
          '"/></w:rPr><w:t xml:space="preserve">' +
          (gap ? " " : "") +
          encodeXml(r.text) +
          "</w:t></w:r>"
        );
      })
      .join("") +
    "</w:p>"
  );
}
function rowsToXml(rows: Run[][]) {
  let xml = "";
  const split = (row: Run[]) => {
    const cells: Run[][] = [];
    for (const [i, r] of row.entries()) {
      if (
        !i ||
        r.x - row[i - 1].x - row[i - 1].width > Math.max(18, r.size * 2)
      )
        cells.push([]);
      cells[cells.length - 1].push(r);
    }
    return cells;
  };
  for (let i = 0; i < rows.length; i++) {
    const cells = split(rows[i]);
    const table = [cells];
    while (cells.length > 1 && i + 1 < rows.length) {
      const next = split(rows[i + 1]);
      if (
        next.length !== cells.length ||
        next.some((c, j) => Math.abs(c[0].x - cells[j][0].x) > 6)
      )
        break;
      table.push(next);
      i++;
    }
    if (table.length === 1) xml += paragraph(rows[i]);
    else
      xml +=
        "<w:tbl><w:tblGrid>" +
        cells
          .map(
            () => '<w:gridCol w:w="' + Math.floor(9000 / cells.length) + '"/>',
          )
          .join("") +
        "</w:tblGrid>" +
        table
          .map(
            (row) =>
              "<w:tr>" +
              row.map((c) => "<w:tc>" + paragraph(c) + "</w:tc>").join("") +
              "</w:tr>",
          )
          .join("") +
        "</w:tbl><w:p/>";
  }
  return xml;
}
export async function pdfWord(
  input: EngineInput,
  reader: PDFDocumentProxy,
  pages: number[],
  progress: Progress,
  signal: AbortSignal,
) {
  if (pages.length > 150) throw Error("Select up to 150 pages.");
  const source = await PDFDocument.load(input.bytes, { updateMetadata: false });
  const output = txtToDocx({ name: input.name, bytes: new Uint8Array() })
    .outputs[0];
  const pkg = readPkg(output.bytes, output.name);
  const relationships: string[] = [];
  const body: string[] = [];
  let count = 0,
    mediaSize = 0;
  for (const [index, i] of pages.entries()) {
    signal.throwIfAborted();
    progress(index / pages.length, "Reading page " + (i + 1));
    const page = await reader.getPage(i + 1);
    const { items, styles } = await page.getTextContent();
    const runs: Run[] = [];
    for (const item of items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const [a, b, , , x, y] = item.transform;
      if (Math.abs(b) > 0.01 || a <= 0) continue;
      if (++count > 100000) throw Error("Too many text runs.");
      runs.push({
        x,
        y,
        width: item.width,
        size: item.height || a,
        text: item.str,
        family: styles[item.fontName]?.fontFamily ?? "",
      });
    }
    page.cleanup();
    runs.sort((a, b) => b.y - a.y);
    const rows: Run[][] = [];
    for (const run of runs) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(last[0].y - run.y) < 2) last.push(run);
      else rows.push([run]);
    }
    if (index) body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    body.push(rowsToXml(rows.map((row) => row.sort((a, b) => a.x - b.x))));
    const objects = source
      .getPage(i)
      .node.Resources()
      ?.lookupMaybe(PDFName.of("XObject"), PDFDict);
    if (!objects) continue;
    // Include only direct JPEG resources explicitly drawn by a page stream.
    const content = source.getPage(i).node.Contents();
    const { PDFArray, decodePDFRawStream } = await import("pdf-lib");
    const streams =
      content instanceof PDFArray
        ? content.asArray().map((r) => source.context.lookup(r))
        : [content];
    const commands = streams
      .filter((s): s is PDFRawStream => s instanceof PDFRawStream)
      .map((s) => new TextDecoder().decode(decodePDFRawStream(s).decode()))
      .join("\n");
    for (const key of objects.keys()) {
      const image = objects.lookup(key);
      if (
        !(image instanceof PDFRawStream) ||
        image.dict.get(PDFName.of("Filter"))?.toString() !== "/DCTDecode" ||
        image.dict.get(PDFName.of("Subtype"))?.toString() !== "/Image" ||
        !commands.includes(key.toString() + " Do")
      )
        continue;
      const w = Number(image.dict.get(PDFName.of("Width"))),
        h = Number(image.dict.get(PDFName.of("Height")));
      if (!(w > 0 && h > 0 && w * h <= 40000000)) continue;
      const id = relationships.length + 1;
      const data = image.getContents();
      if ((mediaSize += data.length) > 40000000 || id > 100)
        throw Error("Too many embedded images.");
      const scale = Math.min(5200000 / w, 7000000 / h, 9525);
      const dim =
        'cx="' + Math.round(w * scale) + '" cy="' + Math.round(h * scale) + '"';
      pkg.set("word/media/" + id + ".jpg", data);
      relationships.push(
        '<Relationship Id="pic' +
          id +
          '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/' +
          id +
          '.jpg"/>',
      );
      body.push(
        '<w:p><w:r><w:drawing xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><wp:inline><wp:extent ' +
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
          '/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>',
      );
    }
  }
  if (!count)
    throw Error("No editable horizontal text was found. Scans require OCR.");
  if (relationships.length) {
    setXml(
      pkg,
      "[Content_Types].xml",
      getXml(pkg, "[Content_Types].xml")!.replace(
        "</Types>",
        '<Default Extension="jpg" ContentType="image/jpeg"/></Types>',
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
    getXml(pkg, "word/document.xml")!.replace("<w:p/>", () => body.join("")),
  );
  return { ...output, bytes: writePkg(pkg) };
}
