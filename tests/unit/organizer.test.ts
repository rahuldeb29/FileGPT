import { describe, expect, it } from "vitest";
import {
  PDFArray,
  PDFDocument,
  PDFRawStream,
  decodePDFRawStream,
} from "pdf-lib";
import { strFromU8 } from "fflate";
import {
  addSource,
  dropPosition,
  duplicateItems,
  insertItems,
  itemsForSource,
  moveItems,
  newId,
  remainingCount,
  removeItems,
  removeSource,
  replaceItem,
  rotateItems,
} from "@/core/organizer/commands";
import {
  canRedo,
  canUndo,
  commit,
  HISTORY_LIMIT,
  initHistory,
  redo,
  undo,
} from "@/core/organizer/history";
import {
  PAGE_SIZES,
  parsePosition,
  pdfPlan,
  pptxPlan,
} from "@/core/organizer/plan";
import {
  pruneSelection,
  select,
  selectAll,
  noSelection,
} from "@/core/organizer/selection";
import {
  emptyState,
  type OrgItem,
  type OrgSource,
  type OrgState,
} from "@/core/organizer/types";
import { runDocOp } from "@/engines/run";
import { buildPptxPreview } from "@/engines/pptxPreview";
import { fixture, nodePlatform } from "./engines-helpers";

/* ------------------------------------------------------------------ helpers */

const src = (
  letter: string,
  n: number,
  kind: "pdf" | "pptx" = "pptx",
): OrgSource => ({
  id: `src-${letter}-${newId("s")}`,
  name: `${letter}.${kind}`,
  kind,
  size: 1000,
  itemCount: n,
  color: 0,
  meta: {},
});

/** Two 12-item sources, A then B, as the organizer builds them on import. */
function twoSources(kind: "pdf" | "pptx" = "pptx") {
  const a = src("A", 12, kind);
  const b = src("B", 12, kind);
  const dims = Array.from({ length: 12 }, () => ({ width: 4, height: 3 }));
  let s = addSource(emptyState(kind), a, itemsForSource(a, dims));
  s = addSource(s, b, itemsForSource(b, dims));
  return { s, a, b };
}

/** The sequence as labels like "A01", "B07", "blank". */
const labels = (s: OrgState) =>
  s.order.map((id) => {
    const it = s.items[id]!;
    if (it.blank) return "blank";
    const letter = s.sources.find((x) => x.id === it.sourceId)!.name[0];
    return `${letter}${String(it.index + 1).padStart(2, "0")}`;
  });

const idOf = (s: OrgState, label: string) => s.order[labels(s).indexOf(label)]!;

/* ------------------------------------------------------------------ state */

