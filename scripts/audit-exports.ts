/** Browser smoke audit against a local production build. Start Next on 127.0.0.1:3119 first. */
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { sniffUniversal, type UKind } from "@/core/docs/kinds";
import { compileWorkflow } from "@/core/workflow";
import {
  operations,
  requests,
  fixtureContext,
} from "../tests/language/registry-matrix";
import sharp from "sharp";
import { securePdf } from "@/engines/security";
import { qpdf } from "../mcp/qpdf";
import { PDFDocument } from "pdf-lib";
import { unzipSync, zipSync } from "fflate";

const paths: Partial<Record<UKind, string>> = {
  pdf: "text-5p.pdf",
  docx: "report-a.docx",
  xlsx: "sales.xlsx",
  pptx: "deck-a.pptx",
  png: "../alpha.png",
  jpeg: "../photo.jpg",
  mp4: "forge-video.mp4",
  wav: "forge-audio.wav",
  txt: "notes.txt",
  json: "people.json",
  csv: "people.csv",
  tsv: "people.tsv",
  yaml: "config.yaml",
  xml: "catalog.xml",
  zip: "bundle.zip",
};
const results = new Map<string, string>();
async function fixture(id: string, path: string) {
  const bytes = readFileSync("tests/fixtures/docs/" + path);
  if (id === "pdf-compress")
    return readFileSync("tests/fixtures/docs/photos-2p.pdf");
  if (id === "xlsx-compress")
    return Buffer.from(zipSync(unzipSync(bytes), { level: 0 }));
  if (id === "pdf-unlock") {
    const locked = await securePdf(
      "pdf-protect",
      { name: "test.pdf", bytes },
      { password: "localdemo", confirm: "localdemo" },
      qpdf,
    );
    return Buffer.from(locked.outputs[0].bytes);
  }
  if (id !== "pdf-ocr" && id !== "pdf-to-excel") return bytes;
  const doc = await PDFDocument.create();
  if (id === "pdf-ocr") {
    const scan = await sharp(
      Buffer.from(
        '<svg width="900" height="280" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/><text x="60" y="130" font-family="Arial" font-size="65">Sample report 2026</text></svg>',
      ),
    )
      .png()
      .toBuffer();
    doc
      .addPage([450, 140])
      .drawImage(await doc.embedPng(scan), { width: 450, height: 140 });
  } else {
    const page = doc.addPage([500, 700]);
    for (let i = 0; i <= 3; i++) {
      page.drawLine({
        start: { x: 50, y: 600 - i * 25 },
        end: { x: 410, y: 600 - i * 25 },
      });
      page.drawLine({
        start: { x: 50 + i * 120, y: 600 },
        end: { x: 50 + i * 120, y: 525 },
      });
    }
    [
      ["Item", "Units", "Price"],
      ["Pens", "1200", "4.50"],
      ["Ink", "85", "12.00"],
    ].forEach((row, r) =>
      row.forEach((cell, c) =>
        page.drawText(cell, { x: 56 + c * 120, y: 583 - r * 25, size: 11 }),
      ),
    );
  }
  return Buffer.from(await doc.save());
}
function report() {
  writeFileSync(
    "docs/REGISTRY_EXPORTS.md",
    [
      "# Browser export audit",
      "",
      "Run the production server on 127.0.0.1 port 3119 and run `node --import tsx scripts/audit-exports.ts`. One attachment-based command per registry entry, using local fixtures. The open matrix tests alternate wording separately. Each export check requires a download, a nonempty file and a matching detected type when specified. Raster images must also decode. For multi-output jobs this checks the first download. Passing does not establish full semantic correctness of document contents.",
      "",
      "| Operation | Browser outcome |",
      "| --- | --- |",
      ...operations.map(
        (id) =>
          "| " +
          id +
          " | " +
          (results.get(id) ?? "Not run")
            .replaceAll("|", "/")
            .replace(/\s+/g, " ") +
          " |",
      ),
      "",
    ].join("\n"),
  );
}
async function main() {
  const browser = await chromium.launch();
  const queue = [...operations];
  async function worker() {
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    await page.addInitScript(() =>
      localStorage.setItem("forge.mode", "Instant"),
    );
    for (let id = queue.shift(); id; id = queue.shift()) {
      try {
        const { prompts, step } = requests(id);
        const { files } = fixtureContext(id);
        await page.goto("http://127.0.0.1:3119/");
        await page.waitForSelector("html[data-drop-ready]", {
          state: "attached",
        });
        const inputs = await Promise.all(
          files.map(async (f, i) => {
            const path = paths[f.kind]!;
            const buffer = await fixture(
              id,
              i
                ? path
                    .replace("-a.", "-b.")
                    .replace("sales.xlsx", "sales-east.xlsx")
                    .replace("text-5p", "text-3p")
                : path,
            );
            return {
              name: f.name,
              mimeType: "application/octet-stream",
              buffer,
            };
          }),
        );
        await page.getByTestId("file-input").setInputFiles(inputs);
        await page
          .getByRole("button", { name: "Reference file", exact: true })
          .waitFor();
        await page
          .locator("[data-testid=doc-file-kind]")
          .filter({ hasText: "Checking" })
          .first()
          .waitFor({ state: "hidden" });
        const field = page.getByTestId("command");
        await field.fill(prompts.mention);
        await field.press("Enter");
        const save = page
          .locator(
            '[data-testid="assistant-download"],[data-testid="live-download"]',
          )
          .first();
        const failure = page
          .locator(
            "main [role=alert], .job-notes, [data-testid=job][data-phase=failed]",
          )
          .first();
        await save.or(failure).first().waitFor({ timeout: 120000 });
        if (
          !(await save.isVisible()) &&
          (await page.locator(".job-notes").count())
        )
          await save.waitFor({ timeout: 5000 }).catch(() => {});
        if (!(await save.isVisible())) {
          const msg = await page
            .locator("main [role=alert], .job-notes")
            .allTextContents();
          throw Error(msg.join(" ") || "No export offered");
        }
        if (!step) throw Error("Unexpected execution of a manual operation");
        const [d] = await Promise.all([
          page.waitForEvent("download"),
          save.click(),
        ]);
        const bytes = readFileSync(await d.path());
        if (!bytes.length) throw Error("Empty file");
        const kind = sniffUniversal(bytes, d.suggestedFilename());
        const expected = compileWorkflow(files, [step])[0].tasks.find(
          (t) => t.engine !== "keep",
        )!.output[0];
        if (id.endsWith("-extract-images") || id === "archive-extract") {
          const members = Object.entries(unzipSync(inputs[0].buffer));
          if (
            !members.some(
              ([path, b]) =>
                (id === "archive-extract" || path.includes("/media/")) &&
                bytes.equals(b),
            )
          )
            throw Error("Extracted file was not an original archive member");
        } else if (expected !== "unknown" && kind !== expected)
          throw Error("Expected " + expected + ", detected " + kind);
        if (["jpeg", "png", "webp"].includes(kind))
          await sharp(bytes).raw().toBuffer();
        results.set(id, "Downloaded " + kind + " (" + bytes.length + " bytes)");
      } catch (e) {
        results.set(
          id,
          "No verified export — " + String(e).split("\n")[0].slice(0, 210),
        );
      }
      console.log(id, results.get(id));
      report();
    }
  }
  try {
    await Promise.all([worker(), worker()]);
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
