import { advance, familyName } from "./wordMetrics";
import { ruleShape } from "./wordObjects";
import { encodeXml } from "./ooxml";

import type { Picture } from "./wordScan";
import {
  twips,
  type LayoutPage,
  type Paragraph,
  type Table,
} from "./wordLayout";
const clean = (s: string) =>
  encodeXml(s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""));
const bullet = /^\s*[\u2022\u25cf\u25aa-](?:\s+|$)/;
export const spacer = (points: number) =>
  '<w:p><w:pPr><w:widowControl w:val="0"/><w:spacing w:before="0" w:after="0" w:line="' +
  Math.max(1, twips(points)) +
  '" w:lineRule="exact"/></w:pPr></w:p>';
export function sectionOf(
  width: number,
  height: number,
  margin: number,
  top: number,
  references: string,
  right = margin,
  bottom = 6,
) {
  return (
    "<w:sectPr>" +
    references +
    '<w:pgSz w:w="' +
    twips(width) +
    '" w:h="' +
    twips(height) +
    '"' +
    (width > height ? ' w:orient="landscape"' : "") +
    '/><w:pgMar w:top="' +
    twips(top) +
    '" w:right="' +
    twips(right) +
    '" w:bottom="' +
    twips(bottom) +
    '" w:left="' +
    twips(margin) +
    '" w:header="160" w:footer="160" w:gutter="0"/></w:sectPr>'
  );
}
export function writePage(
  page: LayoutPage,
  flow: boolean,
  rels: string[],
  image: (p: Picture, w: number, h: number, left?: number) => string,
  warn: (message: string) => void,
) {
  const { width, height, margin, blocks } = page;
  const available = width - margin - (page.right ?? margin);
  const top = Math.max(
    0,
    Math.floor(Math.min(blocks[0]?.y ?? 12, height * 0.2) - 3),
  );
  let cursor = top,
    xml = "";
  const drawings: string[] = [];
  if (!flow)
    page.rules?.forEach((b, i) =>
      drawings.push(ruleShape(b, 1000 + page.page * 1000 + i)),
    );
  function paragraph(
    p: Paragraph,
    space: number,
    boxWidth: number,
    cell = false,
    limit = Infinity,
    frame = false,
    cellIndent = 0,
  ) {
    const { lines, align } = p,
      first = lines[0].runs[0];
    const scan = first.confidence !== undefined;
    // Printed numbering can resume, restart or skip values across pages.
    // Keep those labels literal, and never convert a table value into a list.
    const marker = first.text.match(bullet)?.[0];
    const numbered =
      !cell &&
      marker &&
      (first.text.length > marker.length || lines[0].runs.length > 1)
        ? marker
        : "";
    const inset = frame ? 0 : margin;
    const right =
      cell || frame || flow || numbered
        ? 0
        : Math.max(
            0,
            boxWidth - (p.x - inset + p.width) - (align === "left" ? 10 : 2),
          );
    const indent =
      cell ||
      frame ||
      numbered ||
      (flow && (align === "center" || align === "right"))
        ? cellIndent
        : Math.max(0, (lines[1]?.x ?? p.x) - margin);
    const firstLine =
      cell ||
      numbered ||
      frame ||
      (flow && (align === "center" || align === "right"))
        ? 0
        : lines[0].x - margin - indent;
    const pitch = flow
      ? Math.max(p.size * 1.16, p.pitch)
      : Math.min(Math.max(4, limit), Math.max(4, p.pitch));
    const size =
      cell && !flow ? Math.min(p.size, Math.floor(pitch * 2) / 2) : p.size;
    // Multiple labels on a single line need separate stops. Reusing the
    // last right stop sends the second tab to the next line in Word.
    const tabs = new Map<number, string>();
    if (!cell)
      for (const line of lines) {
        if (line.runs.length > 4) continue;
        line.runs.forEach((r, i, a) => {
          if (
            !i ||
            r.x <= width * 0.5 ||
            r.x - a[i - 1].x - a[i - 1].width <= r.size * 2
          )
            return;
          const last = i === a.length - 1;
          const pos = Math.min(
            boxWidth - right - 0.5,
            r.x + (last ? r.width : 0) - (frame ? p.x : margin),
          );
          if (pos > 0) tabs.set(twips(pos), last ? "right" : "left");
        });
      }
    const props =
      (p.kind === "heading" && !cell
        ? '<w:pStyle w:val="Heading' + (p.size > 16 ? 1 : 2) + '"/>'
        : "") +
      '<w:keepNext w:val="0"/><w:keepLines w:val="0"/><w:pageBreakBefore w:val="0"/>' +
      (frame
        ? '<w:framePr w:wrap="none" w:hAnchor="page" w:vAnchor="page" w:anchorLock="1" w:w="' +
          twips(boxWidth) +
          '" w:x="' +
          twips(p.x) +
          '" w:y="' +
          twips(
            Math.max(
              0,
              lines[0].baseline - pitch * 0.81 + (page.correction ?? 0),
            ),
          ) +
          '" w:hSpace="0" w:vSpace="0"/>'
        : "") +
      '<w:widowControl w:val="0"/>' +
      (numbered
        ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
        : "") +
      (!cell && lines.some((l) => l.runs.some((r) => r.divider))
        ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="auto"/></w:pBdr>'
        : "") +
      (tabs.size
        ? "<w:tabs>" +
          [...tabs]
            .sort(([a], [b]) => a - b)
            .map(
              ([pos, align]) =>
                '<w:tab w:val="' + align + '" w:pos="' + pos + '"/>',
            )
            .join("") +
          "</w:tabs>"
        : "") +
      '<w:suppressAutoHyphens/><w:snapToGrid w:val="0"/><w:spacing w:before="' +
      twips(space) +
      '" w:after="0" w:line="' +
      twips(pitch) +
      '" w:lineRule="' +
      (flow ? "atLeast" : "exact") +
      '"/>' +
      (numbered
        ? ""
        : '<w:ind w:left="' +
          twips(indent) +
          '" w:right="' +
          twips(right) +
          '" ' +
          (firstLine < 0 ? "w:hanging" : "w:firstLine") +
          '="' +
          twips(Math.abs(firstLine)) +
          '"/>') +
      '<w:jc w:val="' +
      (frame ? "left" : align) +
      '"/>';
    const content = lines
      .map((l, j) =>
        l.runs
          .map((r, i) => {
            const prev = l.runs[i - 1],
              gap = prev ? r.x - prev.x - prev.width : 0;
            const tab =
              !cell &&
              gap > r.size * 2 &&
              r.x > width * 0.5 &&
              l.runs.length <= 4;
            const space =
              prev &&
              !tab &&
              (scan || gap > r.size * 0.13) &&
              !/^[,.;:!?%)\]}]/.test(r.text) &&
              !/[(\[{]$/.test(prev.text) &&
              !/\s$/.test(prev.text) &&
              !/^\s/.test(r.text);
            const font = clean(familyName(r.family));
            const text = clean(
              !i && !j && numbered ? r.text.slice(numbered.length) : r.text,
            );
            const pt =
              Math.round(2 * Math.max(2, Math.min(200, scan ? size : r.size))) /
              2;
            const baselineScale = r.scale ?? 1;
            const natural = advance(r, pt) + (r.spacing ?? 0) * r.text.length;
            const lineRoom = boxWidth - indent - right - (j ? 0 : firstLine);
            // Reserve room for Word's whole-percent scaling, kerning and
            // half-point font rounding on lines that meet a column edge.
            const fit = Math.min(
              1,
              ((lineRoom - 0.8) *
                ((scan ? 0.953 : 0.978) -
                  (cell ? 0 : (page.fitReserve ?? 0)))) /
                Math.max(1, l.width),
            );
            const ratio = (r.width / Math.max(0.1, natural)) * fit;
            const stretch =
              flow || numbered || r.text.length < 2
                ? baselineScale
                : Math.min(
                    1.35 * baselineScale,
                    Math.max(0.68 * baselineScale, ratio),
                  );
            if (
              !flow &&
              !numbered &&
              ratio < 0.67 * baselineScale &&
              r.text.length > 3
            )
              warn(
                "Check compressed or wrapped text on page " +
                  (page.page + 1) +
                  ".",
              );
            const shift = Math.round((l.baseline - r.y) * 2);
            const run =
              '<w:r><w:rPr><w:rFonts w:ascii="' +
              font +
              '" w:hAnsi="' +
              font +
              '"/>' +
              (r.bold ? "<w:b/>" : "") +
              (r.italic ? "<w:i/>" : "") +
              (/^#[a-f0-9]{6}$/i.test(r.color ?? "")
                ? '<w:color w:val="' + r.color!.slice(1) + '"/>'
                : "") +
              (r.spacing
                ? '<w:spacing w:val="' + twips(r.spacing) + '"/>'
                : "") +
              (Math.abs(stretch - 1) > 0.006
                ? '<w:w w:val="' +
                  Math.max(1, Math.min(600, Math.round(100 * stretch))) +
                  '"/>'
                : "") +
              (!scan && Math.abs(shift) > 1 && Math.abs(shift) < pt
                ? '<w:position w:val="' + shift + '"/>'
                : "") +
              '<w:sz w:val="' +
              Math.round(pt * 2) +
              '"/>' +
              (r.url || r.underline ? '<w:u w:val="single"/>' : "") +
              "</w:rPr>" +
              (tab ? "<w:tab/>" : "") +
              '<w:t xml:space="preserve">' +
              (space ? " " : "") +
              text +
              "</w:t></w:r>";
            if (!r.url) return run;
            const id = "link" + rels.length;
            rels.push(
              '<Relationship Id="' +
                id +
                '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="' +
                clean(r.url) +
                '" TargetMode="External"/>',
            );
            return '<w:hyperlink r:id="' + id + '">' + run + "</w:hyperlink>";
          })
          .join(""),
      )
      .join(
        flow
          ? '<w:r><w:t xml:space="preserve"> </w:t></w:r>'
          : "<w:r><w:br/></w:r>",
      );
    return {
      xml: "<w:p><w:pPr>" + props + "</w:pPr>" + content + "</w:p>",
      height: pitch * lines.length + space,
    };
  }
  function table(t: Table) {
    const { x, y } = t.grid;
    const border = t.border
      ? "<w:tblBorders>" +
        ["top", "left", "bottom", "right", "insideH", "insideV"]
          .map((k) => "<w:" + k + ' w:val="single" w:sz="4" w:color="555555"/>')
          .join("") +
        "</w:tblBorders>"
      : "";
    let result =
      '<w:tbl><w:tblPr><w:tblW w:type="dxa" w:w="' +
      twips(t.width) +
      '"/><w:tblInd w:type="dxa" w:w="' +
      twips(Math.max(0, t.x - margin)) +
      '"/>' +
      border +
      '<w:tblLayout w:type="fixed"/><w:tblCellMar>' +
      ["top", "left", "bottom", "right"]
        .map(
          (k) =>
            "<w:" +
            k +
            ' w:w="' +
            (["left", "right"].includes(k) ? 36 : 0) +
            '" w:type="dxa"/>',
        )
        .join("") +
      "</w:tblCellMar></w:tblPr><w:tblGrid>" +
      x
        .slice(1)
        .map((v, j) => '<w:gridCol w:w="' + twips(v - x[j]) + '"/>')
        .join("") +
      "</w:tblGrid>";
    for (let i = 0; i < y.length - 1; i++) {
      result +=
        '<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="' +
        twips(y[i + 1] - y[i]) +
        '" w:hRule="' +
        (flow || !t.border || cellsWithTextAndImage(t, i)
          ? "atLeast"
          : "exact") +
        '"/>' +
        (i === 0 && t.border ? "<w:tblHeader/>" : "") +
        "</w:trPr>";
      const cells = t.cells
        .filter((c) => c.row <= i && c.row + c.rows > i)
        .sort((a, b) => a.col - b.col);
      for (const c of cells) {
        const continued = c.row < i;
        const span =
          (c.cols > 1 ? '<w:gridSpan w:val="' + c.cols + '"/>' : "") +
          (c.rows > 1
            ? '<w:vMerge w:val="' + (continued ? "continue" : "restart") + '"/>'
            : "");
        const count = c.paragraphs.reduce((n, p) => n + p.lines.length, 0);
        const fit = (c.height - 1.5) / Math.max(1, count);
        const native =
          !flow &&
          t.border &&
          count > 0 &&
          !c.picture &&
          c.paragraphs.every(
            (p) => p.lines[0].runs[0].confidence === undefined,
          );
        const left = native
          ? Math.max(0, Math.min(...c.paragraphs.map((p) => p.x - c.x)))
          : 2;
        let content = "";
        if (!continued) {
          if (c.picture)
            content += image(
              c.picture,
              Math.max(1, c.width - 5),
              Math.max(1, c.height - 6),
            );
          content += c.paragraphs
            .map(
              (p) =>
                paragraph(
                  native ? { ...p, align: "left" } : p,
                  0,
                  c.width - 4,
                  true,
                  fit,
                  false,
                  Math.max(0, left - 2),
                ).xml,
            )
            .join("");
        }
        result +=
          '<w:tc><w:tcPr><w:tcW w:w="' +
          twips(c.width) +
          '" w:type="dxa"/>' +
          span +
          '<w:vAlign w:val="' +
          (t.border ? "center" : "top") +
          '"/></w:tcPr>' +
          (content || spacer(0.5)) +
          "</w:tc>";
      }
      result += "</w:tr>";
    }
    return result + "</w:tbl>";
  }
  for (const b of blocks) {
    if (b.kind === "table") {
      const gap = flow ? 3 : Math.max(0, b.y - cursor);
      if (gap > 0.2) xml += spacer(gap);
      xml += table(b);
      cursor += b.height + gap;
    } else if (b.kind === "picture") {
      if (!flow) {
        drawings.push(image(b.picture, b.width, b.height, b.x));
        continue;
      }
      const gap = 2;
      if (gap > 0.2) xml += spacer(gap);
      xml += image(
        b.picture,
        Math.min(b.width, available),
        b.height,
        Math.max(0, Math.min(available - b.width, b.x - margin)),
      );
      cursor += gap + b.height;
    } else {
      const target =
        b.lines[0].baseline - b.pitch * 0.81 + (page.correction ?? 0);
      if (
        !flow &&
        b.x >= 0 &&
        !b.lines[0].runs[0].divider &&
        b.kind !== "list" &&
        (target < cursor - 3 ||
          b.x > width * 0.55 ||
          b.y + b.height > height - 8) &&
        b.width < width - b.x + 1
      ) {
        xml += paragraph(
          b,
          0,
          Math.min(width - b.x, b.width + 5),
          false,
          Infinity,
          true,
        ).xml;
        continue;
      }
      const gap = flow
        ? Math.min(5, Math.max(0, b.y - cursor))
        : Math.max(0, target - cursor);
      if (gap > 0 && !flow) xml += spacer(gap);
      const result = paragraph(b, flow ? gap : 0, available);
      xml += result.xml;
      cursor += result.height + (flow ? 0 : gap);
    }
  }
  if (!flow && cursor > height - 8)
    warn(
      "Content may extend past page " +
        (page.page + 1) +
        ". Check pagination in Word.",
    );
  if (drawings.length)
    xml =
      spacer(0.05).replace("</w:p>", () => drawings.join("") + "</w:p>") + xml;
  return { xml, top };
}

function cellsWithTextAndImage(t: Table, row: number) {
  return t.cells.some((c) => c.row === row && c.picture && c.paragraphs.length);
}
