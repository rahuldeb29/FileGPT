import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import sharp from "sharp";
import type { LayoutDocument } from "../src/engines/wordLayout";
import { readPkg, getXml } from "../src/engines/ooxml";
import { regions } from "./word-regions";
import type { LayoutPage } from "../src/engines/wordLayout";
type Candidate = { model: LayoutDocument; bytes: Uint8Array; notes: string[] };
type Size = { width: number; height: number };
type Render = {
  sizes: Size[];
  tables: number;
  pictures: number;
  paragraphs: number;
  editable: boolean;
};
function text(c: Candidate) {
  const xml = getXml(readPkg(c.bytes, "candidate.docx"), "word/document.xml")!;
  return [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)]
    .map((m) => m[1])
    .join("");
}
export async function compare(
  source: string,
  render: string,
  size: LayoutPage,
) {
  const w = Math.round(size.width),
    h = Math.round(size.height);
  const gray = (file: string) =>
    sharp(file)
      .resize(w, h, { fit: "fill" })
      .flatten({ background: "#fff" })
      .greyscale()
      .raw()
      .toBuffer();
  const [a, b] = await Promise.all([gray(source), gray(render)]);
  let score = 0,
    count = 0,
    intersection = 0,
    inkA = 0,
    inkB = 0;
  const rows = [new Float64Array(h), new Float64Array(h)];
  const errors: { x: number; y: number; ssim: number }[] = [];
  // Equal-weight 8-point windows. Report an ink-only score too so blank
  // margins cannot dominate the validation decision.
  for (let y = 0; y < h; y += 8)
    for (let x = 0; x < w; x += 8) {
      let sa = 0,
        sb = 0,
        aa = 0,
        bb = 0,
        ab = 0,
        n = 0;
      for (let k = y; k < Math.min(y + 8, h); k++)
        for (let l = x; l < Math.min(x + 8, w); l++) {
          const i = k * w + l,
            u = a[i],
            v = b[i];
          n++;
          sa += u;
          sb += v;
          aa += u * u;
          bb += v * v;
          ab += u * v;
          const ia = +(u < 205),
            ib = +(v < 205);
          inkA += ia;
          inkB += ib;
          intersection += ia * ib;
          rows[0][k] += ia;
          rows[1][k] += ib;
        }
      const ma = sa / n,
        mb = sb / n;
      const s =
        ((2 * ma * mb + 6.5025) * (2 * (ab / n - ma * mb) + 58.5225)) /
        ((ma * ma + mb * mb + 6.5025) *
          (aa / n - ma * ma + bb / n - mb * mb + 58.5225));
      score += s;
      count++;
      if (s < 0.2 && Math.abs(ma - mb) > 12) errors.push({ x, y, ssim: s });
    }
  let best = -Infinity,
    dy = 0;
  for (let j = -6; j <= 6; j++) {
    let product = 0;
    for (let i = 6; i < h - 6; i++) product += rows[0][i] * rows[1][i + j];
    if (product > best) {
      best = product;
      dy = j;
    }
  }
  const peaks = (r: Float64Array) => {
    const out: number[] = [];
    for (let i = 0; i < r.length; i++)
      if (r[i] > w * 0.028) {
        const start = i;
        while (i + 1 < r.length && r[i + 1] > w * 0.028) i++;
        out.push((start + i) / 2);
      }
    return out;
  };
  const before = peaks(rows[0]),
    after = peaks(rows[1]);
  const distances = before.map((y) =>
    Math.min(h, ...after.map((v) => Math.abs(v - y))),
  );
  return {
    ssim: score / count,
    dice: (2 * intersection) / Math.max(1, inkA + inkB),
    dy,
    bandError:
      distances.reduce((s, n) => s + n, 0) / Math.max(1, distances.length),
    sourceBands: before.length,
    outputBands: after.length,
    largeDeviations: errors.length,
    regions: regions(size, a, b),
    worst: errors.sort((a, b) => a.ssim - b.ssim).slice(0, 12),
  };
}
function renderWord(dir: string, edit: boolean) {
  if (process.platform !== "win32")
    throw Error(
      "This optional validation adapter requires Windows and Microsoft Word.",
    );
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      resolve("scripts/word-render.ps1"),
      "-Directory",
      dir,
      ...(edit ? ["-EditCheck"] : []),
    ],
    { windowsHide: true, timeout: 240000, stdio: "inherit" },
  );
  return JSON.parse(
    readFileSync(join(dir, "result", "word.json"), "utf8"),
  ) as Render;
}
export async function optimizeWord(
  folder: string,
  initial: Candidate,
  generate: (
    corrections: { dy: number; reserve: number }[],
  ) => Promise<Candidate>,
  flags: string[],
) {
  const pages = initial.model.pages;
  if (!text(initial).trim()) throw Error("No editable text.");
  const reports = [];
  let best = -Infinity,
    chosen = initial,
    bestIndex = 0,
    trial = initial;
  const adjustments = pages.map(() => ({ dy: 0, reserve: 0 }));
  for (let pass = 0; pass < 3; pass++) {
    const dir = join(folder, "pass-" + pass);
    mkdirSync(dir);
    writeFileSync(join(dir, "result.docx"), trial.bytes);
    if (text(trial) !== text(initial)) throw Error("Layout pass changed text.");
    const word = renderWord(dir, false);
    const metrics = [];
    for (const [i, page] of pages.entries()) {
      if (!word.sizes[i]) break;
      const diff = await compare(
        join(folder, "source-" + (i + 1) + ".png"),
        join(dir, "result", i + 1 + ".png"),
        page,
      );
      const delta = Math.max(
        Math.abs(page.width - word.sizes[i].width),
        Math.abs(page.height - word.sizes[i].height),
      );
      metrics.push({ ...diff, dimensionError: delta });
    }
    const issues = metrics.flatMap((m, i) => {
      const reasons = [];
      if (m.dimensionError > 1) reasons.push("page size");
      if (m.ssim < 0.82 || m.dice < 0.5) reasons.push("appearance");
      if (m.bandError > 3) reasons.push("line positions");
      if (m.regions.missing) reasons.push("possible missing content");
      if (m.regions.overlaps || m.regions.overflow) reasons.push("geometry");
      return reasons.length ? [{ page: i + 1, reasons }] : [];
    });
    const total =
      metrics.reduce(
        (sum, m) =>
          sum +
          0.5 * m.ssim +
          0.5 * m.dice -
          0.01 * m.bandError -
          (m.dimensionError > 1 ? 1 : 0),
        0,
      ) /
        pages.length -
      Math.abs(word.sizes.length - pages.length);
    reports.push({
      pass,
      word,
      metrics,
      total,
      adjustments: [...adjustments],
      issues,
      pageCountMatches: word.sizes.length === pages.length,
      notes: trial.notes,
    });
    console.log("Validation", pass, "pages", word.sizes.length, "score", total);
    if (total > best) {
      best = total;
      chosen = trial;
      bestIndex = pass;
    } else break;
    if (pass === 2 || metrics.length !== pages.length) break;
    let changed = false;
    metrics.forEach((m, i) => {
      if (!m.sourceBands) return;
      const old = adjustments[i];
      const dy =
        Math.abs(m.dy) > 4 ? old.dy : Math.max(-3, Math.min(3, old.dy - m.dy));
      // Change only the horizontal reserve on crowded lines. Never reduce
      // the point size or replace text to improve the visual score.
      const wrap = m.regions.missing > 0 || m.outputBands > m.sourceBands + 2;
      const reserve = wrap
        ? Math.min(0.05, old.reserve + 0.025)
        : m.regions.text.count >= 5 && (m.regions.text.width ?? 0) > 6
          ? Math.max(-0.02, old.reserve - 0.01)
          : old.reserve;
      changed ||= dy !== old.dy || reserve !== old.reserve;
      adjustments[i] = { dy, reserve };
    });
    if (!changed) break;
    trial = await generate(adjustments);
  }
  writeFileSync(
    join(folder, "layout.json"),
    JSON.stringify(chosen.model, (k, v) => (k === "bytes" ? undefined : v)),
  );
  writeFileSync(
    join(folder, "report.json"),
    JSON.stringify({ bestIndex, reports }, null, 2),
  );
  const winner = reports[bestIndex];
  if (!winner.pageCountMatches)
    console.warn(
      "Pagination differs. Inspect the first changed page and following sections.",
      winner.word.sizes.length,
      "vs",
      pages.length,
    );
  if (winner.issues.length) console.warn("Review pages", winner.issues);
  writeFileSync(join(folder, "validated.docx"), chosen.bytes);
  console.log("Best pass", bestIndex, chosen.notes);
  if (flags.includes("--edit-check")) {
    const edit = join(folder, "edit-test");
    mkdirSync(edit);
    writeFileSync(join(edit, "result.docx"), chosen.bytes);
    console.log("Edit and reopen", renderWord(edit, true).editable);
  }
}
