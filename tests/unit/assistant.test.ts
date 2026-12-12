import { expect, it } from "vitest";
import { parseCommand } from "../../src/core/assistant";

it.each([
  ["Merge these two PDFs.", ["merge"]],
  [
    "Merge both presentations and move the fourth slide of the second presentation to position two.",
    ["merge", "move"],
  ],
  ["Remove slides 3 through 6.", ["remove"]],
  ["Move the last page to the beginning.", ["move"]],
  ["Insert a blank slide after slide 7.", ["blank"]],
  ["Reverse the page order.", ["reverse"]],
  ["Convert all images to WebP.", ["convert"]],
  ["Compress each image below 50 KB.", ["compress"]],
  ["Resize these images to 1080 pixels wide.", ["resize"]],
  ["Remove the backgrounds from all images.", ["background"]],
  ["Merge these Word documents.", ["merge"]],
  ["Combine these spreadsheets.", ["merge"]],
  ["Remove metadata and create a ZIP.", ["metadata", "zip"]],
  [
    "Merge these PDFs and compress the result below 500 KB.",
    ["merge", "compress"],
  ],
  ["Undo the last change.", ["undo"]],
] as [string, string[]][])("parses %s", (text, ops) =>
  expect(parseCommand(text).map((s) => s.op)).toEqual(ops),
);

it("distinguishes original and current numbers", () => {
  expect(
    parseCommand(
      "Move the fourth slide of the second presentation to position two",
    ),
  ).toEqual([{ op: "move", from: 4, source: 2, to: 2 }]);
  expect(parseCommand("Move the selected page to the beginning")).toEqual([
    { op: "move", from: "selected", to: 1 },
  ]);
  expect(() => parseCommand("remove everything")).toThrow();
});
