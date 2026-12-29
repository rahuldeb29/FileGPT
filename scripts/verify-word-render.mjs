// Run after npm run test:word -- --save, then render those trusted fixtures with
// powershell -File scripts/word-pdf.ps1 -Directory test-results/word
// node scripts/verify-word-render.mjs
import assert from "node:assert/strict";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";

const cases = {
  "text-forward": [1, 2],
  "text-reverse": [2, 1],
  "photos-forward": [1, 2],
  "photos-reverse": [2, 1],
  report: [1, 2, 3],
};

for (const [id, order] of Object.entries(cases)) {
  const base = "test-results/word/" + id;
  const file = base + ".word.pdf";
  assert.ok(
    statSync(file).mtimeMs >= statSync(base + ".docx").mtimeMs,
    "Stale Word PDF for " + id,
  );
  const task = getDocument({
    data: new Uint8Array(readFileSync(file)),
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    assert.equal(doc.numPages, order.length, id);
    for (const [i, n] of order.entries()) {
      const page = await doc.getPage(i + 1);
      const label = id + " page " + (i + 1);
      const photos = id.startsWith("photos");
      const expected = photos
        ? [`Photo page ${n}`]
        : id === "report"
          ? ["Annual report", `Report body ${n}`, `Page ${n} of 3`]
          : [
              `Alpha report — page ${n}`,
              `Selectable text on page ${n}. The quick brown fox jumps over the lazy dog.`,
            ];
      // Word may emit the footer before the body or split a title into runs.
      const { items } = await page.getTextContent();
      const runs = items
        .filter((t) => t.str)
        .sort(
          (a, b) =>
            b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4],
        );
      const compact = (s) => s.replace(/\s+/g, "");
      assert.equal(
        compact(runs.map((t) => t.str).join("")),
        compact(expected.join("")),
        label,
      );
      const ops = await page.getOperatorList();
      assert.equal(
        ops.fnArray.filter((op) => op === OPS.paintImageXObject).length,
        photos ? 1 : 0,
        label,
      );
      const viewport = page.getViewport({ scale: 0.75 });
      const canvas = createCanvas(
        Math.ceil(viewport.width),
        Math.ceil(viewport.height),
      );
      await page.render({ canvas, viewport }).promise;
      writeFileSync(`${file}-${i + 1}.png`, canvas.toBuffer("image/png"));
      const ctx = canvas.getContext("2d");
      // A text layer alone does not demonstrate a visible heading or photograph.
      const ink = (y, h) => {
        const { data } = ctx.getImageData(0, y, canvas.width, h);
        let count = 0;
        for (let k = 0; k < data.length; k += 4)
          if (Math.min(data[k], data[k + 1], data[k + 2]) < 200) count++;
        return count;
      };
      assert.ok(ink(0, 70) > 30, label);
      if (photos) assert.ok(ink(180, 300) > 100000, label);
      if (id === "report") assert.ok(ink(canvas.height - 50, 50) > 20, label);
      page.cleanup();
    }
    console.log(id, doc.numPages, "rendered pages passed");
  } finally {
    await task.destroy();
  }
}
