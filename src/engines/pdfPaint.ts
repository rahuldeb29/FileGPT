import {
  PDFDocument,
  PDFPage,
  PDFName,
  PDFHexString,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  beginText,
  endText,
  pushGraphicsState,
  popGraphicsState,
  setFontAndSize,
  setCharacterSpacing,
  setWordSpacing,
  setCharacterSqueeze,
  setTextMatrix,
  setFillingRgbColor,
  showText,
  rgb,
  type PDFFont,
} from "pdf-lib";
import { parseFont, resolveFace } from "./pdfFaces";
import type { Edit } from "./pdfEdit";

export function painter(doc: PDFDocument) {
  const embedded = new Map<Uint8Array, PDFFont>();
  return async function paint(page: PDFPage, c: Edit) {
    const t = c.typography,
      chars = [...c.text];
    const face = t?.face.fallback === c.font ? t?.face : undefined;
    const scale = t?.scale ?? 1,
      angle = t?.rotation ?? 0;
    const tc = t?.charSpacing ?? 0,
      tw = t?.wordSpacing ?? 0;
    const resolved = await resolveFace(face, c.font, c.text);
    const reuse =
      face &&
      face.resource &&
      !resolved.data &&
      chars.every((ch) => face.codes.has(ch));
    let key: PDFName,
      hex: string,
      width = 0;
    const adjustments = new Map<number, number>();
    let codes: number;
    if (reuse && face) {
      key = PDFName.of(face.resource);
      hex = chars.map((ch) => face.codes.get(ch)!.hex).join("");
      codes = face.codeSize * 2;
      width = chars.reduce(
        (sum, ch) => sum + (face.codes.get(ch)!.width * c.size) / 1000,
        0,
      );
    } else {
      let font: PDFFont;
      if (resolved.data) {
        const data = resolved.data;
        let cached = embedded.get(data);
        if (!cached) {
          doc.registerFontkit((await import("@pdf-lib/fontkit")).default);
          cached = await doc.embedFont(data, {
            subset: true,
            features: { liga: false, clig: false },
          });
          embedded.set(data, cached);
        }
        font = cached;
        codes = 4;
        const metrics = await parseFont(data);
        const run = metrics.layout(c.text, { liga: false, clig: false });
        if (run.glyphs.some((g) => g.id === 0))
          throw Error("The chosen font is missing a replacement glyph.");
        for (const [i, g] of run.glyphs.entries()) {
          const kern =
            ((g.advanceWidth - run.positions[i].xAdvance) * 1000) /
            metrics.unitsPerEm;
          if (kern) adjustments.set(i, kern);
          width += (run.positions[i].xAdvance * c.size) / metrics.unitsPerEm;
        }
      } else {
        font = doc.embedStandardFont(c.font);
        codes = 2;
        // PDF Tj uses nominal advances. Apply pair kerning explicitly below.
        for (const ch of chars) width += font.widthOfTextAtSize(ch, c.size);
      }
      key = page.node.newFontDictionary(font.name, font.ref);
      hex = font.encodeText(c.text).asString();
    }
    if (codes === 4 && tw)
      chars.forEach((ch, i) => {
        if (ch === " ")
          adjustments.set(i, (adjustments.get(i) ?? 0) - (tw * 1000) / c.size);
      });
    width =
      scale *
      (width +
        tc * (hex.length / codes) +
        tw * chars.filter((ch) => ch === " ").length);
    if (!Number.isFinite(width) || width < 0)
      throw Error("Invalid replacement metrics.");
    const limit = c.room ?? c.width;
    if (width > limit + 0.25)
      throw Error(
        "Replacement needs " +
          Math.ceil(width) +
          " pt but only " +
          Math.floor(limit) +
          " pt is free. Shorten it or reduce Size in Properties.",
      );
    const box =
      c.align === "right" || c.align === "center"
        ? c.width
        : Math.max(c.width, width);
    const shift =
      (box - width) *
      (c.align === "right" ? 1 : c.align === "center" ? 0.5 : 0);
    const cos = Math.cos(angle),
      sin = Math.sin(angle),
      x = c.x + shift * cos,
      y = c.y + shift * sin;
    const bounds = page.getCropBox();
    for (const dx of [0, width])
      for (const dy of [0, c.size * 0.75]) {
        const u = x + dx * cos - dy * sin,
          v = y + dx * sin + dy * cos;
        if (
          u < bounds.x - 0.25 ||
          u > bounds.x + bounds.width + 0.25 ||
          v < bounds.y - 0.25 ||
          v > bounds.y + bounds.height + 0.25
        )
          throw Error("Move the text inside the page.");
      }
    const [r, g, b] = c.color
      .slice(1)
      .match(/../g)!
      .map((v) => parseInt(v, 16) / 255);
    let show = showText(PDFHexString.of(hex));
    if (adjustments.size) {
      const array = doc.context.obj([]);
      let start = 0;
      for (let pos = codes; pos <= hex.length; pos += codes) {
        const k = adjustments.get(pos / codes - 1);
        if (k) {
          array.push(PDFHexString.of(hex.slice(start, pos)));
          array.push(PDFNumber.of(k));
          start = pos;
        }
      }
      if (start < hex.length) array.push(PDFHexString.of(hex.slice(start)));
      show = PDFOperator.of(PDFOperatorNames.ShowTextAdjusted, [array]);
    }
    page.pushOperators(
      pushGraphicsState(),
      beginText(),
      setFillingRgbColor(r, g, b),
      setFontAndSize(key, c.size),
      setCharacterSpacing(tc),
      setWordSpacing(codes === 2 ? tw : 0),
      setCharacterSqueeze(scale * 100),
      setTextMatrix(cos, sin, -sin, cos, x, y),
      show,
      endText(),
      popGraphicsState(),
    );
    if (c.underline)
      page.drawLine({
        start: { x: x + sin * 2, y: y - cos * 2 },
        end: { x: x + width * cos + sin * 2, y: y + width * sin - cos * 2 },
        thickness: c.size / 20,
        color: rgb(r, g, b),
      });
    return {
      width: box,
      approx: !reuse && resolved.approx,
      label: reuse ? face?.name : resolved.label,
    };
  };
}
