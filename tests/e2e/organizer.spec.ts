import { execFileSync } from "node:child_process";
/**
 * Acceptance tests for the visual page/slide organizer (Merge PowerPoint, Merge PDF).
 * Every journey ends by exporting a real file and checking its exact sequence.
 * Mobile journeys use Chromium touch emulation (CDP touch events), not physical devices.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import {
  decodePDFRawStream,
  PDFArray,
  PDFDocument,
  PDFRawStream,
} from "pdf-lib";

const DOCS = path.resolve(__dirname, "../fixtures/docs");
const doc = (name: string) => path.join(DOCS, name);

/* ------------------------------------------------------------------ helpers */

async function open(page: Page, tool: string, files: string[], count: number) {
  await page.goto(`/tools/${tool}`);
  await page.getByTestId("file-input").setInputFiles(files.map(doc));
  await expect(page.getByTestId("organizer")).toBeVisible();
  // Generous: four parallel browsers render previews at once.
  await expect(page.getByTestId("org-item")).toHaveCount(count, {
    timeout: 60_000,
  });
}

/**
 * Short labels: "A07" / "B12" for the two numbered fixtures, "X3" for page 3 of any
 * other file, "blank" for an inserted blank.
 */
const short = (label: string) => {
  if (label === "blank") return "blank";
  const [file, n] = label.split("#");
  if (/12a/.test(file!)) return `A${n!.padStart(2, "0")}`;
  if (/12b/.test(file!)) return `B${n!.padStart(2, "0")}`;
  return `X${n}`;
};
async function seq(page: Page): Promise<string[]> {
  const raw = await page
    .getByTestId("org-item")
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-label") ?? ""));
  return raw.map(short);
}
/** What an exported file shows for each label: other files' pages have no A/B title. */
const asExported = (s: string[]) =>
  s.map((l) => (l.startsWith("X") ? "blank" : l));

const initial = [
  ...Array.from({ length: 12 }, (_, i) => `A${String(i + 1).padStart(2, "0")}`),
  ...Array.from({ length: 12 }, (_, i) => `B${String(i + 1).padStart(2, "0")}`),
];

const card = (page: Page, position: number) =>
  page.getByTestId("org-card").nth(position - 1);
const item = (page: Page, position: number) =>
  page.getByTestId("org-item").nth(position - 1);

for (const kind of ["pptx", "pdf"] as const)
  test("Assistant original source order " + kind, async ({ page }, info) => {
    const ppt = kind === "pptx";
    await page.goto("/assistant");
    await page
      .getByTestId("file-input")
      .setInputFiles(
        ["a", "b"].map((x) =>
          doc((ppt ? "deck" : "pages") + "-12" + x + "." + kind),
        ),
      );
    await expect(page.getByTestId("org-item")).toHaveCount(24, {
      timeout: 60000,
    });
    const run = async (s: string) => {
      await page.getByTestId("command").fill(s);
      await page.getByTestId("command-run").click();
    };
    await run(
      ppt
        ? "Merge both presentations and move the fourth slide of the second presentation to position two."
        : "Merge both PDFs and move the fourth page of the second PDF to position two.",
    );
    const expected = initial.filter((x) => x !== "B04");
    expected.splice(1, 0, "B04");
    expect(await seq(page)).toEqual(expected);
    await run(ppt ? "Remove slides 3 through 6" : "Remove pages 3 through 6");
    expect(await seq(page)).toHaveLength(20);
    await run("Undo the last change.");
    expect(await seq(page)).toEqual(expected);
    await run(
      ppt
        ? "Insert a blank slide after slide 7."
        : "Insert a blank page after page 7.",
    );
    expect((await seq(page))[7]).toBe("blank");
    await run("Undo");
    await run(ppt ? "Reverse the slide order." : "Reverse the page order.");
    expect(await seq(page)).toEqual([...expected].reverse());
    await run("Undo");
    await run(
      ppt
        ? "Move the last slide to the beginning."
        : "Move the last page to the beginning.",
    );
    expect((await seq(page))[0]).toBe("B12");
    await run("Undo");
    await card(page, 3).click({ button: "right" });
    await page.getByTestId("org-menu-move").click();
    await page.getByTestId("org-move-input").fill("1");
    await page.getByTestId("org-move-confirm").click();
    expect((await seq(page))[0]).toBe(expected[2]);
    await run("Undo");
    expect(await seq(page)).toEqual(expected);
    await page.getByTestId("org-export").click();
    await expect(page.getByTestId("result")).toBeVisible();
    const out = await download(page, info);
    expect(
      ppt
        ? pptxSequence(out.bytes).labels
        : (await pdfSequence(out.bytes)).map((x) => x.label),
    ).toEqual(expected);
  });

