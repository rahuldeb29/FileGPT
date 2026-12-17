import { it, expect } from "vitest";
import { parseCommand } from "@/core/assistant";

for (const [n, verb] of ["Add", "insert", "place", "put", "attach"].entries())
  for (const [image, ref] of [
    ["first image", 1],
    ["imge 2", 2],
    ["other image", "other"],
    ["@imge-1.png", "@imge-1.png"],
    ['@"my photo.png"', "@my photo.png"],
  ] as const)
    for (const [index, anchor] of [
      "top left",
      "top right",
      "bottom left",
      "bottom right",
      "center",
      "above footer",
      "below heading",
    ].entries()) {
      const page = n + index + 1;
      const request =
        verb +
        " " +
        image +
        " " +
        anchor +
        " " +
        (index % 2 ? "on page " + page : "onto " + page + "th page") +
        " nd compres pdf undr " +
        (index + 1) +
        "kb.";
      it(request, () =>
        expect(parseCommand(request)).toEqual([
          { op: "place", image: ref, page, mode: "insert", anchor },
          { op: "compress", targetKB: index + 1 },
        ]),
      );
    }
for (const request of [
  "Add the first image on the 2nd page of the PDF and the other image on the 7th page, then compress the PDF under 30 KB.",
  "Add the first imge on 2nd page nd other on 7th and compres pdf undr 30kb.",
])
  it(request, () =>
    expect(parseCommand(request)).toEqual([
      { op: "place", mode: "insert", image: 1, page: 2 },
      { op: "place", mode: "insert", image: "other", page: 7 },
      { op: "compress", targetKB: 30 },
    ]),
  );
it.each([
  [
    "mvoe 48th slde to 41st and 5th to 17th.",
    [
      { op: "move", from: 48, to: 41 },
      { op: "move", from: 5, to: 17 },
    ],
  ],
  [
    "remove bacground from all photos nd convert to webp.",
    [{ op: "background" }, { op: "convert", format: "webp" }],
  ],
  ["convert this pdf to editable wrd.", [{ op: "word" }]],
  [
    "make the first image smaller and put it bottom right.",
    [{ op: "place", mode: "smaller", image: 1, anchor: "bottom right" }],
  ],
  [
    "merg both ppts and add the logo on slide 3.",
    [{ op: "merge" }, { op: "slideImage", slide: 3 }],
  ],
  [
    "extract pages 2-4 and convert them to editable word",
    [{ op: "extract", pages: "2-4" }, { op: "word" }],
  ],
  ["undo tht.", [{ op: "undo" }]],
  [
    "move the second image to page 8 instead.",
    [{ op: "place", mode: "move", image: 2, page: 8 }],
  ],
  [
    "insert an image as page 2",
    [{ op: "place", mode: "new", image: "single", page: 2 }],
  ],
  [
    "Actually move it to page 4.",
    [{ op: "place", mode: "move", image: "current", page: 4 }],
  ],
  [
    "move that image slightly left",
    [{ op: "place", mode: "left", image: "current" }],
  ],
  ["Now compress it to 50 KB.", [{ op: "compress", targetKB: 50 }]],
  ["compress pdf under 0.1 kb", [{ op: "compress", targetKB: 0.1 }]],
])("%s", (s, p) => expect(parseCommand(s as string)).toEqual(p));
it.each([
  "add image to page 0",
  "insert photo",
  "compres pdf undr 30gb",
  "sign this document",
  "add image on page 2 without changing size",
])("clarifies %s", (s) => expect(() => parseCommand(s)).toThrow());

