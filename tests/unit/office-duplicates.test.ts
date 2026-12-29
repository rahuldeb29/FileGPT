import { expect, test } from "vitest";
import { XMLValidator } from "fast-xml-parser";
import { DOC_PRESETS } from "@/core/compress/levels";
import { mergePptx, slideParts } from "@/engines/office";
import { compressOfficeOnce } from "@/engines/officeCompress";
import {
  checkPackage,
  getXml,
  readPkg,
  readRels,
  relsPathFor,
  resolveTarget,
  setXml,
  writePkg,
} from "@/engines/ooxml";
import { fixture, nodePlatform } from "./engines-helpers";

test("rewrites a single-quoted target with a numeric entity and a fragment to a valid media URI", async () => {
  const input = fixture("deck-a.pptx");
  const source = readPkg(input.bytes, input.name);
  const image = source.get("ppt/media/image1.jpg")!;
  source.delete("ppt/media/image1.jpg");
  source.set("ppt/media/John's.jpg", image);
  source.set("ppt/media/duplicate.jpg", image.slice());
  const rels = relsPathFor(slideParts(source)[1]!);
  const xml = getXml(source, rels)!.replace('Target="../media/image1.jpg"', "Target='../media/duplic&#97;te.jpg#v&amp;x'");
  expect(xml).toContain("duplic&#97;");
  setXml(source, rels, xml);
  expect(XMLValidator.validate(xml)).toBe(true);
  const result = await compressOfficeOnce({name: input.name, bytes: writePkg(source)}, "pptx", {quality:null,maxDim:null},nodePlatform);
  const output = readPkg(result.bytes,input.name);
  const rewritten = getXml(output,rels)!;
  expect(XMLValidator.validate(rewritten)).toBe(true);
  expect(rewritten).toContain("Target='../media/John&apos;s.jpg#v&amp;x'");
  expect(output.has("ppt/media/duplicate.jpg")).toBe(false);
  expect(Buffer.compare(output.get("ppt/media/John's.jpg")!,image)).toBe(0);
});

test("shares one encoding per level while retaining slide order, crop, placement and other links", async () => {
  const count = 3;
  const deck = await mergePptx(
    [fixture("deck-a.pptx")],
    Array.from({ length: count }, () => ({ file: 0, slide: 1 })),
  );
  const file = deck.outputs[0]!;
  const source = readPkg(file.bytes, file.name);
  const slides = slideParts(source);
  expect(new Set(slides).size).toBe(count);
  const original = source.get("ppt/media/image1.jpg")!;
  const link = '<Relationship Id="site" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/?a=1&amp;b=2" TargetMode="External"/>';
  for (const [i, slide] of slides.entries()) {
    const target = "image" + (i + 1) + ".jpg";
    source.set("ppt/media/" + target, original.slice());
    const rels = relsPathFor(slide);
    setXml(source, rels, getXml(source, rels)!
      .replace("../media/image1.jpg", "../media/" + target)
      .replace("</Relationships>", link + "</Relationships>"));
    setXml(source, slide, getXml(source, slide)!
      .replace("Deck A picture", "Placement " + i)
      .replace("<a:stretch>", '<a:srcRect l="' + i * 2500 + '"/><a:stretch>')
      .replace('<a:xfrm><a:off x="2064941"', '<a:xfrm rot="' + i * 60000 + '"><a:off x="' + (2064941 + i * 12345) + '"'));
    expect(getXml(source, slide)).toContain('rot="' + i * 60000 + '"');
  }
  expect(checkPackage(source)).toEqual([]);
  const input = { name: file.name, bytes: writePkg(source) };
  const before = Buffer.from(input.bytes);
  const levels = [DOC_PRESETS.balanced, { quality: 40, maxDim: 640 }];
  const calls: number[] = [];
  const outputs = await Promise.all(levels.map((level) => compressOfficeOnce(input, "pptx", level, {
    ...nodePlatform,
    parallel: 3,
    async recodeJpeg(...args) {
      calls.push(args[1]);
      return nodePlatform.recodeJpeg(...args);
    },
  })));
  expect(calls.sort()).toEqual([40, 68]);
  expect(before.equals(input.bytes)).toBe(true);
  for (const [i, result] of outputs.entries()) {
    const level = levels[i]!;
    const reference = await nodePlatform.recodeJpeg(original, level.quality, level.maxDim);
    expect(result.images).toBe(count);
    expect(result.deduped).toBe(count - 1);
    const output = readPkg(result.bytes, file.name);
    expect(checkPackage(output)).toEqual([]);
    expect(slideParts(output)).toEqual(slides);
    expect([...output.keys()].filter((name) => name.startsWith("ppt/media/"))).toEqual(["ppt/media/image1.jpg"]);
    for (const part of slides) {
      const xml = getXml(output, part)!;
      expect(xml).toBe(getXml(source, part));
      const id = /<a:blip\b[^>]*r:embed="([^"]+)"/.exec(xml)![1];
      const image = readRels(output, part).find((r) => r.id === id)!;
      expect(image.external).toBe(false);
      expect(image.type).toMatch(/\/image$/);
      const bytes = output.get(resolveTarget(part, image.target))!;
      expect(Buffer.compare(reference!.bytes, bytes)).toBe(0);
      expect(getXml(output, relsPathFor(part))).toContain(link);
    }
  }
}, 30_000);