/** Mouse drag from one card onto another, with intermediate moves like a real pointer. */
async function mouseDrag(page: Page, from: Locator, to: Locator) {
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 8, {
    steps: 4,
  });
  await expect(page.getByTestId("org-drag-overlay")).toBeVisible();
  const b = (await to.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 24 });
  await page.waitForTimeout(200);
  await page.mouse.up();
  await expect(page.getByTestId("org-drag-overlay")).toHaveCount(0);
}

async function download(
  page: Page,
  info: TestInfo,
  scope: Page | Locator = page,
) {
  const [dl] = await Promise.all([
    page.waitForEvent("download"),
    scope.getByTestId("download").locator("visible=true").first().click(),
  ]);
  const out = info.outputPath(dl.suggestedFilename());
  await dl.saveAs(out);
  return {
    name: dl.suggestedFilename(),
    bytes: new Uint8Array(await readFile(out)),
  };
}

function relsOf(
  f: Record<string, Uint8Array>,
  p: string,
  internalOnly = false,
) {
  const out = new Map<string, string>();
  if (!f[p]) return out;
  for (const m of strFromU8(f[p]).matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const a = Object.fromEntries(
      [...m[1]!.matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]]),
    );
    if (internalOnly && a.TargetMode === "External") continue;
    out.set(a.Id!, a.Target!);
  }
  return out;
}

