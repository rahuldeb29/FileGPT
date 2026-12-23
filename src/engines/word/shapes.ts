import type { Box, Image, Path } from "./page";

/** Office drawings: editable vector shapes, pictures and turned text at page positions. */

const main = "http://schemas.openxmlformats.org/drawingml/2006/main";
const wp =
  "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const wps = "http://schemas.microsoft.com/office/word/2010/wordprocessingShape";
const picture = "http://schemas.openxmlformats.org/drawingml/2006/picture";
export const emu = (points: number) => Math.round(points * 12700);
const least = (points: number) => Math.max(1, emu(points));

export function anchored(
  box: Box,
  id: number,
  graphic: string,
  options: { z: number; behind: boolean },
) {
  return (
    `<w:r><w:rPr><w:noProof/></w:rPr><w:drawing><wp:anchor xmlns:wp="${wp}" xmlns:a="${main}" distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${options.z}" behindDoc="${options.behind ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(box.x)}</wp:posOffset></wp:positionH>` +
    `<wp:positionV relativeFrom="page"><wp:posOffset>${emu(box.y)}</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${least(box.width)}" cy="${least(box.height)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>` +
    `<wp:docPr id="${id}" name="Object ${id}"/><wp:cNvGraphicFramePr/>${graphic}</wp:anchor></w:drawing></w:r>`
  );
}
const paint = (color: string, alpha: number) =>
  `<a:solidFill><a:srgbClr val="${color.slice(1).toLowerCase()}"${
    alpha < 0.995
      ? `><a:alpha val="${Math.round(alpha * 100000)}"/></a:srgbClr>`
      : "/>"
  }</a:solidFill>`;
const wsp = (properties: string, inner = "") =>
  `<a:graphic><a:graphicData uri="${wps}"><wps:wsp xmlns:wps="${wps}">${properties}${inner}</wps:wsp></a:graphicData></a:graphic>`;

function geometry(p: Path) {
  if (p.rect) return '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
  const w = least(p.width),
    h = least(p.height);
  const point = (x: number, y: number) =>
    `<a:pt x="${Math.max(0, Math.min(w, emu(x - p.x)))}" y="${Math.max(0, Math.min(h, emu(y - p.y)))}"/>`;
  let commands = "",
    open = false;
  for (let i = 0; i < p.data.length;) {
    const op = p.data[i++];
    const n = (k: number) => p.data[i + k] as number;
    if (op === "Z") {
      if (open) commands += "<a:close/>";
      open = false;
    } else if (op === "C") {
      commands += `<a:cubicBezTo>${point(n(0), n(1))}${point(n(2), n(3))}${point(n(4), n(5))}</a:cubicBezTo>`;
      i += 6;
    } else {
      const tag = op === "M" ? "moveTo" : "lnTo";
      commands += `<a:${tag}>${point(n(0), n(1))}</a:${tag}>`;
      open = true;
      i += 2;
    }
  }
  return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${w}" h="${h}"${p.fill ? "" : ' fill="none"'}>${commands}</a:path></a:pathLst></a:custGeom>`;
}
export function shape(input: Path, id: number, z: number) {
  let p = input;
  // A hairline has no height of its own, so it becomes a bar of its own weight.
  if (!p.fill && p.stroke && Math.min(p.width, p.height) < 0.3 && !p.dash) {
    const level = p.width >= p.height;
    p = {
      ...p,
      x: level ? p.x : p.x + p.width / 2 - p.weight / 2,
      y: level ? p.y + p.height / 2 - p.weight / 2 : p.y,
      width: level ? p.width : p.weight,
      height: level ? p.weight : p.height,
      fill: p.stroke,
      stroke: undefined,
      rect: true,
    };
  }
  const line = p.stroke
    ? `<a:ln w="${Math.max(1, emu(p.weight))}">${paint(p.stroke, p.alpha)}${p.dash ? '<a:prstDash val="dash"/>' : ""}</a:ln>`
    : "<a:ln><a:noFill/></a:ln>";
  return anchored(
    p,
    id,
    wsp(
      `<wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${least(p.width)}" cy="${least(p.height)}"/></a:xfrm>${geometry(p)}${p.fill ? paint(p.fill, p.alpha) : "<a:noFill/>"}${line}</wps:spPr>`,
      "<wps:bodyPr/>",
    ),
    { z, behind: true },
  );
}
/** A text box turned around its own centre. The box is given before turning. */
export function turnedText(
  box: Box,
  angle: number,
  id: number,
  z: number,
  content: string,
) {
  return anchored(
    box,
    id,
    wsp(
      `<wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm rot="${Math.round((((angle % 360) + 360) % 360) * 60000)}"><a:off x="0" y="0"/><a:ext cx="${least(box.width)}" cy="${least(box.height)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr>`,
      `<wps:txbx><w:txbxContent>${content}</w:txbxContent></wps:txbx><wps:bodyPr rot="0" vert="horz" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></wps:bodyPr>`,
    ),
    { z, behind: false },
  );
}
export function pictureGraphic(
  box: Box & { crop?: Image["crop"] },
  id: number,
  rel: string,
) {
  const c = box.crop;
  const part = (n: number) => Math.round(Math.max(0, n) * 100000);
  const crop = c
    ? `<a:srcRect l="${part(c.left)}" t="${part(c.top)}" r="${part(c.right)}" b="${part(c.bottom)}"/>`
    : "";
  return `<a:graphic><a:graphicData uri="${picture}"><pic:pic xmlns:pic="${picture}"><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rel}"/>${crop}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${least(box.width)}" cy="${least(box.height)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
}
export function inlinePicture(box: Box, id: number, rel: string) {
  return `<w:drawing><wp:inline xmlns:wp="${wp}" xmlns:a="${main}" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${least(box.width)}" cy="${least(box.height)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${id}" name="Picture ${id}"/><wp:cNvGraphicFramePr/>${pictureGraphic(box, id, rel)}</wp:inline></w:drawing>`;
}
const touches = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  a.x + a.width > b.x &&
  a.y < b.y + b.height &&
  a.y + a.height > b.y;
/** Drops invisible white shapes and joins look-alike neighbours, so drawings stay light. */
export function tidy(paths: Path[], images: Box[], limit = 400) {
  const seen: Path[] = [];
  for (const p of paths) {
    if (
      p.fill === "#ffffff" &&
      !p.stroke &&
      !seen.some((o) => touches(o, p)) &&
      !images.some((o) => touches(o, p))
    )
      continue;
    const last = seen.at(-1);
    if (
      last &&
      paths.length > 30 &&
      !p.rect &&
      !last.rect &&
      last.fill === p.fill &&
      last.stroke === p.stroke &&
      Math.abs(last.weight - p.weight) < 0.01 &&
      last.dash === p.dash &&
      last.alpha === p.alpha &&
      last.data.length + p.data.length < 6000 &&
      !(p.fill && touches(last, p))
    ) {
      const x = Math.min(last.x, p.x),
        y = Math.min(last.y, p.y);
      seen[seen.length - 1] = {
        ...last,
        x,
        y,
        width: Math.max(last.x + last.width, p.x + p.width) - x,
        height: Math.max(last.y + last.height, p.y + p.height) - y,
        data: [...last.data, ...p.data],
      };
    } else seen.push(p);
  }
  return {
    shapes: seen.slice(0, limit),
    dropped: Math.max(0, seen.length - limit),
  };
}