describe("organizer state", () => {
  it("imports two 12-slide decks as one 24-item sequence with stable unique ids", () => {
    const { s } = twoSources();
    expect(s.order).toHaveLength(24);
    expect(new Set(s.order).size).toBe(24);
    expect(labels(s).slice(10, 14)).toEqual(["A11", "A12", "B01", "B02"]);
  });

  it("moves B07 from position 19 to position 3 and shifts the neighbours", () => {
    const { s } = twoSources();
    const b7 = idOf(s, "B07");
    expect(s.order.indexOf(b7)).toBe(18);
    const next = moveItems(s, [b7], 2);
    expect(labels(next).slice(0, 6)).toEqual([
      "A01",
      "A02",
      "B07",
      "A03",
      "A04",
      "A05",
    ]);
    expect(labels(next).slice(17, 20)).toEqual(["B05", "B06", "B08"]);
    expect(next.order).toHaveLength(24);
    // Ids survive the move: they are never positions.
    expect(next.order[2]).toBe(b7);
  });

  it("moves several items together, keeping their relative order; destination = first item's final position", () => {
    const { s } = twoSources();
    const ids = ["B12", "A02", "B01"].map((l) => idOf(s, l));
    const next = moveItems(s, ids, 0);
    expect(labels(next).slice(0, 4)).toEqual(["A02", "B01", "B12", "A01"]);
    const end = moveItems(s, ids, 99);
    expect(labels(end).slice(-3)).toEqual(["A02", "B01", "B12"]);
  });

  it("handles first → end, last → beginning and moving onto the same position", () => {
    const { s } = twoSources();
    expect(labels(moveItems(s, [s.order[0]!], 23)).at(-1)).toBe("A01");
    expect(labels(moveItems(s, [s.order[23]!], 0))[0]).toBe("B12");
    expect(moveItems(s, [s.order[5]!], 5)).toBe(s);
  });

  it("computes drop positions like a sortable grid, and ignores drops onto the moving set", () => {
    const order = ["a", "b", "c", "d"];
    const apply = (to: number | null, moving: string[]) => {
      if (to === null) return order;
      const rest = order.filter((x) => !moving.includes(x));
      return [...rest.slice(0, to), ...moving, ...rest.slice(to)];
    };
    expect(apply(dropPosition(order, "a", "c", ["a"]), ["a"])).toEqual([
      "b",
      "c",
      "a",
      "d",
    ]);
    expect(apply(dropPosition(order, "d", "b", ["d"]), ["d"])).toEqual([
      "a",
      "d",
      "b",
      "c",
    ]);
    expect(
      apply(dropPosition(order, "a", "d", ["a", "b"]), ["a", "b"]),
    ).toEqual(["c", "d", "a", "b"]);
    expect(dropPosition(order, "a", "b", ["a", "b"])).toBeNull();
  });

  it("deletes, duplicates with new ids, inserts blanks and replaces items", () => {
    const { s } = twoSources();
    const deleted = removeItems(s, [idOf(s, "A05")]);
    expect(labels(deleted)).not.toContain("A05");
    expect(deleted.order).toHaveLength(23);
    expect(deleted.items[idOf(s, "A05")]).toBeUndefined();

    const { state: dup, created } = duplicateItems(s, [
      idOf(s, "A02"),
      idOf(s, "B03"),
    ]);
    expect(created).toHaveLength(2);
    expect(new Set(dup.order).size).toBe(26);
    expect(labels(dup).slice(0, 4)).toEqual(["A01", "A02", "A02", "A03"]);
    expect(dup.items[created[0]!]!.sourceId).toBe(
      s.items[idOf(s, "A02")]!.sourceId,
    );

    const blank: OrgItem = {
      id: newId(),
      sourceId: null,
      index: 0,
      rotation: 0,
      width: 4,
      height: 3,
      blank: { width: 4, height: 3 },
    };
    const withBlank = insertItems(s, [blank], 7);
    expect(labels(withBlank)[7]).toBe("blank");
    expect(() => insertItems(withBlank, [blank], 0)).toThrow(/Duplicate/);

    const b9 = s.items[idOf(s, "B09")]!;
    const replaced = replaceItem(s, idOf(s, "A04"), { ...b9, id: newId() });
    expect(labels(replaced)[3]).toBe("B09");
    expect(replaced.order).toHaveLength(24);
  });

  it("rotates PDF pages and wraps at 360", () => {
    const { s } = twoSources("pdf");
    const id = s.order[0]!;
    let r = rotateItems(s, [id], 90);
    r = rotateItems(r, [id], 90);
    r = rotateItems(r, [id], 180);
    expect(r.items[id]!.rotation).toBe(0);
    expect(rotateItems(s, [id], -90).items[id]!.rotation).toBe(270);
  });

  it("removes a source and its items; undo restores both", () => {
    const { s, b } = twoSources();
    let h = initHistory(s);
    const shuffled = moveItems(s, [idOf(s, "B07")], 2);
    h = commit(h, shuffled, "Move");
    h = commit(h, removeSource(shuffled, b.id), "Remove source");
    expect(h.present.state.sources).toHaveLength(1);
    expect(h.present.state.order).toHaveLength(12);
    expect(remainingCount(h.present.state, b.id)).toBe(0);
    h = undo(h);
    expect(labels(h.present.state).slice(0, 3)).toEqual(["A01", "A02", "B07"]);
    expect(remainingCount(h.present.state, b.id)).toBe(12);
  });

  it("imports a new document after reordering, at an exact position", () => {
    const { s } = twoSources();
    const moved = moveItems(s, [idOf(s, "B07")], 2);
    const c = src("C", 3);
    const next = addSource(
      moved,
      c,
      itemsForSource(
        c,
        [
          { width: 1, height: 1 },
          { width: 1, height: 1 },
          { width: 1, height: 1 },
        ],
        [0, 2],
      ),
      1,
    );
    expect(labels(next).slice(0, 5)).toEqual([
      "A01",
      "C01",
      "C03",
      "A02",
      "B07",
    ]);
    expect(() => addSource(next, c, [])).toThrow(/Duplicate source/);
  });

  it("handles duplicate source file names as separate sources", () => {
    const one = src("A", 2);
    const two = { ...src("A", 2) };
    expect(one.name).toBe(two.name);
    let s = addSource(
      emptyState("pdf"),
      one,
      itemsForSource(one, [
        { width: 1, height: 1 },
        { width: 1, height: 1 },
      ]),
    );
    s = addSource(
      s,
      two,
      itemsForSource(two, [
        { width: 1, height: 1 },
        { width: 1, height: 1 },
      ]),
    );
    expect(s.sources).toHaveLength(2);
    expect(pdfPlan(s).sourceIds).toEqual([one.id, two.id]);
    expect(pdfPlan(s).entries.map((e) => e.file)).toEqual([0, 0, 1, 1]);
  });

  it("keeps working down to an empty organizer", () => {
    const { s } = twoSources();
    const one = removeItems(s, s.order.slice(1));
    expect(one.order).toHaveLength(1);
    expect(moveItems(one, one.order, 5)).toBe(one);
    const none = removeItems(one, one.order);
    expect(none.order).toEqual([]);
    expect(pdfPlan(none).entries).toEqual([]);
  });

  it("handles a large document (2,000 pages) quickly", () => {
    const a = src("A", 2000, "pdf");
    const dims = Array.from({ length: 2000 }, () => ({ width: 1, height: 1 }));
    const t = performance.now();
    let s = addSource(emptyState("pdf"), a, itemsForSource(a, dims));
    let h = initHistory(s);
    for (let i = 0; i < 100; i++) {
      s = moveItems(s, [s.order[i * 3]!], 1999 - i);
      h = commit(h, s, "Move");
    }
    expect(performance.now() - t).toBeLessThan(2000);
    expect(new Set(s.order).size).toBe(2000);
  });
});