/** Slide labels of an exported PPTX in slide-list order, plus any dangling relationships. */
function pptxSequence(bytes: Uint8Array) {
  const f = unzipSync(bytes);
  const pres = strFromU8(f["ppt/presentation.xml"]!);
  const rels = relsOf(f, "ppt/_rels/presentation.xml.rels");
  const problems: string[] = [];
  const labels = [...pres.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map(
    (m) => {
      const part = new URL(
        rels.get(m[1]!)!,
        "http://x/ppt/presentation.xml",
      ).pathname.slice(1);
      const xml = strFromU8(f[part]!);
      const relPath = part.replace(/([^/]+)$/, "_rels/$1.rels");
      for (const [, t] of relsOf(f, relPath, true)) {
        const resolved = new URL(t, `http://x/${part}`).pathname.slice(1);
        if (!f[resolved]) problems.push(`${part} → ${t}`);
      }
      return /<a:t>Slide ([AB]\d\d)<\/a:t>/.exec(xml)?.[1] ?? "blank";
    },
  );
  return { labels, problems };
}

/** Page labels of an exported PDF from its text operators (pdf-lib writes hex strings). */
async function pdfSequence(bytes: Uint8Array) {
  const d = await PDFDocument.load(bytes);
  return d.getPages().map((p) => {
    const c = p.node.Contents();
    const streams =
      c instanceof PDFArray ? c.asArray().map((r) => d.context.lookup(r)) : [c];
    const text = streams
      .map((s) =>
        s instanceof PDFRawStream
          ? strFromU8(decodePDFRawStream(s).decode())
          : "",
      )
      .join("");
    const words = [...text.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map((m) =>
      Buffer.from(m[1]!, "hex").toString("latin1"),
    );
    return {
      label: words.find((w) => /^[AB]\d\d$/.test(w)) ?? "blank",
      rotation: p.getRotation().angle,
      size: p.getSize(),
    };
  });
}

/* ------------------------------------------------------------------ desktop */
test("Assistant 54 coordinated moves and follow up", async ({ page }, info) => {
  execFileSync(process.execPath, ["--import", "tsx", "scripts/decks54.ts"]);
  await page.goto("/assistant");
  await page
    .getByTestId("file-input")
    .setInputFiles([doc("deck-31.pptx"), doc("deck-23.pptx")]);
  await expect(page.getByTestId("org-item")).toHaveCount(54);
  const run = async (t: string) => {
    await page.getByTestId("command").fill(t);
    await page.getByTestId("command-run").click();
  };
  const labels = () =>
    page
      .getByTestId("org-item")
      .evaluateAll((nodes) => nodes.map((el) => el.getAttribute("data-label")));
  const before = await labels();
  await run("Mvoe 48th slde to 41st and 5th slide to 17th");
  const first = await labels();
  expect(first[40]).toBe(before[47]);
  expect(first[16]).toBe(before[4]);
  await run("Actually move it to position 6 instead.");
  expect((await labels())[5]).toBe(before[4]);
  await run("Undo that.");
  expect(await labels()).toEqual(first);
  await run("Undo that.");
  expect(await labels()).toEqual(before);
  await run("move the 48th slide to 41st and 5th slide to 17th");
  await page.getByTestId("org-export").click();
  await expect(page.getByTestId("result")).toBeVisible();
  const sequence = pptxSequence((await download(page, info)).bytes);
  const expected = Array.from(
    { length: 54 },
    (_, i) =>
      (i < 31 ? "A" : "B") + String(i < 31 ? i + 1 : i - 30).padStart(2, "0"),
  ).filter((n) => !["B17", "A05"].includes(n));
  expected.splice(16, 0, "A05");
  expected.splice(40, 0, "B17");
  expect(sequence.problems).toEqual([]);
  expect(sequence.labels).toEqual(expected);
});

test.describe("desktop", () => {
  test.use({ viewport: { width: 1440, height: 1500 } });

  test("PowerPoint: full acceptance journey, exported in the exact sequence", async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    await open(
      page,
      "merge-powerpoint",
      ["deck-12a.pptx", "deck-12b.pptx"],
      24,
    );
    expect(await seq(page)).toEqual(initial);
    await page.getByTestId("org-cols-6").click();
    // Previews keep the slides' own aspect ratios (16:9 and 4:3).
    const ra = (await item(page, 1).getByTestId("org-frame").boundingBox())!;
    const rb = (await item(page, 13).getByTestId("org-frame").boundingBox())!;
    expect(ra.width / ra.height).toBeCloseTo(16 / 9, 1);
    expect(rb.width / rb.height).toBeCloseTo(4 / 3, 1);

    // Drag B07 (position 19) to position 3; neighbours shift.
    await mouseDrag(page, card(page, 19), card(page, 3));
    let s = await seq(page);
    expect(s.slice(0, 5)).toEqual(["A01", "A02", "B07", "A03", "A04"]);
    expect(s.slice(17, 20)).toEqual(["B05", "B06", "B08"]);
    await expect(item(page, 3).getByTestId("org-position")).toHaveText("3");

    // Escape cancels a drag without changing anything.
    const before = await seq(page);
    await card(page, 1).scrollIntoViewIfNeeded();
    const a = (await card(page, 1).boundingBox())!;
    await page.mouse.move(a.x + 40, a.y + 40);
    await page.mouse.down();
    await page.mouse.move(a.x + 300, a.y + 200, { steps: 12 });
    await expect(page.getByTestId("org-drag-overlay")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect(await seq(page)).toEqual(before);

    // Delete A10 with its quick action.
    const a10 = (await seq(page)).indexOf("A10") + 1;
    await item(page, a10).hover();
    await item(page, a10).getByTestId("org-quick-delete").click();
    await expect(page.getByTestId("org-item")).toHaveCount(23);
    expect(await seq(page)).not.toContain("A10");

    // Insert a blank slide at position 8 with the "+" between cards.
    await item(page, 8).hover();
    await page.locator('[data-testid="org-insert"][data-position="7"]').click();
    await page.getByTestId("org-insert-blank").click();
    expect((await seq(page))[7]).toBe("blank");

    // Duplicate a selected slide.
    await card(page, 2).click();
    await page.getByTestId("org-dup-selected").click();
    expect((await seq(page)).slice(0, 3)).toEqual(["A01", "A02", "A02"]);

    // Select three slides (Ctrl-click) and drag them together to the start.
    s = await seq(page);
    const picks = ["A11", "A12", "B12"].map((l) => s.indexOf(l) + 1);
    await card(page, picks[0]!).click();
    await card(page, picks[1]!).click({ modifiers: ["Control"] });
    await card(page, picks[2]!).click({ modifiers: ["Control"] });
    await expect(page.getByTestId("org-selected-count")).toHaveText(
      "3 selected",
    );
    await mouseDrag(page, card(page, picks[0]!), card(page, 1));
    expect((await seq(page)).slice(0, 4)).toEqual(["A11", "A12", "B12", "A01"]);

    // Right-click menu → Move to position, with validation.
    s = await seq(page);
    const b03 = s.indexOf("B03") + 1;
    await card(page, b03).click();
    await card(page, b03).click({ button: "right" });
    await expect(page.getByTestId("org-menu")).toBeVisible();
    await page.getByTestId("org-menu-move").click();
    await expect(page.getByTestId("org-move-dialog")).toContainText(
      `Position ${b03} of 25`,
    );
    await page.getByTestId("org-move-input").fill("26");
    await page.getByTestId("org-move-confirm").click();
    await expect(page.getByTestId("org-move-dialog")).toContainText(
      "from 1 to 25",
    );
    await page.getByTestId("org-move-input").fill("2");
    await page.getByTestId("org-move-confirm").click();
    expect((await seq(page))[1]).toBe("B03");

    // Keyboard drag: Space picks up, arrows move, Space drops.
    s = await seq(page);
    await card(page, 1).focus();
    await page.keyboard.press("Space");
    await expect(page.getByTestId("org-drag-overlay")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByText("Over position 2.", { exact: true }),
    ).toBeAttached();
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByText("Over position 3.", { exact: true }),
    ).toBeAttached();
    await page.keyboard.press("Space");
    await expect.poll(async () => (await seq(page))[2]).toBe(s[0]);

    // Undo twice, redo twice.
    const done = await seq(page);
    await page.getByTestId("org-undo").click();
    await page.getByTestId("org-undo").click();
    expect(await seq(page)).not.toEqual(done);
    await page.getByTestId("org-redo").click();
    await page.getByTestId("org-grid").click({ position: { x: 2, y: 2 } }); // focus leaves the cards
    await page.keyboard.press("Control+Shift+Z");
    await expect.poll(() => seq(page)).toEqual(done);

    // Preview follows the merged order.
    await card(page, 2).dblclick();
    const [file, n] = (await item(page, 2).getAttribute("data-label"))!.split(
      "#",
    );
    await expect(page.getByTestId("org-preview-info")).toContainText(
      `${file}, slide ${n}`,
    );
    await page.getByTestId("org-preview-next").click();
    await expect(page.getByTestId("org-preview-dialog")).toContainText(
      "Slide 3 of 25",
    );
    await expect(page.getByTestId("org-preview-note")).toContainText(
      "Simplified preview",
    );
    await page.keyboard.press("Escape");

    // Export and verify the file itself.
    await page.getByTestId("org-name").fill("Combined deck");
    await page.getByTestId("org-export").click();
    await expect(page.getByTestId("result")).toBeVisible({ timeout: 90_000 });
    const out = await download(page, info);
    expect(out.name).toBe("Combined deck.pptx");
    const { labels, problems } = pptxSequence(out.bytes);
    expect(labels).toHaveLength(25);
    expect(labels).toEqual(done);
    expect(problems).toEqual([]);
    // Labels above were read from <a:t> text runs in each slide's XML: the slides are
    // still editable text, not pictures.

    // Back to the organizer keeps the arrangement.
    await page.getByTestId("result-adjust").click();
    expect(await seq(page)).toEqual(done);
  });

  test("PowerPoint: sources, filter, remove + undo, export selected only", async ({
    page,
  }, info) => {
    await open(
      page,
      "merge-powerpoint",
      ["deck-12a.pptx", "deck-12b.pptx"],
      24,
    );
    const sources = page.getByTestId("org-source");
    await expect(sources).toHaveCount(2);
    await expect(sources.nth(1)).toContainText("12 of 12 slides");

    await sources.nth(1).getByTestId("org-source-filter").click();
    await expect(page.getByTestId("org-filter-banner")).toBeVisible();
    await expect(page.getByTestId("org-item")).toHaveCount(12);
    await expect(item(page, 1).getByTestId("org-position")).toHaveText("13");
    await page
      .getByTestId("org-filter-banner")
      .getByRole("button", { name: "Show all" })
      .click();

    await sources.nth(0).getByTestId("org-source-remove").click();
    await expect(page.getByTestId("org-item")).toHaveCount(12);
    await page.getByTestId("org-toast-undo").click();
    await expect(page.getByTestId("org-item")).toHaveCount(24);
    expect(await seq(page)).toEqual(initial);

    await card(page, 20).click();
    await card(page, 4).click({ modifiers: ["Control"] });
    await page.getByTestId("org-export-selected").click();
    await expect(page.getByTestId("result")).toBeVisible({ timeout: 90_000 });
    const out = await download(page, info);
    expect(out.name).toBe("deck-12a-merged-selection.pptx");
    expect(pptxSequence(out.bytes).labels).toEqual(["A04", "B08"]);
  });

  test("PowerPoint: import chosen slides from another file at an exact position", async ({
    page,
  }) => {
    await open(page, "merge-powerpoint", ["deck-12a.pptx"], 12);
    await card(page, 2).click({ button: "right" });
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("org-menu-import-after").click();
    await (await chooser).setFiles(doc("deck-b.pptx"));
    await expect(page.getByTestId("org-import-dialog")).toBeVisible();
    await page.getByTestId("org-import-some").click();
    await page.getByTestId("org-pick").nth(1).click();
    await page.getByTestId("org-pick").nth(2).click();
    await page.getByTestId("org-import-confirm").click();
    await expect(page.getByTestId("org-item")).toHaveCount(14);
    const labels = await page
      .getByTestId("org-item")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-label")));
    expect(labels.slice(1, 5)).toEqual([
      "deck-12a.pptx#2",
      "deck-b.pptx#2",
      "deck-b.pptx#3",
      "deck-12a.pptx#3",
    ]);
  });

  test("PDF: drag, rotate, blank A4 page, duplicate; export keeps order, sizes and rotation", async ({
    page,
  }, info) => {
    test.setTimeout(150_000);
    await open(page, "merge-pdf", ["pages-12a.pdf", "pages-12b.pdf"], 24);
    await page.getByTestId("org-cols-6").click();
    await expect(item(page, 1).locator("img")).toBeVisible();
    await mouseDrag(page, card(page, 19), card(page, 3));
    expect((await seq(page)).slice(0, 4)).toEqual(["A01", "A02", "B07", "A03"]);

    // Rotate B07 clockwise twice (quick action), then counter-clockwise once from the menu.
    await item(page, 3).hover();
    const rot = item(page, 3).getByRole("button", {
      name: "Rotate page 3 clockwise",
    });
    await rot.click();
    await rot.click();
    await card(page, 3).click({ button: "right" });
    await page.getByTestId("org-menu-rotate-ccw").click();

    // Blank A4 page at position 5.
    await card(page, 4).click({ button: "right" });
    await page.getByTestId("org-menu-blank-after").click();
    await page
      .getByTestId("org-blank-dialog")
      .getByLabel("A4 (210 × 297 mm)")
      .check();
    await page.getByTestId("org-blank-confirm").click();
    expect((await seq(page))[4]).toBe("blank");

    // Duplicate A01 with Ctrl+D.
    await card(page, 1).click();
    await page.keyboard.press("Control+d");
    const expected = await seq(page);
    expect(expected.slice(0, 2)).toEqual(["A01", "A01"]);

    await page.getByTestId("org-export").click();
    await expect(page.getByTestId("result")).toBeVisible({ timeout: 90_000 });
    const out = await download(page, info);
    const pages = await pdfSequence(out.bytes);
    expect(pages).toHaveLength(26);
    expect(pages.map((p) => p.label)).toEqual(expected);
    expect(pages[expected.indexOf("B07")]!.rotation).toBe(90);
    const blank = pages[expected.indexOf("blank")]!;
    expect(blank.size.width).toBeCloseTo(595.28, 1);
    expect(blank.size.height).toBeCloseTo(841.89, 1);
    expect(pages[expected.indexOf("B08")]!.size).toEqual({
      width: 792,
      height: 612,
    });
  });

  test("PDF: a damaged file is reported and the others still load", async ({
    page,
  }) => {
    await page.goto("/tools/merge-pdf");
    await page
      .getByTestId("file-input")
      .setInputFiles([doc("broken.pdf"), doc("text-3p.pdf")]);
    await expect(page.getByTestId("org-item")).toHaveCount(3, {
      timeout: 30_000,
    });
    await expect(page.getByTestId("org-toast")).toContainText("broken.pdf");
    await expect(page.getByTestId("org-source")).toHaveCount(1);
  });
});

/* ------------------------------------------------------------------ mobile (touch emulation) */

async function touch(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (
    type: "touchStart" | "touchMove" | "touchEnd",
    x?: number,
    y?: number,
  ) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x === undefined ? [] : [{ x, y: y! }],
    });
  return {
    async longPressDrag(
      from: Locator,
      to: { x: number; y: number },
      hold = 450,
    ) {
      const a = (await from.boundingBox())!;
      const x0 = a.x + a.width / 2;
      const y0 = a.y + a.height / 2;
      await send("touchStart", x0, y0);
      await page.waitForTimeout(hold);
      const steps = 20;
      for (let i = 1; i <= steps; i++)
        await send(
          "touchMove",
          x0 + ((to.x - x0) * i) / steps,
          y0 + ((to.y - y0) * i) / steps,
        );
    },
    move: (x: number, y: number) => send("touchMove", x, y),
    end: () => send("touchEnd"),
    /** A quick finger swipe (no hold): the browser should scroll, not start a drag. */
    async swipeUp(x: number, y: number, distance: number) {
      await send("touchStart", x, y);
      for (let i = 1; i <= 10; i++) {
        await send("touchMove", x, y - (distance * i) / 10);
        await page.waitForTimeout(16);
      }
      await send("touchEnd");
    },
  };
}

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);
/** Scrolls so the item sits just below the sticky header and toolbar. */
const pinTop = (page: Page, position: number) =>
  item(page, position).evaluate((e) =>
    window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 130),
  );