import { original, resolve, fit, clearArea } from "@/core/layers";
it("resolves stable source and page identities across inserts, moves and resizes", () => {
  const images = ["a", "b"].map((id) => ({
    id,
    name: id + ".png",
    bytes: new Uint8Array(),
  }));
  const base = original({ ...images[0], id: "book" }, 12);
  const resolved = resolve(
    parseCommand(
      "Add first image to page 2 and other on 7th and compres pdf undr 30kb",
    ),
    images,
    base,
  );
  expect(resolved.changes.map((c) => [c.source, c.pageId])).toEqual([
    ["a", "book:1"],
    ["b", "book:6"],
  ]);
  const layers = resolved.changes.map(
    (c) => fit(c, undefined, 2, 600, 800, () => true).layer,
  );
  const result = resolve(
    parseCommand("add @a.png as page 1 and move second image to page 8"),
    images,
    { ...base, layers },
  );
  expect(result.pages.length).toBe(13);
  expect(result.changes[1].id).toBe(layers[1].id);
  expect(result.changes[1].pageId).toBe("book:6");
  expect(() =>
    resolve(parseCommand("add image to page 2"), images, base),
  ).toThrow();
  expect(() =>
    resolve(parseCommand("add first image to page 13"), images, base),
  ).toThrow();
  const change = resolve(parseCommand("make first image smaller"), images, {
    ...base,
    layers,
  }).changes[0];
  expect(fit(change, layers[0], 2, 600, 800, () => true).layer.w).toBeCloseTo(
    layers[0].w * 0.75,
  );
  const data = new Uint8ClampedArray(40 * 40 * 4);
  expect(
    fit(change, layers[0], 2, 600, 800, clearArea(data, 40, 40)).review,
  ).toBe(true);
});

it.each([
  ["Insert this image as page 2", 2, "new"],
  ["Make this image the second page", 2, "new"],
  ["Insert this imge at position 5", 5, "new"],
  ["Place the image inside page 2", 2, "insert"],
  ["Put the image at the bottom-right of page 2", 2, "insert"],
])("%s", (text, page, mode) => {
  expect(parseCommand(String(text))[0]).toMatchObject({ page, mode });
});
it.each([
  ["Insert the first image as page 2 and the second as page 7", [2, 7]],
  ["Insert the first image as page 7 and the second as page 2", [7, 2]],
  [
    "Put the first image before page 2 and add the second image after page 2",
    [2, 4],
  ],
])("resolves %s", (text, expected) => {
  const images = ["a", "b"].map((id) => ({
    id,
    name: id,
    bytes: new Uint8Array(),
  }));
  const base = original(images[0], 12);
  const { pages, changes } = resolve(parseCommand(String(text)), images, base);
  expect(
    images.map(
      (image) =>
        pages.findIndex(
          (p) => p.id === changes.find((c) => c.source === image.id)?.pageId,
        ) + 1,
    ),
  ).toEqual(expected);
  expect(pages.filter((p) => p.original !== null)).toEqual(base.pages);
});

it.each([
  ["Put the first image as page 7 and the other as page 2", [7, 2]],
  [
    "Insert the first image as page 7 and the second before original page 2",
    [7, 2],
  ],
  ["Put first image after page 4 and second after page 4", [5, 6]],
  ["Add first image as last page and second as first page", [14, 1]],
  ["Insret first imge as page 2 nd second afetr page 6", [2, 8]],
])("plans final slots and original anchors for %s", (text, expected) => {
  const sources = ["a", "b"].map((id) => ({
    id,
    name: id,
    bytes: new Uint8Array(),
  }));
  const base = original(sources[0], 12);
  const result = resolve(parseCommand(String(text)), sources, base);
  expect(
    sources.map(
      (source) => result.changes.find((c) => c.source === source.id)!.index + 1,
    ),
  ).toEqual(expected);
  expect(result.pages.filter((p) => p.original !== null)).toEqual(base.pages);
});
it.each([
  "insert first image as page 2 and second as page 2",
  "insert first image as page 15 and second as page 5",
  "add first image before page 13",
])("rejects invalid positions before processing %s", (text) => {
  const sources = ["a", "b"].map((id) => ({
    id,
    name: id,
    bytes: new Uint8Array(),
  }));
  const base = original(sources[0], 12);
  expect(() => resolve(parseCommand(text), sources, base)).toThrow();
  expect(base.pages).toHaveLength(12);
});

it("accepts compact image numbers and a final compression target", () => {
  expect(
    parseCommand(
      "Insert image1 as page 2, image2 as page 7, and compress the final PDF below 30 KB.",
    ),
  ).toEqual([
    { op: "place", image: 1, page: 2, mode: "new" },
    { op: "place", image: 2, page: 7, mode: "new" },
    { op: "compress", targetKB: 30 },
  ]);
});
