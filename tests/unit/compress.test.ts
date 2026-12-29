import { describe, expect, it } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import ExcelJS from "exceljs";
import {
  LatestOnly,
  bytesAtQuality,
  extrapolateFromTiles,
  parseTargetSize,
  qualityForTarget,
  reduction,
  sampleTiles,
  usefulPresets,
} from "@/core/compress/estimate";
import { DOC_PRESETS, DOC_STRONGEST } from "@/core/compress/levels";
import { docOp } from "@/core/docs/ops";
import { checkPackage, readPkg } from "@/engines/ooxml";
import { compressOfficeOnce } from "@/engines/officeCompress";
import { measureCompressLevel, runDocOp } from "@/engines/run";
import { fixture, nodePlatform } from "./engines-helpers";

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as { error?: { code: string; message: string } }).error;
  }
  throw new Error("expected a failure");
};

describe("estimate helpers", () => {
  const curve = [
    { q: 10, bytes: 20_000 },
    { q: 50, bytes: 60_000 },
    { q: 90, bytes: 200_000 },
  ];

  it("interpolates between measured qualities and clamps at the ends", () => {
    expect(bytesAtQuality(curve, 10)).toBe(20_000);
    expect(bytesAtQuality(curve, 5)).toBe(20_000);
    expect(bytesAtQuality(curve, 100)).toBe(200_000);
    const mid = bytesAtQuality(curve, 30)!;
    expect(mid).toBeGreaterThan(20_000);
    expect(mid).toBeLessThan(60_000);
    expect(bytesAtQuality([], 50)).toBeNull();
  });

  it("treats a non-monotonic encoder curve as monotonic", () => {
    const bumpy = [
      { q: 10, bytes: 30_000 },
      { q: 20, bytes: 25_000 },
      { q: 30, bytes: 40_000 },
    ];
    expect(bytesAtQuality(bumpy, 20)).toBe(30_000);
  });

  it("finds the highest quality that fits a target, or null when nothing does", () => {
    const q = qualityForTarget(curve, 60_000, 1, 95)!;
    expect(q).toBe(50);
    expect(bytesAtQuality(curve, q)!).toBeLessThanOrEqual(60_000);
    expect(qualityForTarget(curve, 10_000, 1, 95)).toBeNull();
    // the minimum-quality constraint is respected
    expect(qualityForTarget(curve, 25_000, 40, 95)).toBeNull();
  });

  it("extrapolates whole-image bytes from full-resolution tiles", () => {
    // 1000 payload bytes over 10 000 px → 0.1 B/px; 1 MP image → 100 000 + 500 overhead
    expect(extrapolateFromTiles(1500, 10_000, 1_000_000, 500)).toBe(100_500);
    expect(extrapolateFromTiles(1500, 0, 10, 500)).toBe(1500);
  });

  it("samples five full-resolution tiles from large images only", () => {
    expect(sampleTiles(100, 100, 50_000)).toEqual([
      { x: 0, y: 0, w: 100, h: 100 },
    ]);
    const tiles = sampleTiles(4000, 3000, 500_000);
    expect(tiles).toHaveLength(5);
    for (const t of tiles) {
      expect(t.x + t.w).toBeLessThanOrEqual(4000);
      expect(t.y + t.h).toBeLessThanOrEqual(3000);
    }
    expect(tiles.reduce((s, t) => s + t.w * t.h, 0)).toBeLessThanOrEqual(
      500_000,
    );
  });

  it("parses typed KB and MB targets and rejects nonsense", () => {
    expect(parseTargetSize("200", "KB")).toBe(204_800);
    expect(parseTargetSize("1.5", "MB")).toBe(1_572_864);
    expect(parseTargetSize("0,5", "MB")).toBe(524_288);
    expect(parseTargetSize(" 20 ", "KB")).toBe(20_480);
    for (const bad of ["", "0", "-5", "abc", "1e3", "2 KB"])
      expect(parseTargetSize(bad, "KB")).toBeNull();
  });

  it("offers only presets below the original and near what is achievable", () => {
    expect(usefulPresets(300 * 1024, null)).toEqual([20, 50, 100, 200]);
    expect(usefulPresets(3 * 1024 * 1024, 150 * 1024)).toEqual([
      100, 200, 500, 1024, 2048,
    ]);
    expect(usefulPresets(10 * 1024, null)).toEqual([]);
  });

  it("reports reduction and keeps only the latest estimate", () => {
    expect(reduction(1000, 250)).toBe(75);
    expect(reduction(1000, 1200)).toBe(-20);
    expect(reduction(0, 5)).toBe(0);
    const l = new LatestOnly();
    const a = l.next();
    const b = l.next();
    expect(l.isCurrent(a)).toBe(false);
    expect(l.isCurrent(b)).toBe(true);
  });
});

