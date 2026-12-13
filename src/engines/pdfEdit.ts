import { eraseShows } from "./pdfRuns";
import { painter } from "./pdfPaint";
import type { Typography } from "./pdfFaces";
import {
  PDFArray,
  PDFDocument,
  PDFDict,
  PDFName,
  PDFRawStream,
  PDFRef,
  StandardFonts,
  decodePDFRawStream,
  rgb,
} from "pdf-lib";
import { z } from "zod";

const fonts = Object.values(StandardFonts).filter(
  (f) => f !== "Symbol" && f !== "ZapfDingbats",
);
export const editSchema = z.object({
  typography: z.custom<Typography>().optional(),
  field: z.boolean().optional(),
  existingField: z.string().min(1).max(512).optional(),
  graphic: z.enum(["Rectangle", "Highlight", "Image", "Signature"]).optional(),
  image: z.instanceof(Uint8Array).optional(),
  cover: z
    .object({
      x: z.number(),
      y: z.number(),
      width: z.number().positive(),
      size: z.number().positive(),
    })
    .optional(),
  room: z.number().optional(),
  confidence: z.number().optional(),
  paper: z
    .string()
    .regex(/^#[a-f0-9]{6}$/i)
    .optional(),
  page: z.number().int().nonnegative(),
  key: z.string().max(80),
  text: z.string().max(2000),
  x: z.number().finite(),
  y: z.number().finite(),
  size: z.number().min(1).max(500),
  width: z.number().positive(),
  font: z.enum(fonts),
  color: z.string().regex(/^#[a-f0-9]{6}$/i),
  underline: z.boolean().optional(),
  align: z.enum(["left", "center", "right"]).optional(),
});
export type Edit = z.infer<typeof editSchema>;
const names = (s: string) => PDFName.of(s);
const n = "(-?\\d+(?:\\.\\d+)?)";
// Only isolated, untransformed single-line text objects with explicit WinAnsi fonts.
// Reject streams with inline images or literal strings, whose contents could imitate operators.
const block = new RegExp(
  "^q\\s+BT\\s+" +
    n +
    " " +
    n +
    " " +
    n +
    " rg\\s+/([a-zA-Z0-9_-]+) " +
    n +
    " Tf\\s+(?:[\\d.]+ TL\\s+)?1 0 0 1 " +
    n +
    " " +
    n +
    " Tm\\s+<([a-fA-F0-9]+)> Tj\\s+(?:T\\*\\s+)?ET\\s+Q\\s*$",
  "gm",
);
function streams(doc: PDFDocument, page: number) {
  const p = doc.getPage(page);
  if (
    p.getRotation().angle ||
    p.getCropBox().x ||
    p.getCropBox().y ||
    p.getSize().height !== p.getCropBox().height
  )
    return [];
  const contents = p.node.get(names("Contents"));
  const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
  return refs.flatMap((ref) => {
    if (!(ref instanceof PDFRef)) return [];
    const raw = doc.context.lookup(ref);
    if (!(raw instanceof PDFRawStream)) return [];
    const filter = raw.dict.get(names("Filter"));
    if (filter && filter.toString() !== "/FlateDecode") return [];
    const bytes = decodePDFRawStream(raw).decode();
    if (bytes.length > 4000000 || bytes.some((b) => b > 127)) return [];
    const source = new TextDecoder().decode(bytes);
    if (/\(|%|\bBI\b/.test(source)) return [];
    const matches = Array.from(source.matchAll(block));
    return [{ ref, source, matches }];
  });
}
export function editable(doc: PDFDocument, page: number) {
  const p = doc.getPage(page);
  const resources = p.node.Resources()?.lookupMaybe(names("Font"), PDFDict);
  const entries: Edit[] = [];
  for (const { ref, matches } of streams(doc, page)) {
    for (const m of matches) {
      const dict = resources?.lookupMaybe(names(m[4]), PDFDict);
      const font = fonts.find(
        (f) => "/" + f === dict?.get(names("BaseFont"))?.toString(),
      );
      if (
        !font ||
        dict?.get(names("Encoding"))?.toString() !== "/WinAnsiEncoding" ||
        dict?.get(names("Subtype"))?.toString() !== "/Type1" ||
        dict?.has(names("FontDescriptor")) ||
        m[8].length % 2
      )
        continue;
      const text = m[8]
        .match(/../g)!
        .map((v) => {
          const b = parseInt(v, 16);
          return String.fromCharCode(
            b >= 128 && b < 160
              ? [
                  8364, 65533, 8218, 402, 8222, 8230, 8224, 8225, 710, 8240,
                  352, 8249, 338, 65533, 381, 65533, 65533, 8216, 8217, 8220,
                  8221, 8226, 8211, 8212, 732, 8482, 353, 8250, 339, 65533, 382,
                  376,
                ][b - 128]
              : b,
          );
        })
        .join("");
      const color =
        "#" +
        m
          .slice(1, 4)
          .map((v) =>
            Math.round(+v * 255)
              .toString(16)
              .padStart(2, "0"),
          )
          .join("");
      if (text.includes("\uFFFD")) continue;
      const size = +m[5];
      const width = doc.embedStandardFont(font).widthOfTextAtSize(text, size);
      entries.push({
        page,
        key: ref.objectNumber + "-" + m.index,
        text,
        x: +m[6],
        y: +m[7],
        size,
        font,
        color,
        width,
      });
    }
  }
  return entries;
}
export async function editPdf(
  original: Uint8Array,
  changes: Edit[],
  metrics = new Map<
    string,
    { width: number; approx: boolean; label?: string }
  >(),
) {
  const doc = await PDFDocument.load(original, { updateMetadata: false });
  const paint = painter(doc);
  for (const index of new Set(changes.map((c) => c.page))) {
    const page = doc.getPage(index);
    const list = changes.filter((c) => c.page === index);
    const entries = editable(doc, index);
    eraseShows(
      doc,
      index,
      list.flatMap((c) => c.typography?.spans ?? []),
    );
    for (const { ref, source, matches } of streams(doc, index)) {
      let result = source;
      for (const match of matches.reverse()) {
        const key = ref.objectNumber + "-" + match.index;
        if (!list.some((c) => c.key === key)) continue;
        for (const other of doc.getPages()) {
          const value = other.node.get(names("Contents"));
          if (
            other !== page &&
            (value === ref ||
              (value instanceof PDFArray && value.asArray().includes(ref)))
          )
            throw Error("Shared page content cannot be edited.");
        }
        result =
          result.slice(0, match.index) +
          "\n" +
          result.slice(match.index! + match[0].length);
      }
      if (result !== source)
        doc.context.assign(ref, doc.context.flateStream(result));
    }
    for (const change of list) {
      const c = editSchema.parse(change);
      if (!c.key.startsWith("new-") && !entries.some((e) => e.key === c.key))
        throw Error("Unsupported text object.");
      if (c.field) {
        if (c.existingField) {
          const field = doc.getForm().getTextField(c.existingField);
          if (field.isReadOnly() || field.isPassword() || field.isMultiline())
            throw Error("This field is not supported.");
          const limit = field.getMaxLength();
          if (limit && c.text.length > limit)
            throw Error("Use at most " + limit + " characters in this field.");
          field.setText(c.text);
          continue;
        }
        const field = doc.getForm().createTextField(c.key);
        field.setText(c.text);
        field.addToPage(page, {
          x: c.x,
          y: c.y - 3,
          width: c.width,
          height: c.size + 7,
          borderWidth: 0.6,
          borderColor: rgb(0.45, 0.45, 0.45),
        });
        field.setFontSize(c.size);
        continue;
      }
      if (c.cover) {
        const box = c.cover;
        page.drawRectangle({
          x: box.x,
          y: c.paper ? box.y : box.y - box.size * 0.22,
          width: box.width,
          height: box.size * (c.paper ? 1 : 1.2),
          color: c.paper
            ? rgb(
                ...(c.paper
                  .slice(1)
                  .match(/../g)!
                  .map((n) => parseInt(n, 16) / 255) as [
                  number,
                  number,
                  number,
                ]),
              )
            : rgb(1, 1, 1),
        });
      }
      if (c.graphic) {
        const box = { x: c.x, y: c.y, width: c.width, height: c.size };
        if (
          c.x < 0 ||
          c.y < 0 ||
          c.x + c.width > page.getWidth() ||
          c.y + c.size > page.getHeight()
        )
          throw Error("Move the object inside the page.");
        if (c.graphic === "Image" || c.graphic === "Signature") {
          if (!c.image) throw Error("Choose a PNG or JPEG.");
          const img =
            c.image[0] === 137
              ? await doc.embedPng(c.image)
              : await doc.embedJpg(c.image);
          page.drawImage(img, box);
        } else if (c.graphic === "Highlight")
          page.drawRectangle({ ...box, color: rgb(1, 0.85, 0), opacity: 0.35 });
        else
          page.drawRectangle({
            ...box,
            borderWidth: 2,
            borderColor: rgb(
              ...([1, 3, 5].map(
                (n) => parseInt(c.color.slice(n, n + 2), 16) / 255,
              ) as [number, number, number]),
            ),
          });
        continue;
      }
      if (!c.text) continue;
      metrics.set(c.page + ":" + c.key, await paint(page, c));
    }
  }
  return doc.save();
}
