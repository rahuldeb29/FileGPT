import { expect, test } from "vitest";
import {
  detectGrids,
  estimateTilt,
  faintRule,
  pointBox,
} from "@/engines/scanGeometry";
import type { Run } from "@/engines/pdfAnalysis";
import { reconstruct } from "@/engines/wordLayout";
import { writePage } from "@/engines/wordWriter";
import { cellText } from "@/engines/wordScan";

function word(text: string, x: number, y: number): Run {
  return { x, y, width: 35, size: 11, text, family: "Times New Roman" };
}

test("cell OCR only resolves uncertain glyphs with matching written numbers", () => {
  const cell = { x: 10, y: 20, width: 80, height: 18 };
  const box = { x: 25, y: 22, width: 32, height: 10 };
  expect(cellText("S(Five)", 58, box, cell)).toBe("5(Five)");
  expect(cellText("l(one)", 40, box, cell)).toBe("1(one)");
  expect(cellText("S(five)", 95, box, cell)).toBe("S(five)");
  for (const text of ["S", "S(two)", "S(fives)", "6(five)", "5(five)"])
    expect(cellText(text, 30, box, cell)).toBe(text);
});

test("cell OCR rejects thin border fragments without losing interior marks", () => {
  const cell = { x: 10, y: 20, width: 80, height: 18 };
  const box = { x: 88, y: 22, width: 0.5, height: 10 };
  expect(cellText("|", 96, box, cell)).toBe("");
  expect(cellText("|", 90, { ...box, x: 11 }, cell)).toBe("");
  expect(cellText("|", 90, { ...box, x: 50 }, cell)).toBe("|");
  expect(cellText("1", 30, box, cell)).toBe("1");
  expect(cellText(")", 0, box, cell)).toBe(")");
  expect(cellText(")", 0, { ...box, height: 0.6 }, cell)).toBe("");
});

test("scan coordinates use the two independently rounded canvas dimensions", () => {
  const box = pointBox(
    { x: 300, y: 500, width: 150, height: 250 },
    { width: 600, height: 1000 },
    { width: 201, height: 334 },
  );
  expect(box).toEqual({ x: 100.5, y: 167, width: 50.25, height: 83.5 });
});

test("deskew measures slanted lines and leaves empty scans alone", () => {
  const w = 600,
    h = 400;
  const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  expect(estimateTilt(rgba, w, h)).toBe(0);
  for (let y = 30; y < h - 30; y += 28) {
    for (let x = 40; x < w - 40; x++) {
      const row = y + Math.round(x * Math.tan((2 * Math.PI) / 180));
      rgba[4 * (row * w + x) + 1] = 0;
    }
  }
  expect(Math.abs(estimateTilt(rgba, w, h) - 2)).toBeLessThan(0.2);
});

test("a faint row edge separates serial numbers without splitting the merged total", () => {
  const width = 400;
  const pixels = new Uint8ClampedArray(width * 150 * 4).fill(255);
  for (let x = 10; x < 70; x++) {
    if (x % 4) pixels[(71 * width + x) * 4 + 1] = 230;
  }
  // Staggered ink in the total covers the band but never a whole row.
  for (let x = 300; x < 380; x++) {
    pixels[((70 + (x % 3)) * width + x) * 4 + 1] = 60;
  }
  const [grid] = detectGrids(
    [
      { at: 20, start: 10, end: 380 },
      { at: 70, start: 70, end: 300 },
      { at: 120, start: 10, end: 380 },
    ],
    [10, 70, 300, 380].map((at) => ({ at, start: 20, end: 120 })),
    (line) => faintRule(pixels, width, 1, 1, line),
  );
  expect(grid.cells.filter((c) => c.col === 0)).toHaveLength(2);
  expect(grid.cells.filter((c) => c.col === 2)).toMatchObject([{ rows: 2 }]);
});

test("printed numbering survives restarts while bullet paragraphs remain editable lists", () => {
  const page = reconstruct(0, 612, 792, [
    word("9. Fees", 40, 50),
    word("3) Schedule", 40, 80),
    word("- Terms", 40, 110),
    word("-", 40, 140),
  ]);
  const { xml } = writePage(
    page,
    false,
    [],
    () => "",
    () => {},
  );
  expect(xml).toContain("9. Fees");
  expect(xml).toContain("3) Schedule");
  expect(xml).toContain(">-</w:t>");
  expect(xml.match(/<w:numPr>/g)).toHaveLength(1);
});

test("unordered table rules preserve merged cells, numbers and pictures with captions", () => {
  const grids = detectGrids(
    [220, 160, 100]
      .map((at) => ({ at, start: 40, end: 340 }))
      .concat({ at: 190, start: 40, end: 240 }),
    [40, 140, 240, 340].map((at) => ({
      at,
      start: at === 140 ? 160 : 100,
      end: 220,
    })),
  );
  expect(grids).toHaveLength(1);
  expect(grids[0].cells).toHaveLength(7);
  const page = reconstruct(
    0,
    612,
    792,
    [word("Caption", 60, 150), word("7.", 55, 180), word("Total", 250, 175)],
    grids,
    [{ x: 50, y: 110, width: 20, height: 20, bytes: new Uint8Array() }],
  );
  const { xml } = writePage(
    page,
    false,
    [],
    () => "<picture/>",
    () => {},
  );
  expect(xml).toContain('<w:gridSpan w:val="2"/>');
  expect(xml).toContain('<w:vMerge w:val="restart"/>');
  expect(xml).toContain('<w:vMerge w:val="continue"/>');
  expect(xml).toContain("<picture/>");
  expect(xml).toContain("Caption");
  expect(xml).toContain("7.");
  expect(xml).not.toContain("w:numPr");
  expect(xml.match(/Total/g)).toHaveLength(1);
});