describe("Office compression", () => {
  const run = (id: string, name: string, params: Record<string, unknown>) =>
    runDocOp(id, [fixture(name)], params, nodePlatform);

  it("registers editable compression for PowerPoint, Word and Excel", () => {
    for (const id of ["pptx-compress", "docx-compress", "xlsx-compress"]) {
      const o = docOp(id)!;
      expect(o.intent).toBe("compress");
      expect(o.params.safeParse({ preset: "custom" }).success).toBe(false);
      expect(
        o.params.safeParse({ preset: "custom", targetKB: 200 }).success,
      ).toBe(true);
    }
  });

  it("shrinks a PPTX's photos and keeps every slide, master and note", async () => {
    const input = fixture("deck-b.pptx");
    const before = unzipSync(input.bytes);
    const r = await run("pptx-compress", "deck-b.pptx", {
      preset: "balanced",
    });
    expect(r.validation.ok).toBe(true);
    const out = r.outputs[0]!;
    expect(out.name).toBe("deck-b-compressed.pptx");
    expect(out.bytes.length).toBeLessThan(input.bytes.length * 0.7);
    const after = unzipSync(out.bytes);
    // Same parts, same XML: only media bytes changed.
    for (const [k, v] of Object.entries(before)) {
      expect(after[k], k).toBeDefined();
      if (k.endsWith(".xml") || k.endsWith(".rels"))
        expect(strFromU8(after[k]!)).toBe(strFromU8(v));
    }
    expect(checkPackage(readPkg(out.bytes, out.name))).toEqual([]);
    expect(r.notes.join(" ")).toMatch(/Slides stay editable/);
  }, 60_000);

  it("is lossless at the lossless preset: JPEG bytes unchanged", async () => {
    const input = fixture("deck-a.pptx");
    const r = await run("pptx-compress", "deck-a.pptx", {
      preset: "lossless",
    });
    const jpg = (b: Uint8Array) => unzipSync(b)["ppt/media/image1.jpg"]!;
    expect(jpg(r.outputs[0]!.bytes)).toEqual(jpg(input.bytes));
    expect(r.outputBytes).toBeLessThanOrEqual(input.bytes.length);
  });

  it("uses the custom image quality and size cap", async () => {
    const lo = await run("pptx-compress", "deck-a.pptx", {
      preset: "quality",
      quality: 30,
      maxDim: 600,
    });
    const hi = await run("pptx-compress", "deck-a.pptx", {
      preset: "quality",
      quality: 90,
      maxDim: 0,
    });
    expect(lo.outputBytes).toBeLessThan(hi.outputBytes);
    expect(lo.notes.join(" ")).toMatch(
      /quality 30 of 100 and at most 600 pixels on the long side/,
    );
  }, 60_000);

  it("hits a reachable target and refuses an unreachable one honestly", async () => {
    const r = await run("pptx-compress", "deck-b.pptx", {
      preset: "custom",
      targetKB: 400,
    });
    expect(r.outputBytes).toBeLessThanOrEqual(400 * 1024);
    const err = await failure(
      run("pptx-compress", "deck-b.pptx", { preset: "custom", targetKB: 5 }),
    );
    expect(err?.code).toBe("TARGET_UNREACHABLE");
    expect(err?.message).toMatch(/staying editable/);
  }, 120_000);

  it("keeps a validated editable result for a missed browser target", async () => {
    const input = fixture("deck-b.pptx");
    const original = input.bytes.slice();
    const result = await runDocOp(
      "pptx-compress",
      [input],
      { preset: "custom", targetKB: 5 },
      { ...nodePlatform, retainOfficeOutput: true },
    );
    const out = result.outputs[0]!;
    expect(result.validation.ok).toBe(true);
    expect(checkPackage(readPkg(out.bytes, out.name))).toEqual([]);
    expect(out.bytes.length).toBeGreaterThan(5 * 1024);
    expect(out.bytes.length).toBeLessThan(original.length);
    expect(result.facts).toMatchObject({
      "Output bytes": out.bytes.length,
      "Target bytes": 5 * 1024,
      "Target met": "No",
    });
    expect(Buffer.compare(input.bytes, original)).toBe(0);
  }, 120_000);

  it("optimises Word images losslessly and keeps the text", async () => {
    const input = fixture("report-a.docx");
    const r = await run("docx-compress", "report-a.docx", {
      preset: "lossless",
    });
    expect(r.validation.ok).toBe(true);
    const doc = (b: Uint8Array) =>
      strFromU8(unzipSync(b)["word/document.xml"]!);
    expect(doc(r.outputs[0]!.bytes)).toBe(doc(input.bytes));
    expect(r.outputBytes).toBeLessThanOrEqual(input.bytes.length);
  });

  it("keeps Excel values and formulas", async () => {
    const r = await run("xlsx-compress", "sales.xlsx", { preset: "max" });
    expect(r.validation.ok).toBe(true);
    const load = async (b: Uint8Array) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(
        b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer,
      );
      return wb;
    };
    const wb = await load(r.outputs[0]!.bytes);
    const orig = await load(fixture("sales.xlsx").bytes);
    expect(wb.worksheets.map((w) => w.name)).toEqual(
      orig.worksheets.map((w) => w.name),
    );
    const cells = (b: ExcelJS.Workbook) =>
      JSON.stringify(b.worksheets.map((w) => w.getSheetValues()));
    expect(cells(wb)).toBe(cells(orig));
  });

  it("stores byte-identical images once and repoints relationships", async () => {
    const files = unzipSync(fixture("deck-a.pptx").bytes);
    files["ppt/media/image99.jpg"] = files["ppt/media/image1.jpg"]!.slice();
    // Point one slide's picture at the copy.
    const relsName = Object.keys(files).find(
      (k) =>
        /ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(k) &&
        strFromU8(files[k]!).includes("media/image1.jpg"),
    )!;
    files[relsName] = strToU8(
      strFromU8(files[relsName]!).replace(
        "media/image1.jpg",
        "media/image99.jpg",
      ),
    );
    const r = await compressOfficeOnce(
      { name: "dup.pptx", bytes: zipSync(files) },
      "pptx",
      DOC_PRESETS.lossless,
      nodePlatform,
    );
    expect(r.deduped).toBe(1);
    const pkg = readPkg(r.bytes, "dup.pptx");
    expect(pkg.has("ppt/media/image99.jpg")).toBe(false);
    expect(checkPackage(pkg)).toEqual([]);
  });

  it("encodes one JPEG per distinct picture without dropping same-sized variants", async () => {
    const files = unzipSync(fixture("deck-a.pptx").bytes);
    const photo = files["ppt/media/image1.jpg"]!;
    files["ppt/media/copy.jpg"] = photo.slice();
    // A trailing byte beyond the EOI marker does not change the decoded pixels.
    const variant = new Uint8Array(photo.length + 1);
    variant.set(photo);
    files["ppt/media/variant.jpg"] = variant;
    files["ppt/media/other.jpg"] = variant.slice();
    files["ppt/media/other.jpg"]![photo.length] = 3;
    let calls = 0;
    const r = await compressOfficeOnce(
      { name: "copies.pptx", bytes: zipSync(files) },
      "pptx",
      DOC_PRESETS.balanced,
      {
        ...nodePlatform,
        recodeJpeg: async (...args) => {
          calls++;
          return nodePlatform.recodeJpeg(...args);
        },
      },
    );
    expect(calls).toBe(3);
    expect(checkPackage(readPkg(r.bytes, "copies.pptx"))).toEqual([]);
  });
});