describe("organizer selection", () => {
  const order = ["a", "b", "c", "d", "e"];
  it("selects single, toggles, extends ranges from the anchor and selects all", () => {
    let sel = select(noSelection, order, "b", "single");
    sel = select(sel, order, "d", "toggle");
    expect([...sel.ids]).toEqual(["b", "d"]);
    sel = select(
      select(noSelection, order, "b", "single"),
      order,
      "e",
      "range",
    );
    expect([...sel.ids]).toEqual(["b", "c", "d", "e"]);
    sel = select(sel, order, "a", "range");
    expect([...sel.ids]).toEqual(["a", "b"]);
    expect(selectAll(order).ids.size).toBe(5);
  });
  it("drops deleted ids", () => {
    const sel = select(
      select(noSelection, order, "a", "single"),
      order,
      "c",
      "toggle",
    );
    expect([...pruneSelection(sel, ["a", "b"]).ids]).toEqual(["a"]);
  });
});

describe("organizer history", () => {
  it("undoes and redoes, ignores no-op changes and clears redo on a new change", () => {
    const { s } = twoSources();
    let h = initHistory(s);
    expect(canUndo(h)).toBe(false);
    h = commit(h, s, "nothing");
    expect(canUndo(h)).toBe(false);
    const moved = moveItems(s, [s.order[0]!], 5);
    h = commit(h, moved, "Move 1 slide");
    h = undo(h);
    expect(h.present.state).toBe(s);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present.state).toBe(moved);
    expect(h.present.label).toBe("Move 1 slide");
    h = undo(h);
    h = commit(h, removeItems(s, [s.order[0]!]), "Delete");
    expect(canRedo(h)).toBe(false);
  });
  it("caps its length", () => {
    let h = initHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 50; i++) h = commit(h, i, "n");
    expect(h.past).toHaveLength(HISTORY_LIMIT);
  });
});

