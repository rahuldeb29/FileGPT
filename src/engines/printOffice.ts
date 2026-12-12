import {
  PDFDocument,
  PDFPage,
  StandardFonts,
  rgb,
  concatTransformationMatrix,
  pushGraphicsState,
  popGraphicsState,
} from "pdf-lib";
import { getXml, readPkg, decodeXml, readRels, resolveTarget } from "./ooxml";
import { stem, type EngineInput, type Progress } from "./types";
import type { SheetPrint } from "@/core/docs/print";

function color(css?: string | null, fallback = "222222") {
  // Slide CSS uses #RRGGBBAA, while Excel stores AARRGGBB.
  if (css?.startsWith("#")) css = css.slice(1, 7);
  const value = css?.match(/([a-f0-9]{6})$/i)?.[1] ?? fallback;
  return rgb(
    ...(value.match(/../g)!.map((x) => parseInt(x, 16) / 255) as [
      number,
      number,
      number,
    ]),
  );
}
export async function printOffice(
  input: EngineInput,
  kind: string,
  settings: SheetPrint,
  progress: Progress,
) {
  const doc = await PDFDocument.create(),
    pkg = readPkg(input.bytes, input.name);
  const notes = new Set<string>([
    "Limited layout conversion. Check every page before sharing. Fonts and line breaks may differ from Microsoft Office.",
  ]);
  function page(w: number, h: number) {
    if (doc.getPageCount() >= 500)
      throw Error("Limit the export to 500 pages.");
    return doc.addPage([w, h]);
  }
  const fonts = Object.values(StandardFonts)
    .filter((f) => f !== "Symbol" && f !== "ZapfDingbats")
    .map((f) => doc.embedStandardFont(f));
  function text(
    p: PDFPage,
    str: string,
    x: number,
    top: number,
    width: number,
    size: number,
    style: {
      bold?: boolean;
      italic?: boolean;
      color?: string;
      name?: string;
      align?: string;
    } = {},
  ) {
    if (!str || width <= 0) return;
    const family = /times|cambria|georgia/i.test(style.name ?? "")
      ? "Times"
      : /courier|mono/i.test(style.name ?? "")
        ? "Courier"
        : "Helvetica";
    const font = fonts.find(
      (f) =>
        f.name.startsWith(family) &&
        f.name.includes("Bold") === !!style.bold &&
        /Italic|Oblique/.test(f.name) === !!style.italic,
    )!;
    const value = str.replace(/[\t\r\n]/g, " ");
    let w: number;
    try {
      w = font.widthOfTextAtSize(value, size);
    } catch {
      throw Error(
        "An unsupported character needs a native Office font. No PDF was exported.",
      );
    }
    if (w > width) {
      size *= width / w;
      w = width;
      notes.add("Some text was scaled to fit its box.");
    }
    const gap = width - w;
    p.drawText(value, {
      x:
        x +
        (/^(right|r)$/.test(style.align ?? "")
          ? gap
          : /^(center|ctr)$/.test(style.align ?? "")
            ? gap / 2
            : 0),
      y: p.getHeight() - top - size,
      size,
      font,
      color: color(style.color),
    });
  }
  async function picture(
    p: PDFPage,
    key: string,
    x: number,
    top: number,
    w: number,
    h: number,
  ) {
    const bytes = pkg.get(key);
    if (!bytes || ![137, 255].includes(bytes[0])) {
      notes.add("Unsupported picture formats were omitted.");
      return;
    }
    const img =
      bytes[0] === 137 ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    p.drawImage(img, { x, y: p.getHeight() - top - h, width: w, height: h });
  }
  if (kind === "pptx") {
    const { buildPptxPreview } = await import("./pptxPreview");
    const deck = buildPptxPreview(input.bytes, input.name),
      u = 12700,
      W = deck.width / u,
      H = deck.height / u;
    notes.add(
      "Simplified slides. Effects, charts, SmartArt, rotations and custom geometry may be missing or approximated. Hidden slides are included.",
    );
    for (const [i, slide] of deck.slides.entries()) {
      if (!slide.ok)
        throw Error("Slide " + (i + 1) + " could not be rendered.");
      progress(i / deck.slides.length, "Printing slide " + (i + 1));
      const p = page(W, H);
      p.drawRectangle({
        width: W,
        height: H,
        color: color(slide.background, "ffffff"),
      });
      if (slide.backgroundImage)
        await picture(p, slide.backgroundImage, 0, 0, W, H);
      for (const shape of slide.shapes) {
        const x = shape.x / u,
          t = shape.y / u,
          w = shape.w / u,
          h = shape.h / u,
          y = H - t - h;
        const angle = (-shape.rot * Math.PI) / 180;
        const cos = Math.cos(angle),
          sin = Math.sin(angle);
        const sx = shape.flipH ? -1 : 1,
          sy = shape.flipV ? -1 : 1;
        const cx = x + w / 2,
          cy = y + h / 2;
        p.pushOperators(
          pushGraphicsState(),
          concatTransformationMatrix(
            cos * sx,
            sin * sx,
            -sin * sy,
            cos * sy,
            cx - cos * sx * cx + sin * sy * cy,
            cy - sin * sx * cx - cos * sy * cy,
          ),
        );
        try {
          if (shape.t === "placeholder") {
            notes.add("Omitted " + shape.label + " on slide " + (i + 1));
            continue;
          }
          if (shape.t === "image") {
            await picture(p, shape.media, x, t, w, h);
            continue;
          }
          if (shape.t === "line") {
            p.drawLine({
              start: { x, y: t === 0 ? H : y + h },
              end: { x: x + w, y },
              thickness: shape.lineWidth / u,
              color: color(shape.color),
            });
            continue;
          }
          if (shape.t === "table") {
            let top = t;
            for (const row of shape.rows) {
              let left = x,
                col = 0;
              for (const cell of row.cells) {
                const span = Math.max(1, cell.span),
                  cw =
                    shape.cols
                      .slice(col, col + span)
                      .reduce((a, b) => a + b, 0) / u;
                p.drawRectangle({
                  x: left,
                  y: H - top - row.h / u,
                  width: cw,
                  height: row.h / u,
                  color: color(cell.fill, "ffffff"),
                  borderColor: color("cccccc"),
                  borderWidth: 0.5,
                });
                text(
                  p,
                  cell.paras
                    .flatMap((a) => a.runs.map((r) => r.text))
                    .join(" "),
                  left + 2,
                  top + 2,
                  cw - 4,
                  Math.min(12, (row.h / u) * 0.7),
                );
                left += cw;
                col += span;
              }
              top += row.h / u;
            }
            continue;
          }
          if (shape.fill || shape.line) {
            const style = {
              opacity:
                shape.fill?.length === 9
                  ? parseInt(shape.fill.slice(-2), 16) / 255
                  : 1,
              color: shape.fill ? color(shape.fill) : undefined,
              borderColor: shape.line ? color(shape.line) : undefined,
              borderWidth: shape.line ? shape.lineWidth / u : 0,
            };
            if (shape.paths?.length) {
              for (const path of shape.paths) {
                if (path.w <= 0 || path.h <= 0 || w <= 0 || h <= 0) continue;
                p.pushOperators(
                  pushGraphicsState(),
                  concatTransformationMatrix(
                    w / path.w,
                    0,
                    0,
                    h / path.h,
                    x,
                    y + h,
                  ),
                );
                p.drawSvgPath(path.d, {
                  ...style,
                  x: 0,
                  y: 0,
                  color: path.fill ? style.color : undefined,
                  borderWidth: (style.borderWidth * path.w) / w,
                });
                p.pushOperators(popGraphicsState());
              }
            } else if (shape.geom === "ellipse")
              p.drawEllipse({
                x: x + w / 2,
                y: y + h / 2,
                xScale: w / 2,
                yScale: h / 2,
                ...style,
              });
            else if (
              ["triangle", "rtTriangle", "diamond"].includes(shape.geom)
            ) {
              const outline =
                shape.geom === "diamond"
                  ? [w / 2, 0, w, h / 2, w / 2, h, 0, h / 2]
                  : [shape.geom === "triangle" ? w / 2 : 0, 0, w, h, 0, h];
              const d =
                outline
                  .map((n, i) => (i % 2 ? " " : i === 0 ? "M" : " L") + n)
                  .join("") + " Z";
              p.drawSvgPath(d, { x, y: y + h, ...style });
            } else p.drawRectangle({ x, y, width: w, height: h, ...style });
          }
          if (shape.image) await picture(p, shape.image, x, t, w, h);
          const sizes = shape.paras.map((a) =>
            Math.max(1, ...a.runs.map((r) => r.size)),
          );
          let top =
            t +
            shape.inset[1] / u +
            Math.max(0, h - sizes.reduce((a, b) => a + b * 1.12, 0)) *
              (shape.anchor === "ctr" ? 0.5 : shape.anchor === "b" ? 1 : 0);
          for (const [n, para] of shape.paras.entries()) {
            const r = para.runs[0];
            text(
              p,
              para.runs.map((r) => r.text).join(""),
              x + shape.inset[0] / u,
              top,
              w - (shape.inset[0] + shape.inset[2]) / u,
              sizes[n],
              { ...r, align: para.align },
            );
            top += sizes[n] * 1.12;
          }
        } finally {
          p.pushOperators(popGraphicsState());
        }
      }
    }
  } else if (kind === "xlsx") {
    const { loadWorkbook, plainValue } = await import("./sheet"),
      book = await loadWorkbook(input);
    const chosen = book.worksheets.filter((s) =>
      settings.sheet ? s.name === settings.sheet : s.state === "visible",
    );
    if (!chosen.length)
      throw Error("Choose an existing sheet by its exact name.");
    if (chosen.length !== book.worksheets.length)
      notes.add(
        "Included sheets only: " + chosen.map((s) => s.name).join(", "),
      );
    notes.add(
      "Hidden rows and columns within the print area are included. Formula results use saved values. Charts and conditional formatting are omitted.",
    );
    for (const sheet of chosen) {
      const [a, b] = settings.range
        ? settings.range
            .toUpperCase()
            .split(":")
            .map((s) => sheet.getCell(s))
        : [];
      const left = Number(a?.col ?? 1),
        right = Number(b?.col ?? sheet.columnCount),
        start = Number(a?.row ?? 1),
        end = Number(b?.row ?? sheet.rowCount);
      if (
        end < start ||
        right < left ||
        (end - start + 1) * (right - left + 1) > 150000
      )
        throw Error("Choose a populated print area up to 150,000 cells.");
      const [W, H] =
        settings.paper === "Letter" ? [612, 792] : [595.28, 841.89];
      const [w, h] = settings.orientation === "portrait" ? [W, H] : [H, W],
        m = settings.margin;
      const widths = Array.from({ length: right - left + 1 }, (_, i) =>
        Math.max(18, (sheet.getColumn(left + i).width || 12) * 5.5),
      );
      const height = (n: number) => Math.max(17, sheet.getRow(n).height || 18);
      const scale = Math.min(
        1,
        (w - 2 * m) / widths.reduce((a, b) => a + b, 0),
        settings.fit === "page"
          ? (h - 2 * m - 20) /
              Array.from({ length: end - start + 1 }, (_, i) =>
                height(start + i),
              ).reduce((a, b) => a + b, 0)
          : 1,
      );
      if (scale < 0.22)
        throw Error(
          "Print area is too large to read. Narrow the range or fit to width.",
        );
      let p = page(w, h),
        top = m + 18;
      const title = () =>
        text(p, sheet.name, m, m - 4, w - 2 * m, 10, { bold: true });
      title();
      function row(n: number) {
        const rh = height(n) * scale;
        let x = m;
        for (let col = left; col <= right; col++) {
          const cell = sheet.getCell(n, col),
            cw = widths[col - left] * scale;
          if (!cell.isMerged || cell.master === cell) {
            let total = cw;
            for (
              let k = col + 1;
              cell.isMerged &&
              k <= right &&
              sheet.getCell(n, k).master === cell;
              k++
            )
              total += widths[k - left] * scale;
            const fill =
              cell.fill?.type === "pattern"
                ? cell.fill.fgColor?.argb
                : undefined;
            p.drawRectangle({
              x,
              y: h - top - rh,
              width: total,
              height: rh,
              borderWidth: 0.35,
              borderColor: color("bfc5ce"),
              color: color(fill, "ffffff"),
            });
            if (cell.formula && cell.result === undefined)
              notes.add(
                "Formulas without saved values are printed as formulas.",
              );
            text(
              p,
              String(
                plainValue(cell.value) ??
                  (cell.formula ? "=" + cell.formula : ""),
              ),
              x + 2,
              top + 1,
              total - 4,
              Math.min(rh * 0.75, (cell.font?.size || 11) * scale),
              {
                ...cell.font,
                color: cell.font?.color?.argb,
                align: cell.alignment?.horizontal,
              },
            );
          }
          x += cw;
        }
        top += rh;
      }
      for (let n = start; n <= end; n++) {
        if (top + height(n) * scale > h - m && n > start) {
          p = page(w, h);
          title();
          top = m + 18;
          if (settings.repeat) row(start);
        }
        row(n);
      }
    }
  } else {
    const file = "word/document.xml",
      xml = getXml(pkg, file);
    if (!xml) throw Error("Missing document content.");
    const rels = readRels(pkg, file);
    const val = (s: string, k: string, d: number) =>
      Number(s.match(new RegExp("w:" + k + '="([0-9]+)"'))?.[1] ?? d * 20) / 20;
    const dim = xml.match(/<w:pgSz\b[^>]*>/)?.[0] ?? "",
      marg = xml.match(/<w:pgMar\b[^>]*>/)?.[0] ?? "";
    const W = val(dim, "w", 612),
      H = val(dim, "h", 792),
      x = val(marg, "left", 54),
      width = W - x - val(marg, "right", 54),
      top = val(marg, "top", 54),
      bottom = H - val(marg, "bottom", 54);
    if (width < 50 || bottom <= top + 30)
      throw Error("Unsupported page dimensions.");
    const content = (s: string) =>
      [...s.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)]
        .map((m) => decodeXml(m[1]))
        .join("");
    const extra = (k: string) =>
      content(getXml(pkg, "word/" + k + "1.xml") ?? "");
    const header = extra("header"),
      footer = extra("footer");
    function fresh() {
      const p = page(W, H);
      text(p, header, x, 14, width, 9);
      text(p, footer, x, H - 25, width, 9);
      return p;
    }
    let p = fresh(),
      y = top;
    function space(n: number) {
      if (y + n > bottom) {
        p = fresh();
        y = top;
      }
    }
    for (const [block] of xml.matchAll(
      /<w:tbl\b[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g,
    )) {
      if (block.startsWith("<w:tbl")) {
        for (const [row] of block.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)) {
          const cells = [...row.matchAll(/<w:tc\b[\s\S]*?<\/w:tc>/g)];
          space(20);
          const cw = width / cells.length;
          cells.forEach(([v], i) => {
            p.drawRectangle({
              x: x + i * cw,
              y: H - y - 20,
              width: cw,
              height: 20,
              borderColor: color("aaaaaa"),
              borderWidth: 0.5,
            });
            text(p, content(v), x + i * cw + 3, y + 3, cw - 6, 10);
          });
          y += 20;
        }
        continue;
      }
      if (/w:type="page"|<w:pageBreakBefore/.test(block)) {
        p = fresh();
        y = top;
      }
      const heading = /w:val="(?:Title|Heading)/.test(block);
      const size =
        Number(block.match(/<w:sz w:val="(\d+)"/)?.[1] ?? (heading ? 32 : 22)) /
        2;
      const style = {
        bold: heading || /<w:b[ />]/.test(block),
        italic: /<w:i[ />]/.test(block),
        name: block.match(/w:ascii="([^"]+)"/)?.[1],
        color: block.match(/<w:color w:val="(\w+)"/)?.[1],
        align: block.match(/<w:jc w:val="(\w+)"/)?.[1],
      };
      const lines = [""];
      for (const word of content(block).split(/\s+/)) {
        if ((lines.at(-1)!.length + word.length) * size * 0.54 > width)
          lines.push("");
        lines[lines.length - 1] += (lines.at(-1) ? " " : "") + word;
      }
      for (const line of lines) {
        space(size * 1.3);
        text(p, line, x, y, width, size, style);
        y += size * 1.3;
      }
      for (const m of block.matchAll(/r:embed="([^"]+)"/g)) {
        const rel = rels.find((r) => r.id === m[1]);
        if (!rel || rel.external) continue;
        const extent = block.match(/<wp:extent cx="(\d+)" cy="(\d+)"/);
        const w = Number(extent?.[1] ?? 1270000) / 12700,
          h = Number(extent?.[2] ?? 1270000) / 12700,
          k = Math.min(1, width / w, (bottom - top) / h);
        space(h * k);
        await picture(p, resolveTarget(file, rel.target), x, y, w * k, h * k);
        y += h * k;
      }
      y += 5;
    }
    notes.add(
      "One page style, paragraph-level formatting, basic tables and inline pictures. Complex sections, floating objects, lists and fields may differ.",
    );
  }
  const bytes = await doc.save();
  const verified = await PDFDocument.load(bytes);
  if (
    !verified.getPageCount() ||
    verified.getPageCount() !== doc.getPageCount()
  )
    throw Error("Page validation failed.");
  return {
    outputs: [
      { name: stem(input.name) + ".pdf", bytes, mime: "application/pdf" },
    ],
    notes: [...notes],
    facts: { Pages: doc.getPageCount() },
  };
}