for (const kind of ["pptx", "pdf"] as const) {
  const tool = kind === "pptx" ? "merge-powerpoint" : "merge-pdf";
  const files =
    kind === "pptx"
      ? ["deck-12a.pptx", "deck-12b.pptx"]
      : ["pages-12a.pdf", "pages-12b.pdf"];
  const extra = kind === "pptx" ? "deck-a.pptx" : "text-3p.pdf";
  const extraCount = kind === "pptx" ? 4 : 3;

  test.describe(`mobile 390px ${kind}`, () => {
    test.use({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });

    test(`${kind}: layout, scrolling, long-press drag, auto-scroll`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      await open(page, tool, files, 24);
      // Two columns, no horizontal overflow, true aspect ratios.
      const cols = await page
        .getByTestId("org-grid")
        .evaluate(
          (g) => getComputedStyle(g).gridTemplateColumns.split(" ").length,
        );
      expect(cols).toBe(2);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      const f1 = (await item(page, 1).getByTestId("org-frame").boundingBox())!;
      const f13 = (await item(page, 13)
        .getByTestId("org-frame")
        .boundingBox())!;
      if (kind === "pptx") {
        expect(f1.width / f1.height).toBeCloseTo(16 / 9, 1);
        expect(f13.width / f13.height).toBeCloseTo(4 / 3, 1);
      } else {
        expect(f1.width / f1.height).toBeCloseTo(595.28 / 841.89, 1);
        expect(f13.width / f13.height).toBeCloseTo(792 / 612, 1);
      }

      const t = await touch(page);
      // A normal swipe over the cards scrolls the page and moves nothing.
      await item(page, 3).scrollIntoViewIfNeeded();
      const y0 = await scrollY(page);
      const box = (await card(page, 3).boundingBox())!;
      await t.swipeUp(box.x + box.width / 2, box.y + 40, 300);
      await expect.poll(() => scrollY(page)).toBeGreaterThan(y0 + 100);
      expect(await seq(page)).toEqual(initial);
      await expect(page.getByTestId("org-drag-overlay")).toHaveCount(0);

      // Let inertial scrolling settle before the tap (a tap during a fling stops it).
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            let last = window.scrollY,
              stable = 0;
            function frame() {
              stable = last === window.scrollY ? stable + 1 : 0;
              last = window.scrollY;
              if (stable >= 5) resolve();
              else requestAnimationFrame(frame);
            }
            requestAnimationFrame(frame);
          }),
      );
      await pinTop(page, 2);
      await card(page, 2).tap();
      await expect(item(page, 2)).toHaveAttribute("data-selected", "true");
      await page.getByTestId("org-mobile-clear").tap();

      // Long-press lifts the card; dragging across rows moves it; no context menu appears.
      await pinTop(page, 1);
      const target = (await card(page, 4).boundingBox())!;
      await t.longPressDrag(card(page, 1), {
        x: target.x + target.width / 2,
        y: target.y + target.height / 2,
      });
      await expect(page.getByTestId("org-drag-overlay")).toBeVisible();
      await page.waitForTimeout(250);
      await t.end();
      await expect(page.getByTestId("org-drag-overlay")).toHaveCount(0);
      await expect(page.getByTestId("org-menu")).toHaveCount(0);
      let s = await seq(page);
      expect(s[0]).toBe("A02");
      expect(s.indexOf("A01")).toBe(3);

      // Auto-scroll: hold a dragged card near the bottom edge and the page scrolls.
      await pinTop(page, 1);
      const before = await scrollY(page);
      await t.longPressDrag(card(page, 1), { x: 195, y: 790 });
      for (let i = 0; i < 25; i++) {
        await t.move(195, 795 + (i % 2));
        await page.waitForTimeout(60);
      }
      expect(await scrollY(page)).toBeGreaterThan(before + 150);
      await t.end();
      s = await seq(page);
      expect(s.indexOf("A02")).toBeGreaterThan(3);
    });

    test(`${kind}: menu, one-tap delete, blank, add file, selection mode, undo, move, export`, async ({
      page,
    }, info) => {
      test.setTimeout(150_000);
      await open(page, tool, files, 24);

      // Three-dot menu (bottom sheet) → duplicate.
      await item(page, 1).getByTestId("org-more").tap();
      await expect(page.getByTestId("org-menu")).toBeVisible();
      await page.getByTestId("org-menu-duplicate").tap();
      await expect(page.getByTestId("org-item")).toHaveCount(25);

      // One-tap delete on the card.
      await item(page, 2).getByTestId("org-touch-delete").tap();
      await expect(page.getByTestId("org-item")).toHaveCount(24);
      expect(await seq(page)).toEqual(initial);

      // Blank item after position 2.
      await item(page, 2).getByTestId("org-more").tap();
      await page.getByTestId("org-menu-blank-after").tap();
      if (kind === "pdf") await page.getByTestId("org-blank-confirm").tap();
      expect((await seq(page))[2]).toBe("blank");

      // Add another file.
      await page.getByTestId("org-add-input").setInputFiles(doc(extra));
      await expect(page.getByTestId("org-item")).toHaveCount(25 + extraCount, {
        timeout: 30_000,
      });

      // Selection mode: tap two cards, delete both.
      await page.getByTestId("org-mobile-clear").tap(); // the new blank was selected
      await page.getByTestId("org-select-mode").tap();
      await card(page, 4).tap();
      await card(page, 5).tap();
      await expect(page.getByTestId("org-mobile-selection")).toContainText(
        "2 selected",
      );
      await page.getByTestId("org-mobile-delete").tap();
      await expect(page.getByTestId("org-item")).toHaveCount(23 + extraCount);

      // Undo / redo buttons.
      await page.getByTestId("org-undo").tap();
      await expect(page.getByTestId("org-item")).toHaveCount(25 + extraCount);
      await page.getByTestId("org-redo").tap();
      await expect(page.getByTestId("org-item")).toHaveCount(23 + extraCount);

      // Move one item to the front via the selection bar.
      await page.getByTestId("org-select-mode").tap();
      await card(page, 10).tap();
      const moved = (await seq(page))[9];
      await page.getByTestId("org-mobile-move").tap();
      await page.getByTestId("org-move-input").fill("1");
      await page.getByTestId("org-move-confirm").tap();
      const expected = await seq(page);
      expect(expected[0]).toBe(moved);

      // The fixed export bar sits at the bottom and doesn't cover the last tile.
      await page.evaluate(() =>
        window.scrollTo(0, document.documentElement.scrollHeight),
      );
      await page.getByTestId("org-add-tile").scrollIntoViewIfNeeded();
      const bar = (await page.getByTestId("org-mobile-bar").boundingBox())!;
      expect(Math.round(bar.y + bar.height)).toBe(844);
      const last = (await page.getByTestId("org-add-tile").boundingBox())!;
      expect(last.y + last.height).toBeLessThanOrEqual(bar.y + 1);
      await expect(page.getByTestId("org-mobile-total")).toHaveText(
        `${expected.length} ${kind === "pptx" ? "slides" : "pages"}`,
      );

      await page.getByTestId("org-mobile-export").tap();
      const dialog = page.getByTestId("org-export-dialog");
      await expect(dialog.getByTestId("result")).toBeVisible({
        timeout: 90_000,
      });
      const out = await download(page, info, dialog);
      if (kind === "pptx") {
        const { labels, problems } = pptxSequence(out.bytes);
        expect(problems).toEqual([]);
        expect(labels).toEqual(asExported(expected));
      } else {
        const pages = await pdfSequence(out.bytes);
        expect(pages.map((p) => p.label)).toEqual(asExported(expected));
      }
    });
  });
}