describe("organizer export plans", () => {
  it("maps the sequence to inputs, skipping removed sources and keeping rotation and blanks", () => {
    const { s, a } = twoSources("pdf");
    let t = removeItems(
      s,
      s.order.filter((id) => s.items[id]!.sourceId === a.id),
    );
    t = rotateItems(t, [t.order[0]!], 90);
    t = insertItems(
      t,
      [
        {
          id: newId(),
          sourceId: null,
          index: 0,
          rotation: 0,
          width: 1,
          height: 1,
          blank: PAGE_SIZES.a4,
        },
      ],
      1,
    );
    const plan = pdfPlan(t);
    expect(plan.sourceIds).toHaveLength(1);
    expect(plan.entries[0]).toEqual({ file: 0, page: 0, rotate: 90 });
    expect(plan.entries[1]!.blank).toEqual({
      width: PAGE_SIZES.a4.width,
      height: PAGE_SIZES.a4.height,
    });
  });
  it("exports only selected items, in sequence order", () => {
    const { s } = twoSources();
    const plan = pptxPlan(s, [idOf(s, "B02"), idOf(s, "A03")]);
    expect(plan.entries).toEqual([
      { file: 0, slide: 2 },
      { file: 1, slide: 1 },
    ]);
  });
  it("validates typed positions", () => {
    expect(parsePosition("3", 24)).toEqual({ ok: true, index: 2 });
    expect(parsePosition("0", 24).ok).toBe(false);
    expect(parsePosition("25", 24).ok).toBe(false);
    expect(parsePosition("2.5", 24).ok).toBe(false);
    expect(parsePosition(" ", 24).ok).toBe(false);
  });
});

/* ------------------------------------------------------------------ exports */

/** Text drawn on each page (pdf-lib writes standard-font text as hex strings). */
async function pageLabels(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => {
    const contents = p.node.Contents();
    const streams =
      contents instanceof PDFArray
        ? contents.asArray().map((r) => doc.context.lookup(r))
        : [contents];
    const text = streams
      .map((st) =>
        st instanceof PDFRawStream
          ? strFromU8(decodePDFRawStream(st).decode())
          : "",
      )
      .join("");
    const hex = [...text.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map((m) =>
      Buffer.from(m[1]!, "hex").toString("latin1"),
    );
    return hex.find((h) => /^[AB]\d\d$/.test(h)) ?? "blank";
  });
}

describe("organizer exports (real files)", () => {
  it("PDF: the export follows the organizer sequence, with rotation, blanks and duplicates", async () => {
    const { s, a, b } = twoSources("pdf");
    let t = moveItems(s, [idOf(s, "B07")], 2);
    t = removeItems(t, [idOf(t, "A10")]);
    t = insertItems(
      t,
      [
        {
          id: newId(),
          sourceId: null,
          index: 0,
          rotation: 0,
          width: 1,
          height: 1,
          blank: PAGE_SIZES.a3,
        },
      ],
      7,
    );
    t = duplicateItems(t, [idOf(t, "A01")]).state;
    t = rotateItems(t, [idOf(t, "B07")], 90);
    const plan = pdfPlan(t);
    expect(plan.sourceIds).toEqual([a.id, b.id]);
    const inputs = [fixture("pages-12a.pdf"), fixture("pages-12b.pdf")];
    const r = await runDocOp(
      "pdf-organize",
      inputs,
      { plan: plan.entries, name: "My merge" },
      nodePlatform,
    );
    expect(r.outputs[0]!.name).toBe("My merge.pdf");
    const bytes = r.outputs[0]!.bytes;
    expect(await pageLabels(bytes)).toEqual(labels(t));
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(25); // 24 − 1 deleted + 1 blank + 1 duplicate
    const blankPage = doc.getPage(labels(t).indexOf("blank"));
    expect(blankPage.getSize()).toEqual({
      width: PAGE_SIZES.a3.width,
      height: PAGE_SIZES.a3.height,
    });
    expect(doc.getPage(labels(t).indexOf("B07")).getRotation().angle).toBe(90);
    // Text stays text: the label is a text-showing operator, not an image.
    expect(r.notes.join(" ")).toMatch(/fillable form fields.*pages-12b/);
    // Inputs untouched.
    expect(inputs[0]!.bytes).toEqual(fixture("pages-12a.pdf").bytes);
  });

  it("PDF: repeated exports of the same state give the same page sequence", async () => {
    const { s } = twoSources("pdf");
    const t = moveItems(s, [idOf(s, "A01")], 23);
    const inputs = [fixture("pages-12a.pdf"), fixture("pages-12b.pdf")];
    const one = await runDocOp(
      "pdf-organize",
      inputs,
      { plan: pdfPlan(t).entries },
      nodePlatform,
    );
    const two = await runDocOp(
      "pdf-organize",
      inputs,
      { plan: pdfPlan(t).entries },
      nodePlatform,
    );
    expect(await pageLabels(one.outputs[0]!.bytes)).toEqual(
      await pageLabels(two.outputs[0]!.bytes),
    );
  });

  it("PowerPoint: the export follows the sequence, with a blank editable slide and a duplicate", async () => {
    const { s } = twoSources("pptx");
    let t = moveItems(s, [idOf(s, "B07")], 2);
    t = removeItems(t, [idOf(t, "A10")]);
    t = insertItems(
      t,
      [
        {
          id: newId(),
          sourceId: null,
          index: 0,
          rotation: 0,
          width: 16,
          height: 9,
          blank: { width: 16, height: 9 },
        },
      ],
      7,
    );
    t = duplicateItems(t, [idOf(t, "B03")]).state;
    const multi = ["A11", "A12", "B12"].map((l) => idOf(t, l));
    t = moveItems(t, multi, 4);
    const inputs = [fixture("deck-12a.pptx"), fixture("deck-12b.pptx")];
    const r = await runDocOp(
      "pptx-merge",
      inputs,
      { plan: pptxPlan(t).entries, name: "Combined" },
      nodePlatform,
    );
    expect(r.outputs[0]!.name).toBe("Combined.pptx");
    const out = buildPptxPreview(r.outputs[0]!.bytes, "out.pptx");
    const titles = out.slides.map((x) =>
      x.title ? x.title.replace("Slide ", "") : "blank",
    );
    expect(titles).toEqual(labels(t));
    expect(out.slides).toHaveLength(25); // 24 − 1 deleted + 1 blank + 1 duplicate
    // B07 keeps its notes; the blank slide is a real, empty slide.
    expect(out.slides[titles.indexOf("B07")]!.hasNotes).toBe(true);
    expect(out.slides[titles.indexOf("blank")]!.ok).toBe(true);
    expect(r.notes.join(" ")).toMatch(/Slide sizes differ/);
    expect(r.notes.join(" ")).toMatch(/1 new blank slide/);
  });

  it("PowerPoint: exports only selected slides, and a blank-only deck uses the first deck's design", async () => {
    const { s } = twoSources("pptx");
    const sel = [idOf(s, "B09"), idOf(s, "A05")];
    const plan = pptxPlan(s, sel);
    const r = await runDocOp(
      "pptx-merge",
      [fixture("deck-12a.pptx"), fixture("deck-12b.pptx")],
      { plan: plan.entries },
      nodePlatform,
    );
    expect(
      buildPptxPreview(r.outputs[0]!.bytes, "x").slides.map((x) => x.title),
    ).toEqual(["Slide A05", "Slide B09"]);
    const blankOnly = await runDocOp(
      "pptx-merge",
      [fixture("deck-12a.pptx")],
      { plan: [{ file: 0, slide: 0, blank: true }] },
      nodePlatform,
    );
    const p = buildPptxPreview(blankOnly.outputs[0]!.bytes, "b");
    expect(p.slides).toHaveLength(1);
    expect(p.width).toBe(12192000);
  });
});