describe("compression estimates are real trial runs", () => {
  it("measures exactly what the compressor produces at a level", async () => {
    const input = fixture("photos-2p.pdf");
    const m = await measureCompressLevel(
      "pdf",
      input,
      DOC_PRESETS.balanced,
      nodePlatform,
    );
    const r = await runDocOp(
      "pdf-compress",
      [input],
      { preset: "balanced" },
      nodePlatform,
    );
    expect(m.bytes).toBe(r.outputBytes);
    expect(m.images).toBeGreaterThan(0);
  }, 60_000);

  it("the strongest level is the floor for any target", async () => {
    const input = fixture("deck-b.pptx");
    const strongest = await measureCompressLevel(
      "pptx",
      input,
      DOC_STRONGEST,
      nodePlatform,
    );
    const err = await failure(
      runDocOp(
        "pptx-compress",
        [input],
        { preset: "custom", targetKB: (strongest.bytes - 1024) / 1024 },
        nodePlatform,
      ),
    );
    expect(err?.code).toBe("TARGET_UNREACHABLE");
    const ok = await runDocOp(
      "pptx-compress",
      [input],
      { preset: "custom", targetKB: (strongest.bytes + 1024) / 1024 },
      nodePlatform,
    );
    expect(ok.outputBytes).toBeLessThanOrEqual(strongest.bytes + 1024);
  }, 180_000);

  it("PDF custom quality uses the chosen quality", async () => {
    const r = await runDocOp(
      "pdf-compress",
      [fixture("photos-2p.pdf")],
      { preset: "quality", quality: 40, maxDim: 800 },
      nodePlatform,
    );
    expect(r.notes.join(" ")).toMatch(
      /quality 40 of 100, at most 800 pixels on the long side/,
    );
  }, 60_000);
});
