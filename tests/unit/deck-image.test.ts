import { it, expect } from "vitest";
import { runDocOp } from "@/engines/run";
import { opAcceptsFiles, docOp } from "@/core/docs/ops";
import {
  readPkg,
  checkPackage,
  getXml,
  readRels,
  resolveTarget,
} from "@/engines/ooxml";
import { slideParts } from "@/engines/office";
import { fixture, nodePlatform } from "./engines-helpers";
it("merges decks and resolves an actual embedded picture on only slide three", async () => {
  const decks = [fixture("deck-a.pptx"), fixture("deck-b.pptx")];
  const image = fixture("photo.jpg");
  const op = docOp("pptx-image")!;
  expect(opAcceptsFiles(op, ["pptx", "pptx"])).toBe(false);
  expect(opAcceptsFiles(op, ["pptx", "png", "jpeg"])).toBe(false);
  const r = await runDocOp(
    op.id,
    [decks[0], image, decks[1]],
    { slide: 3 },
    nodePlatform,
  );
  const out = r.outputs[0],
    pkg = readPkg(out.bytes, out.name);
  expect(checkPackage(pkg)).toEqual([]);
  const slides = slideParts(pkg);
  expect(slides).toHaveLength(
    decks.reduce((n, i) => n + slideParts(readPkg(i.bytes, i.name)).length, 0),
  );
  expect(
    slides.filter((part) => getXml(pkg, part)?.includes("FileForge picture")),
  ).toEqual([slides[2]]);
  const rel = readRels(pkg, slides[2]).find((r) =>
    r.target.includes("fileforge"),
  )!;
  expect(
    Buffer.from(pkg.get(resolveTarget(slides[2], rel.target))!).equals(
      Buffer.from(image.bytes),
    ),
  ).toBe(true);
  await expect(
    runDocOp(op.id, [...decks, image], { slide: 999 }, nodePlatform),
  ).rejects.toThrow();
});