/* ------------------------------------------------------------------ previews */

describe("PowerPoint slide previews", () => {
  it("reads every slide of a real PowerPoint deck: size, titles, pictures, tables, notes", () => {
    const p = buildPptxPreview(fixture("deck-12a.pptx").bytes, "deck-12a.pptx");
    expect([p.width, p.height]).toEqual([12192000, 6858000]);
    expect(p.slides.map((x) => x.title)).toEqual(
      Array.from(
        { length: 12 },
        (_, i) => `Slide A${String(i + 1).padStart(2, "0")}`,
      ),
    );
    expect(p.slides.every((x) => x.ok && x.hasNotes)).toBe(true);
    expect(p.slides[4]!.shapes.some((x) => x.t === "image")).toBe(true);
    const table = p.slides[8]!.shapes.find((x) => x.t === "table");
    expect(
      table &&
        table.t === "table" &&
        table.rows[0]!.cells[0]!.paras[0]!.runs[0]!.text,
    ).toBe("A09 r1c1");
    expect(p.slides[0]!.text).toContain("Body of A01");
    expect(
      Object.values(p.media).every((m) => m.mime.startsWith("image/")),
    ).toBe(true);
    const b = buildPptxPreview(fixture("deck-12b.pptx").bytes, "deck-12b.pptx");
    expect([b.width, b.height]).toEqual([9144000, 6858000]);
  });

  it("refuses damaged and non-PowerPoint files", () => {
    expect(() =>
      buildPptxPreview(fixture("report-a.docx").bytes, "report-a.docx"),
    ).toThrow();
    expect(() =>
      buildPptxPreview(fixture("broken.pdf").bytes, "broken.pdf"),
    ).toThrow();
  });
});
