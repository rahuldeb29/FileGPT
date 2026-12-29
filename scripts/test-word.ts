import { fixture } from "../tests/unit/engines-helpers";
import { pdfWord } from "@/engines/pdfWord";
import { validateOutputs } from "@/engines/run";
import {
  readPkg,
  getXml,
  readRels,
  resolveTarget,
  contentTypeOf,
  readContentTypes,
} from "@/engines/ooxml";
import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  StandardFonts,
} from "pdf-lib";
import { XMLValidator } from "fast-xml-parser";
import sharp from "sharp";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Optional local inputs for the existing Microsoft Word rendering adapters.
function save(id: string, bytes: Uint8Array) {
  if (!process.argv.includes("--save")) return;
  const dir = "test-results/word";
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, id + ".docx"), bytes);
}

async function footerFixture() {
  const source = await PDFDocument.create();
  const font = await source.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++) {
    const page = source.addPage([612, 792]);
    page.drawText("Annual report", { x: 60, y: 750, size: 9, font });
    page.drawText(`Page ${i} of 3`, { x: 280, y: 30, size: 9, font });
    page.drawText(`Report body ${i}`, { x: 60, y: 600, size: 12, font });
  }
  const bytes = await source.save();
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdf.getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    const file = await pdfWord(
      { bytes, name: "report.pdf" },
      await task.promise,
      [0, 1, 2],
      () => {},
      new AbortController().signal,
    );
    await validateOutputs("pdf-to-word", { outputs: [file], notes: [] });
    save("report", file.bytes);
    const pkg = readPkg(file.bytes, file.name);
    const part = "word/document.xml";
    const body = getXml(pkg, part)!;
    const rels = readRels(pkg, part);
    for (const kind of ["header", "footer"]) {
      const matches = rels.filter((r) => r.type.endsWith("/" + kind));
      assert.equal(matches.length, 1);
      const rel = matches[0]!;
      assert.ok(!rel.external);
      assert.ok(
        body.includes(`<w:${kind}Reference w:type="default" r:id="${rel.id}"`),
      );
      const xml = getXml(pkg, resolveTarget(part, rel.target))!;
      assert.equal(XMLValidator.validate(xml), true);
      const fields = [
        ...xml.matchAll(/<w:instrText\b[^>]*>([^<]+)<\/w:instrText>/g),
      ].map((m) => m[1].trim());
      assert.deepEqual(fields, kind === "header" ? [] : ["PAGE", "NUMPAGES"]);
      const visible = [...xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)]
        .map((m) => m[1])
        .join("");
      assert.equal(
        visible,
        kind === "header" ? "Annual report" : "Page 1 of 3",
      );
    }
    assert.equal(body.match(/<w:pageBreakBefore\s*\/>/g)?.length, 2);
    assert.doesNotMatch(body, /Annual report|NUMPAGES|instrText/);
    console.log("report.pdf header and live footer fields passed");
  } finally {
    await task.destroy();
  }
}

