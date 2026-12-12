import { it, expect } from "vitest";
import { parseCommand, organize, type Plan } from "../../src/core/assistant";
import type { OrgState } from "../../src/core/organizer/types";
const state: OrgState = {
  kind: "pptx",
  sources: [31, 23].map((itemCount, i) => ({
    id: String(i),
    name: ["First.pptx", "Report.pptx"][i],
    kind: "pptx",
    itemCount,
    size: 1,
    color: i,
    meta: {},
  })),
  order: Array.from({ length: 54 }, (_, i) => String(i + 1)),
  items: Object.fromEntries(
    Array.from({ length: 54 }, (_, i) => [
      i + 1,
      {
        id: String(i + 1),
        sourceId: i < 31 ? "0" : "1",
        index: i < 31 ? i : i - 31,
        width: 1,
        height: 1,
        rotation: 0,
      },
    ]),
  ),
};
function result(text: string) {
  let i = 100;
  return organize(
    state,
    parseCommand(text),
    ["48"],
    () => ({ width: 1, height: 1 }),
    () => String(i++),
  ).order.map(Number);
}
const variants = ["move", "mvoe", "shift", "mv", "relocate", "move the"];
for (const verb of variants)
  for (const [i, from] of [
    "first",
    "third",
    "fifth",
    "twelfth",
    "twenty-first",
    "thirty second",
    "forty eighth",
  ].entries())
    for (const noun of ["slide", "page", "slde", "pg"]) {
      const a = [1, 3, 5, 12, 21, 32, 48][i],
        b = 17 + i;
      const s = verb + " " + from + " " + noun + " to " + b;
      it(s, () => {
        expect(parseCommand(s)).toEqual([{ op: "move", from: a, to: b }]);
        expect(result(s)[b - 1]).toBe(a);
      });
    }
for (const s of [
  "Move the 48th slide to 41st and 5th slide to 17th.",
  "Move 48 to 41 and 5 to 17.",
  "Mvoe 48th slde to 41st, 5 to 17",
  "move 48 to 41; also 5 to 17",
])
  it(s, () => {
    const r = result(s);
    expect([r[40], r[16], new Set(r).size]).toEqual([48, 5, 54]);
  });
it("Mvoe 48th slde to 41st.", () =>
  expect(result("Mvoe 48th slde to 41st.")[40]).toBe(48));
it("list", () =>
  expect(result("Remove slides 3, 7 and 12.")).toEqual(
    state.order.map(Number).filter((n) => ![3, 7, 12].includes(n)),
  ));
it("range", () =>
  expect(
    result(
      "Delete slides 4 through 9 and move the last slide to the beginning.",
    ).slice(0, 5),
  ).toEqual([54, 1, 2, 3, 10]));
it("source", () =>
  expect(
    result(
      "Take the fourth slide of the second PPT and put it at position two.",
    )[1],
  ).toBe(35));
it("name", () =>
  expect(result("Move slide 4 of @Report.pptx to 2")[1]).toBe(35));
it("typos", () =>
  expect(result("Merg both ppts nd remvoe slide 4.")[3]).toBe(5));
it("swap", () =>
  expect(result("Swap slides 3 and 8.").slice(2, 8)).toEqual([
    8, 4, 5, 6, 7, 3,
  ]));
it("reverse", () =>
  expect(result("Reverse all slides.")).toEqual(
    state.order.map(Number).reverse(),
  ));
it("alternate", () =>
  expect(
    result("Alternate slides from the first and second presentations.").slice(
      0,
      4,
    ),
  ).toEqual([1, 32, 2, 33]));
it("insert", () =>
  expect(result("Insert two blank slides after slide 7.").slice(6, 10)).toEqual(
    [7, 100, 101, 8],
  ));
it("copy", () =>
  expect(result("Make a copy of slide 4 and place it at position 10.")[9]).toBe(
    100,
  ));
it("follow up", () =>
  expect(result("Actually move it to position 6 instead.")[5]).toBe(48));
it("sequential", () => expect(result("move 3 to 1 then 2 to 4")[3]).toBe(1));
it.each([
  "move 1 to 3 and 2 to 3",
  "remove all",
  "don't delete slide 1",
  "remove 8 except 8",
  "send document",
  "move it somewhere",
  "delete 88",
  "move 4 to 0",
  "move 3 to 2 and keep 7",
  "run arbitrary code",
])("clarify %s", (s) => expect(() => result(s)).toThrow());
it.each<[string, Plan]>([
  ["Compres this PDF undr 200kb.", [{ op: "compress", targetKB: 200 }]],
  [
    "Convert all images to WebP and resize them to 1080 pixels.",
    [
      { op: "convert", format: "webp" },
      { op: "resize", width: 1080 },
    ],
  ],
  [
    "Remove background from all images and put them in a ZIP.",
    [{ op: "background" }, { op: "zip" }],
  ],
  ["Undo that.", [{ op: "undo" }]],
])("%s", (s, expected) => expect(parseCommand(s)).toEqual(expected));

it("preserve pins", () => {
  expect(result("move 1 to 2 and keep slide 3")[2]).toBe(3);
  expect(() => result("move 1 to 3 and keep slide 3")).toThrow();
});

it("removes original items across a reorder", () => {
  const r = result(
    "move 35 to 1 then remove slides 3 through 5 of second presentation",
  );
  expect(r).toEqual(state.order.map(Number).filter((n) => n < 34 || n > 36));
});
it("removes from a named source", () => {
  expect(result("remove slide 3 from @Report.pptx")).not.toContain(34);
});
it("does not silently remove two copies", () => {
  expect(() =>
    result("copy 35 to 2 then remove slide 4 of second presentation"),
  ).toThrow(/copies/);
});
