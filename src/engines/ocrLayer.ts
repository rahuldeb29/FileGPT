import {
  PDFDocument,
  StandardFonts,
  beginText,
  endText,
  pushGraphicsState,
  popGraphicsState,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  TextRenderingMode,
} from "pdf-lib";
export interface OcrWord {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}
export function layerWriter(doc: PDFDocument) {
  const font = doc.embedStandardFont(StandardFonts.Helvetica);
  return (index: number, width: number, height: number, words: OcrWord[]) => {
    const page = doc.getPage(index);
    if (page.getRotation().angle !== 0)
      throw Error("Rotate scanned pages upright before OCR.");
    const box = page.getCropBox();
    const sx = box.width / width,
      sy = box.height / height;
    const name = page.node.newFontDictionary("OCR", font.ref);
    let count = 0;
    const ops = [
      pushGraphicsState(),
      beginText(),
      setTextRenderingMode(TextRenderingMode.Invisible),
      setFontAndSize(name, 1),
    ];
    for (const word of words) {
      const { x0, y0, x1, y1 } = word.bbox;
      if (x0 < 0 || y0 < 0 || x1 > width || y1 > height || x1 <= x0 || y1 <= y0)
        continue;
      const text = Array.from(word.text.trim())
        .filter((char) => font.getCharacterSet().includes(char.codePointAt(0)!))
        .join("");
      if (!text) continue;
      const w = font.widthOfTextAtSize(text, 1);
      if (!w) continue;
      const size = (y1 - y0) * sy;
      ops.push(
        setTextMatrix(
          ((x1 - x0) * sx) / w,
          0,
          0,
          size,
          box.x + x0 * sx,
          box.y + box.height - y1 * sy + size * 0.12,
        ),
        showText(font.encodeText(text)),
      );
      if (++count > 10000) throw Error("Page contains too many words.");
    }
    if (count) page.pushOperators(...ops, endText(), popGraphicsState());
    return count;
  };
}