async function test() {
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  for (const name of ["text-3p.pdf", "photos-2p.pdf"]) {
    const input = fixture(name);
    const doc = await pdf.getDocument({ data: input.bytes.slice() }).promise;
    try {
      const photos = name.startsWith("photos");
      const source = await PDFDocument.load(input.bytes);
      for (const order of [
        [0, 1],
        [1, 0],
      ]) {
        const file = await pdfWord(
          input,
          doc,
          order,
          () => {},
          new AbortController().signal,
        );
        await validateOutputs("pdf-to-word", { outputs: [file], notes: [] });
        save(
          (photos ? "photos" : "text") + (order[0] ? "-reverse" : "-forward"),
          file.bytes,
        );
        const pkg = readPkg(file.bytes, file.name);
        const types = readContentTypes(pkg);
        for (const path of pkg.keys()) {
          if (/\.(?:xml|rels)$/.test(path))
            assert.equal(XMLValidator.validate(getXml(pkg, path)!), true, path);
        }
        const part = "word/document.xml";
        assert.ok(
          readRels(pkg, "").some(
            (r) =>
              !r.external &&
              r.type.endsWith("/officeDocument") &&
              resolveTarget("", r.target) === part,
          ),
        );
        const rels = readRels(pkg, part);
        assert.equal(new Set(rels.map((r) => r.id)).size, rels.length);
        const pictures = rels.filter((r) => r.type.endsWith("/image"));
        assert.equal(pictures.length, photos ? order.length : 0);
        const xml = getXml(pkg, part)!;
        // Ascending folios form a running header. Reversing the selection
        // leaves each original page number as literal text in the body.
        const running = !photos && order[0] === 0;
        const headers = rels.filter((r) => r.type.endsWith("/header"));
        assert.equal(headers.length, running ? 1 : 0);
        assert.equal(rels.filter((r) => r.type.endsWith("/footer")).length, 0);
        assert.doesNotMatch(
          xml,
          /<w:(?:footerReference|instrText|fldSimple)\b/,
        );
        if (!running) assert.doesNotMatch(xml, /<w:headerReference\b/);
        if (running) {
          const header = headers[0]!;
          assert.ok(!header.external);
          assert.ok(
            xml.includes(
              `<w:headerReference w:type="default" r:id="${header.id}"`,
            ),
          );
          const contents = getXml(pkg, resolveTarget(part, header.target))!;
          assert.match(contents, /Alpha report — page /);
          assert.match(
            contents,
            /w:fldCharType="begin"[\s\S]*<w:instrText\b[^>]*>\s*PAGE\s*<\/w:instrText>[\s\S]*w:fldCharType="separate"[\s\S]*<w:t>1<\/w:t>[\s\S]*w:fldCharType="end"/,
          );
        }
        assert.doesNotMatch(xml, /<w:br\b[^>]*w:type="page"/);
        // Breaks belong to the first paragraph of each subsequent page,
        // including the title's style which precedes the break in w:pPr.
        const pages = [""];
        for (const [paragraph] of xml.matchAll(
          /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g,
        )) {
          if (/<w:pageBreakBefore\s*\/>/.test(paragraph)) pages.push("");
          pages[pages.length - 1] += paragraph;
        }
        assert.equal(pages.length, order.length);
        assert.equal(
          xml.match(/<w:pageBreakBefore\b/g)?.length,
          order.length - 1,
        );
        for (const [i, page] of pages.entries()) {
          const index = order[i]!;
          const text = [...page.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)]
            .map((m) => m[1])
            .join("");
          const title = running ? "" : `Alpha report — page ${index + 1}`;
          if (!photos && !running) {
            const first = page.split("</w:p>")[0]!;
            assert.match(first, /<w:pStyle w:val="Heading1"\s*\/>/);
            assert.ok(first.includes(title));
          } else {
            assert.doesNotMatch(page, /<w:pStyle w:val="Heading/);
          }
          assert.equal(
            text,
            photos
              ? `Photo page ${index + 1}`
              : title +
                  `Selectable text on page ${index + 1}. The quick brown fox jumps over the lazy dog.`,
          );
          const embeds = [...page.matchAll(/<a:blip\b[^>]*r:embed="([^"]+)"/g)];
          assert.equal(embeds.length, photos ? 1 : 0);
          if (!photos) continue;
          const rel = pictures.find((r) => r.id === embeds[0]![1]);
          assert.ok(rel && !rel.external);
          const target = resolveTarget(part, rel.target);
          assert.equal(contentTypeOf(types, target), "image/jpeg");
          const bytes = pkg.get(target)!;
          const objects = source
            .getPage(index)
            .node.Resources()!
            .lookup(PDFName.of("XObject"), PDFDict);
          assert.equal(objects.keys().length, 1);
          const original = objects.lookup(objects.keys()[0]!);
          assert.ok(
            original instanceof PDFRawStream,
            "Expected source JPEG stream",
          );
          assert.equal(Buffer.compare(bytes, original.getContents()), 0);
          const { info } = await sharp(bytes)
            .raw()
            .toBuffer({ resolveWithObject: true });
          assert.deepEqual([info.width, info.height], [2200, 1600]);
        }
        console.log(name, order, "editable DOCX passed");
      }
    } finally {
      await doc.loadingTask.destroy();
    }
  }
  await footerFixture();
}
void test();
