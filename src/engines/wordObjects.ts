import type { Box } from "./pdfAnalysis";
import type { Face } from "./pdfFaces";
import { familyName } from "./wordMetrics";
import { encodeXml, getXml, setXml, type Pkg } from "./ooxml";

const ns = "http://schemas.openxmlformats.org/";
const rel = ns + "officeDocument/2006/relationships/";
export const emu = (n: number) => Math.round(n * 12700);
export function anchor(
  box: Box & { z?: number; background?: boolean },
  id: number,
  graphic: string,
) {
  const pos = (axis: string, n: number) =>
    "<wp:position" +
    axis +
    ' relativeFrom="page"><wp:posOffset>' +
    emu(n) +
    "</wp:posOffset></wp:position" +
    axis +
    ">";
  return (
    '<w:r><w:drawing xmlns:wp="' +
    ns +
    'drawingml/2006/wordprocessingDrawing" xmlns:a="' +
    ns +
    'drawingml/2006/main" xmlns:pic="' +
    ns +
    'drawingml/2006/picture">' +
    '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="' +
    (1 + (box.z ?? id)) +
    '" behindDoc="' +
    (box.background ? 1 : 0) +
    '" locked="1" layoutInCell="0" allowOverlap="1"><wp:simplePos x="0" y="0"/>' +
    pos("H", box.x) +
    pos("V", box.y) +
    '<wp:extent cx="' +
    emu(box.width) +
    '" cy="' +
    emu(box.height) +
    '"/><wp:wrapNone/><wp:docPr id="' +
    id +
    '" name="Object ' +
    id +
    '"/>' +
    graphic +
    "</wp:anchor></w:drawing></w:r>"
  );
}
export function ruleShape(box: Box & { color?: string }, id: number) {
  const b = {
    ...box,
    width: Math.max(0.55, box.width),
    height: Math.max(0.55, box.height),
    background: true,
  };
  const color = box.color?.match(/^#([\da-f]{6})$/i)?.[1] ?? "333333";
  const uri =
    "http://schemas.microsoft.com/office/word/2010/wordprocessingShape";
  return anchor(
    b,
    id,
    '<a:graphic><a:graphicData uri="' +
      uri +
      '"><wps:wsp xmlns:wps="' +
      uri +
      '"><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' +
      emu(b.width) +
      '" cy="' +
      emu(b.height) +
      '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="' +
      color +
      '"/></a:solidFill><a:ln><a:noFill/></a:ln></wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic>',
  );
}

// pdfFaces only exposes sfnt programs with a cmap and unrestricted fsType.
// A subset is insufficient for editing new characters. Never repack one.
export function embedFaces(
  pkg: Pkg,
  faces: (Face & { alt?: string })[],
  relationships: string[],
  warn: (s: string) => void,
) {
  const entries = new Map<string, Map<string, string>>();
  const links: string[] = [];
  const alternates = new Map<string, string>();
  let total = 0;
  for (const face of faces) {
    const family = familyName(face.family);
    const variant =
      face.weight >= 600
        ? face.italic
          ? "BoldItalic"
          : "Bold"
        : face.italic
          ? "Italic"
          : "Regular";
    if (entries.get(family)?.has(variant)) continue;
    if (
      !face.file ||
      face.subset ||
      face.file.length < 32 ||
      total + face.file.length > 16000000
    ) {
      if (face.embedded)
        warn(
          "Font unavailable for embedding: " +
            face.name +
            ". Word may substitute a local font.",
        );
      continue;
    }
    const bytes = face.file.slice();
    total += bytes.length;
    const key = crypto.randomUUID().toUpperCase();
    const mask = key
      .replaceAll("-", "")
      .match(/../g)!
      .reverse()
      .map((x) => parseInt(x, 16));
    for (let i = 0; i < 32; i++) bytes[i] ^= mask[i % 16];
    const id = "font" + links.length;
    pkg.set("word/fonts/" + id + ".odttf", bytes);
    links.push(
      '<Relationship Id="' +
        id +
        '" Type="' +
        rel +
        'font" Target="fonts/' +
        id +
        '.odttf"/>',
    );
    const map = entries.get(family) ?? new Map<string, string>();
    map.set(
      variant,
      "<w:embed" +
        variant +
        ' r:id="' +
        id +
        '" w:fontKey="{' +
        key +
        '}" w:subsetted="0"/>',
    );
    entries.set(family, map);
    if (face.alt) alternates.set(family, face.alt);
  }
  if (!links.length) return;
  relationships.push(
    '<Relationship Id="fontTable" Type="' +
      rel +
      'fontTable" Target="fontTable.xml"/>',
  );
  setXml(
    pkg,
    "word/fontTable.xml",
    '<w:fonts xmlns:w="' +
      ns +
      'wordprocessingml/2006/main" xmlns:r="' +
      rel.slice(0, -1) +
      '">' +
      [...entries]
        .map(
          ([family, map]) =>
            '<w:font w:name="' +
            encodeXml(family) +
            '">' +
            (alternates.has(family)
              ? '<w:altName w:val="' +
                encodeXml(alternates.get(family)!) +
                '"/>'
              : "") +
            ["Regular", "Bold", "Italic", "BoldItalic"]
              .map((k) => map.get(k) ?? "")
              .join("") +
            "</w:font>",
        )
        .join("") +
      "</w:fonts>",
  );
  setXml(
    pkg,
    "word/_rels/fontTable.xml.rels",
    '<Relationships xmlns="' +
      ns +
      'package/2006/relationships">' +
      links.join("") +
      "</Relationships>",
  );
  setXml(
    pkg,
    "[Content_Types].xml",
    getXml(pkg, "[Content_Types].xml")!.replace(
      "</Types>",
      '<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/><Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/></Types>',
    ),
  );
}
