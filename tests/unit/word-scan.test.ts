import { describe, expect, it } from "vitest";
import type { Run } from "@/engines/pdfAnalysis";
import { standardWidth } from "@/engines/word/fonts";
import { mergeScan, scanContent } from "@/engines/word/scan";
import type { Scan } from "@/engines/wordScan";

type Look = {
  font?: "Times-Roman" | "Helvetica";
  size?: number;
  stem?: number;
  slant?: number;
};
/** Words as the scanner reports them: ink boxes with some reading noise. */
function line(id: number, x: number, y: number, text: string, look: Look = {}) {
  const { font = "Times-Roman", size = 11, stem = 0.075, slant = 0 } = look;
  const width = standardWidth(font as never);
  const length = (s: string) =>
    [...s].reduce((n, c) => n + (width(c) ?? 0.5), 0) * size;
  const space = length(" ");
  return text.split(" ").map((word, i, all): Run => {
    const before = all.slice(0, i).reduce((n, w) => n + length(w) + space, 0);
    const wobble = ((i * 7 + id * 3) % 5) / 50;
    return {
      text: word,
      x: x + before + 0.035 * size,
      y: y + wobble,
      width: length(word) - 0.07 * size + wobble,
      size: size * 1.1,
      family: "Times New Roman",
      inkHeight:
        size *
        ((/[A-Zbdfhklt0-9]/.test(word) ? 0.68 : 0.46) +
          (/[gjpqy,]/.test(word) ? 0.21 : 0)),
      stem: stem * size,
      slant,
      lineId: id,
      confidence: 92,
      color: "#000000",
    };
  });
}
const scan = (runs: Run[], more: Partial<Scan> = {}): Scan => ({
  runs,
  grids: [],
  pictures: [],
  rules: [],
  angle: 0,
  dpi: 300,
  ...more,
});
const prose = [
  "The committee reviewed the annual maintenance plan and agreed",
  "that the older pumps should be replaced before the start of",
  "the monsoon season and recorded every assumption in a register",
];

describe("scanned pages", () => {
  it("settles on one size and the right typeface", () => {
    for (const font of ["Times-Roman", "Helvetica"] as const) {
      const page = scanContent(
        0,
        595,
        842,
        scan(prose.flatMap((t, i) => line(i, 72, 100 + i * 14, t, { font }))),
      );
      expect(new Set(page.words.map((w) => w.size))).toEqual(new Set([11]));
      expect([...page.fonts.values()].map((f) => f.face.fallback)).toEqual([
        font,
      ]);
      // A line has one baseline, whatever each word's ink says.
      expect(new Set(page.words.map((w) => w.y)).size).toBe(3);
    }
  });

  it("keeps bold and italic phrases and ignores one noisy word", () => {
    const body = prose.flatMap((t, i) => line(i, 72, 100 + i * 14, t));
    body[4]!.stem! *= 1.3;
    const label = line(3, 72, 150, "Total amount due on the first of March");
    label.slice(0, 3).forEach((r) => (r.stem! *= 1.5));
    const heading = line(4, 72, 170, "Unit price", { stem: 0.11 });
    heading[1]!.stem! *= 0.85;
    const quote = line(5, 72, 190, "Example Institute of Water", {
      slant: 0.25,
    });
    const page = scanContent(
      0,
      595,
      842,
      scan([...body, ...label, ...heading, ...quote]),
    );
    const face = (text: string) =>
      page.fonts.get(page.words.find((w) => w.text === text)!.font)!.face;
    expect(face("maintenance").weight).toBe(400);
    expect(face("amount").weight).toBe(700);
    expect(face("March").weight).toBe(400);
    expect(face("price").weight).toBe(700);
    expect(face("Institute").italic).toBe(true);
    expect(face("Total").italic).toBe(false);
  });

  it("separates two words that were read as one", () => {
    const runs = prose.flatMap((t, i) => line(i, 72, 100 + i * 14, t));
    const pair = line(3, 72, 150, "more staff and the road");
    const [, staff, and] = pair as [Run, Run, Run];
    const joined: Run = {
      ...staff,
      text: "staffand",
      width: and.x + and.width - staff.x,
      gaps: [[staff.x + staff.width, and.x]],
    };
    const number = line(4, 72, 170, "Invoice 2011");
    number[1]!.gaps = [[number[1]!.x + 14, number[1]!.x + 16.5]];
    const page = scanContent(
      0,
      595,
      842,
      scan([...runs, pair[0]!, joined, pair[3]!, pair[4]!, ...number]),
    );
    const words = page.words.map((w) => w.text);
    expect(words).toContain("staff");
    expect(words).toContain("and");
    expect(words).toContain("2011");
  });

  it("turns grids, fills and pictures into page content", () => {
    const cells = [0, 1].map((column) => ({
      row: 0,
      col: column,
      rows: 1,
      cols: 1,
      x: 72 + column * 100,
      y: 90,
      width: 100,
      height: 20,
    }));
    const page = scanContent(
      0,
      595,
      842,
      scan(
        [
          ...line(1, 80, 104, "Item"),
          { ...line(2, 180, 104, "x")[0]!, text: "|", lineId: 1 },
        ],
        {
          grids: [{ x: [72, 172, 272], y: [90, 110], cells }],
          fills: [{ x: 72, y: 90, width: 100, height: 20, color: "#234a5e" }],
          lineColor: "#708090",
          pictures: [
            {
              x: 72,
              y: 20,
              width: 60,
              height: 60,
              bytes: new Uint8Array([255, 216, 255]),
            },
          ],
        },
      ),
    );
    expect(page.words.map((w) => w.text)).toEqual(["Item"]);
    expect(page.paths.map((p) => p.fill)).toEqual(["#234a5e", undefined]);
    expect(page.paths[0]!.stroke).toBe("#708090");
    expect(page.images[0]!.data?.bytes.length).toBe(3);
  });

  it("keeps a photo with a word on it as a photo", () => {
    const typed = scanContent(0, 595, 842, scan([]));
    const sign = scanContent(0, 595, 842, scan(line(1, 80, 104, "STOP")));
    expect(mergeScan(typed, sign, new Set())).toBe(false);
    expect(typed.words).toHaveLength(0);
    // The same word alone on plain paper is a scanned heading.
    expect(mergeScan(typed, sign, new Set(), true)).toBe(true);
    expect(typed.words.map((w) => w.text)).toEqual(["STOP"]);
  });
});
