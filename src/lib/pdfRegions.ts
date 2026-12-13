import type { PDFPageProxy } from "pdfjs-dist";
import { StandardFonts, type PDFDocument } from "pdf-lib";
import { fontResource, showId, shows } from "@/engines/pdfRuns";
import { identify, type Face } from "@/engines/pdfFaces";
import type { Edit } from "@/engines/pdfEdit";

type Glyph = {
  originalCharCode: number;
  unicode: string;
  width: number;
  isSpace?: boolean;
  isInFont?: boolean;
};
const compact = (text: string) => text.normalize("NFKC").replace(/\s/g, "");
export async function regions(
  doc: PDFDocument,
  page: number,
  p: PDFPageProxy,
  api?: Pick<typeof import("pdfjs-dist"), "OPS">,
) {
  const { OPS } = api ?? (await import("pdfjs-dist"));
  const [text, ops, links] = await Promise.all([
    p.getTextContent(),
    p.getOperatorList(),
    p.getAnnotations().catch(() => []),
  ]);
  if (text.items.length > 20000) throw Error("Page has too many text items.");
  const raw = shows(doc, page);
  const matchable =
    raw.length === ops.fnArray.filter((n) => n === OPS.showText).length &&
    !ops.fnArray.some((n) => n === OPS.paintFormXObjectBegin);
  let state = {
    font: "",
    size: 0,
    color: "#000000",
    char: 0,
    word: 0,
    leading: 0,
    mode: 0,
    matrix: [1, 0, 0, 1, 0, 0],
  };
  const barriers: { x: number; top: number; bottom: number }[] = [];
  const stack: (typeof state)[] = [];
  const faces = new Map<string, Face>();
  const runs: {
    face: Face;
    style: typeof state;
    value: string;
    span?: { id: string; advance: number };
  }[] = [];
  for (const [i, op] of ops.fnArray.entries()) {
    const args = ops.argsArray[i] ?? [];
    switch (op) {
      case OPS.transform: {
        const [a, b, c, d, x, y] = state.matrix;
        const [u, v, w, h, left, bottom] = args;
        state.matrix = [
          a * u + c * v,
          b * u + d * v,
          a * w + c * h,
          b * w + d * h,
          a * left + c * bottom + x,
          b * left + d * bottom + y,
        ];
        break;
      }
      case OPS.constructPath: {
        if (
          args[2]?.length !== 4 ||
          barriers.length >= 1000 ||
          ![OPS.stroke, OPS.fill, OPS.eoFill].includes(args[0])
        )
          break;
        const [a, b, c, d, x, y] = state.matrix;
        const [x0, y0, x1, y1] = args[2];
        const left = a * x0 + c * y0 + x,
          right = a * x1 + c * y1 + x;
        const start = b * x0 + d * y0 + y,
          end = b * x1 + d * y1 + y;
        if (Math.abs(right - left) < 2 && Math.abs(end - start) > 5)
          barriers.push({
            x: Math.min(left, right),
            top: Math.max(start, end),
            bottom: Math.min(start, end),
          });
        break;
      }
      case OPS.save:
        stack.push({ ...state });
        break;
      case OPS.restore:
        state = stack.pop() ?? state;
        break;
      case OPS.setFont:
        state.font = args[0];
        state.size = args[1];
        break;
      case OPS.setCharSpacing:
        state.char = args[0];
        break;
      case OPS.setWordSpacing:
        state.word = args[0];
        break;
      case OPS.setLeading:
        state.leading = args[0];
        break;
      case OPS.setTextRenderingMode:
        state.mode = args[0];
        break;
      case OPS.setFillRGBColor:
        state.color = typeof args[0] === "string" ? args[0] : "#000000";
        break;
      case OPS.showText: {
        const operand = matchable ? raw[runs.length] : undefined;
        const res = operand?.resource ?? "";
        if (!faces.has(state.font)) {
          const hint = p.commonObjs.has(state.font)
            ? p.commonObjs.get(state.font)
            : {};
          const font = fontResource(doc, page, res);
          faces.set(
            state.font,
            identify(
              font,
              res,
              state.font,
              hint,
              text.styles[state.font]?.fontFamily ?? "",
            ),
          );
        }
        const face = faces.get(state.font)!;
        let value = "",
          advance = 0;
        for (const g of args[0] as (Glyph | number)[]) {
          if (typeof g === "number") {
            advance -= g;
            continue;
          }
          if (!g) continue;
          value += g.unicode;
          advance +=
            g.width +
            (1000 * (state.char + (g.isSpace ? state.word : 0))) / state.size;
          if (
            face.codeSize &&
            g.isInFont !== false &&
            g.unicode?.length === 1 &&
            g.originalCharCode >= 0 &&
            g.originalCharCode < 256 ** face.codeSize
          )
            face.codes.set(g.unicode, {
              hex: g.originalCharCode
                .toString(16)
                .padStart(face.codeSize * 2, "0"),
              width: g.width,
            });
        }
        runs.push({
          face,
          value: compact(value),
          style: { ...state },
          span:
            operand && state.mode === 0 && state.size > 0 && face.codeSize
              ? { id: showId(operand), advance }
              : undefined,
        });
        break;
      }
    }
  }
  const items: Edit[] = [];
  let cursor = 0;
  const lines = text.items.filter((t) => "str" in t && t.str.trim());
  const exactOrder =
    lines.map((t) => ("str" in t ? compact(t.str) : "")).join("") ===
    runs.map((r) => r.value).join("");
  let offset = 0;
  for (const line of lines) {
    if (!("str" in line) || !line.str.trim()) continue;
    const target = compact(line.str);
    while (cursor < runs.length && offset === runs[cursor].value.length) {
      cursor++;
      offset = 0;
    }
    const first = cursor;
    const group: typeof runs = [];
    if (exactOrder) {
      let left = target.length;
      while (left && cursor < runs.length) {
        const run = runs[cursor];
        const used = Math.min(left, run.value.length - offset);
        group.push(run);
        left -= used;
        offset += used;
        if (offset === run.value.length) {
          cursor++;
          offset = 0;
        }
      }
    }
    const r =
      group[0] ??
      runs.find((r) => r.face.fontId === line.fontName && r.value === target);
    const face =
      faces.get(line.fontName) ??
      identify(
        undefined,
        "",
        line.fontName,
        {},
        text.styles[line.fontName]?.fontFamily ?? "",
      );
    const [a, b, c, d, x, y] = line.transform,
      size = Math.hypot(c, d),
      wide = Math.hypot(a, b);
    if (
      line.width <= 0 ||
      size < 1 ||
      !wide ||
      a * d - b * c <= 0 ||
      Math.abs(a * c + b * d) > size * wide * 0.001 ||
      line.dir !== "ltr" ||
      r?.style.mode === 3
    )
      continue;
    const style = text.styles[line.fontName];
    const factor = size / (r?.style.size || size);
    const width = line.width / (p.userUnit || 1);
    const spans =
      group.length &&
      group.map((g) => g.value).join("") === target &&
      group.every(
        (g) =>
          g.span &&
          g.face === face &&
          g.style.color === r?.style.color &&
          g.style.size === r?.style.size &&
          g.style.char === r?.style.char &&
          g.style.word === r?.style.word,
      )
        ? group.map((g) => g.span!)
        : [];
    const link = links.find(
      (l) =>
        l.subtype === "Link" &&
        l.rect &&
        x >= l.rect[0] - 1 &&
        x <= l.rect[2] + 1 &&
        y >= l.rect[1] - 1 &&
        y <= l.rect[3] + 1,
    )?.rect as number[] | undefined;
    const ascent = style?.ascent ?? 0.8,
      descent = style?.descent ?? -0.2;
    const rotation = Math.atan2(b, a);
    if (!spans.length && rotation) continue;
    const cover = spans.length
      ? undefined
      : { x, y: y + size * descent, width, size: size * (ascent - descent) };
    items.push({
      key: "new-run-" + first + "-" + items.length,
      page,
      x,
      y,
      size,
      width,
      text: line.str,
      font: face.fallback,
      color: r?.style.color ?? "#000000",
      cover,
      typography: {
        face,
        spans,
        original: line.str,
        rotation,
        matrix: line.transform.slice(),
        direction: line.dir,
        ascent,
        descent,
        charSpacing: (r?.style.char ?? 0) * factor,
        wordSpacing: (r?.style.word ?? 0) * factor,
        scale: wide / size,
        lineHeight:
          Math.abs((r?.style.leading ?? 0) * factor) ||
          size * (ascent - descent),
        bounds: [x, y + descent * size, x + width, y + ascent * size],
        link,
      },
    });
  }
  if (!api)
    for (const t of items) {
      const end = t.x + t.width;
      if (
        end > p.view[0] + (p.view[2] - p.view[0]) * 0.64 &&
        items.some(
          (o) =>
            o !== t &&
            o.x + o.width < t.x &&
            Math.abs(o.y - t.y) < t.size * 0.55,
        ) &&
        (/^\d{4}\b|^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/i.test(
          t.text,
        ) ||
          items.some((o) => o !== t && Math.abs(o.x + o.width - end) < 1))
      )
        t.align = "right";
    }
  // Widget annotations are not part of the page text stream. Only enable
  // writable, single-line text inputs with an ordinary unrotated rectangle.
  if (!api)
    for (const [index, widget] of links.entries()) {
      if (
        widget.subtype !== "Widget" ||
        widget.fieldType !== "Tx" ||
        widget.readOnly ||
        widget.password ||
        widget.multiLine ||
        widget.rotation ||
        !widget.fieldName ||
        !widget.rect ||
        widget.rect.length !== 4
      )
        continue;
      const [left, bottom, right, top] = widget.rect;
      const height = top - bottom;
      if (height < 5 || right - left < 6) continue;
      const size = Math.min(
        height * 0.75,
        widget.defaultAppearanceData?.fontSize || 12,
      );
      items.push({
        key: "new-widget-" + index,
        page,
        x: left + 2,
        y: bottom + (height - size) / 2 + size * 0.18,
        width: right - left - 4,
        size,
        text: String(widget.fieldValue ?? ""),
        field: true,
        existingField: widget.fieldName,
        font: StandardFonts.Helvetica,
        color: "#000000",
      });
    }
  return {
    barriers,
    items,
    text,
    ops,
    links,
    faces,
    hasNative: lines.length > 0,
    image: ops.fnArray.some(
      (n) => n === OPS.paintImageXObject || n === OPS.paintInlineImageXObject,
    ),
  };
}
