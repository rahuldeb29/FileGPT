import { expect, test } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import { pdfCase } from "../pdfCases";
import { pdfWord } from "@/engines/pdfWord";
import { getXml, readPkg } from "@/engines/ooxml";
import { paintResource } from "@/engines/wordImage";
import type { Factory } from "@/engines/wordScan";
import { auditGeometry } from "@/engines/wordAudit";
import { reconstruct } from "@/engines/wordLayout";
import { sectionOf, writePage } from "@/engines/wordWriter";
import { advance, familyName } from "@/engines/wordMetrics";
import { emu } from "@/engines/wordObjects";

test("a short final line retains the left edge of its paragraph", () => {
  const p = reconstruct(0, 600, 800, [
    {
      x: 50,
      y: 24,
      width: 500,
      text: "A wider title",
      family: "Times",
      size: 16,
    },
    {
      x: 92,
      y: 80,
      width: 416,
      text: "A long line",
      family: "Times",
      size: 12,
    },
    { x: 92, y: 96, width: 85, text: "and a tail", family: "Times", size: 12 },
  ]);
  expect(p.blocks).toHaveLength(2);
  expect(p.blocks[1]).toMatchObject({ align: "left" });
});

test("native form uses real grid cells, media, page coordinates and a background fill", async () => {
  const api = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const bytes = await pdfCase("form");
  const doc = await api.getDocument({ data: bytes.slice(), verbosity: 0 })
    .promise;
  try {
    const result = await pdfWord(
      { name: "form.pdf", bytes },
      doc,
      [0],
      () => {},
      new AbortController().signal,
      {
        decodeImage: async (i, op) => {
          const c = await paintResource(
            doc,
            i,
            op,
            createCanvas as unknown as Factory,
          );
          if (c)
            return new Uint8Array(
              (
                c as unknown as ReturnType<Factory> & {
                  toBuffer(s: string): Buffer;
                }
              ).toBuffer("image/png"),
            );
        },
        diagnostics: ({ pages }) => {
          expect(auditGeometry(pages[0])).toMatchObject({
            pictures: 2,
            overlaps: 0,
            overflow: 0,
            cells: 7,
          });
        },
      },
    );
    const pkg = readPkg(result.bytes, result.name);
    const xml = getXml(pkg, "word/document.xml")!;
    expect(xml).toContain('w:w="12240" w:h="15840"');
    expect(xml).toContain('w:gridSpan w:val="2"');
    expect(xml).toContain('w:vMerge w:val="restart"');
    expect(xml).toContain('val="ebf2ff"');
    expect(xml).toContain("<wp:posOffset>" + emu(45) + "</wp:posOffset>");
    // The second picture stands in the text. Everything above it adds up to its place in the PDF.
    const above = xml.slice(xml.indexOf("<w:body>"), xml.indexOf("<wp:inline"));
    const flow = above
      .replace(/<w:tbl>.*<\/w:tbl>/g, "")
      .matchAll(/<w:spacing w:before="(\d+)" w:after="(\d+)" w:line="(\d+)"/g);
    let top = Number(xml.match(/w:top="(\d+)"/)![1]) + 15;
    for (const [, before, after, line] of flow)
      top += Number(before) + Number(after) + Number(line);
    for (const [, height] of above.matchAll(/<w:trHeight w:val="(\d+)"/g))
      top += Number(height);
    // The picture's own line is as high as the picture, not the 12 points its markup names.
    expect((top - 240) / 20).toBeCloseTo(335, 0);
    expect(xml.match(/<pic:pic[ >]/g)).toHaveLength(2);
    expect(xml).not.toContain("w:documentProtection");
    expect(xml).toContain("Department of Records");
    expect(xml).toContain("Approved");
    expect(
      [...pkg.keys()].filter((k) => k.startsWith("word/media/")),
    ).toHaveLength(2);
  } finally {
    await doc.loadingTask.destroy();
  }
}, 30000);

test("an offset callout gets one page frame, flow retains normal text", () => {
  const words = ["Due", "today"].map((text, i) => ({
    x: 405 + i * 27,
    y: 76,
    width: 24,
    text,
    size: 10,
    family: "Helvetica",
  }));
  const p = reconstruct(0, 612, 792, words);
  const fixed = writePage(
    p,
    false,
    [],
    () => "",
    () => {},
  ).xml;
  expect(fixed.match(/w:framePr/g)).toHaveLength(1);
  expect(fixed).toContain('w:hAnchor="page"');
  expect(fixed).toContain('w:ascii="Arial"');
  expect(fixed).toContain("today");
  expect(
    writePage(
      p,
      true,
      [],
      () => "",
      () => {},
    ).xml,
  ).not.toContain("w:framePr");
  expect(advance(words[1], 10)).not.toEqual(
    advance({ ...words[1], family: "Times" }, 10),
  );
  expect(familyName("Liberation Serif")).toBe("Liberation Serif");
  expect(sectionOf(792, 612, 35, 60, "", 42, 24)).toContain(
    'w:orient="landscape"',
  );
});
test("OCR retains the exact source words, colors and baselines when grouping a line", () => {
  const p = reconstruct(
    3,
    612,
    792,
    ["local", "OCR"].map((text, i) => ({
      x: 30 + i * 30,
      y: 66,
      width: 27,
      size: 11,
      text,
      family: "Times New Roman",
      lineId: 2,
      color: "#2155ab",
      confidence: 70,
    })),
  );
  const b = p.blocks[0];
  if (b.kind !== "paragraph") throw Error("Missing paragraph");
  expect(b.lines[0].source).toHaveLength(2);
  expect(b.lines[0].baseline).toBe(66);
  expect(b.lines[0].runs[0].text).toBe("local OCR");
  expect(b.page).toBe(3);
  expect(
    writePage(
      p,
      false,
      [],
      () => "",
      () => {},
    ).xml,
  ).toContain('w:color w:val="2155ab"');
});
