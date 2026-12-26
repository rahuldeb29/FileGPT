/**
 * Drives real workflows on a running site and records screens, timings, replies and errors.
 *   npx tsx --tsconfig tsconfig.json scripts/audit-web.ts http://127.0.0.1:3200 test-results/audit [name regex]
 * Prints one JSON row per flow. Timings include the interface, so compare runs from one machine.
 */
import { chromium, type Page, type BrowserContext } from "@playwright/test";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { photoPdf, qaBlue, qaRed } from "../tests/qaFixtures";

const [base = "http://127.0.0.1:3200", out = "shots", only = ""] =
  process.argv.slice(2);
const F = "tests/fixtures/";
mkdirSync(out, { recursive: true });
type Up = { name: string; mimeType: string; buffer: Buffer };
const file = (p: string, mimeType: string): Up => ({
  name: p.split("/").pop()!,
  mimeType,
  buffer: readFileSync(F + p),
});
const PDF = "application/pdf",
  DOCX =
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  PPTX =
    "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const rows: Record<string, unknown>[] = [];

async function main() {
  const [a, b, c] = await Promise.all([
    photoPdf("ascii85-dct", { width: 1200, height: 800 }),
    qaBlue(),
    qaRed(),
  ]);
  const qa: Up[] = [
    { name: "qa-A.pdf", mimeType: PDF, buffer: a },
    { name: "qa-blue.jpg", mimeType: "image/jpeg", buffer: b },
    { name: "qa-red.jpg", mimeType: "image/jpeg", buffer: c },
  ];
  const browser = await chromium.launch();
  const flows: [
    string,
    {
      size?: [number, number];
      dark?: boolean;
      files?: Up[];
      path?: string;
      say?: string[];
      act?: (p: Page, shot: (n: string) => Promise<void>) => Promise<void>;
    },
  ][] = [
    [
      "home",
      {
        act: async (p, shot) => {
          await p.keyboard.press("Control+k");
          await p.waitForTimeout(500);
          await shot("palette");
          await p.keyboard.type("compress");
          await p.waitForTimeout(400);
          await shot("palette-typed");
        },
      },
    ],
    ["home-dark", { dark: true }],
    ["home-1366", { size: [1366, 768] }],
    ["home-1920", { size: [1920, 1080] }],
    ["home-390", { size: [390, 844] }],
    ["pdf-added", { files: [file("docs/text-5p.pdf", PDF)] }],
    ["mixed-added", { files: qa }],
    ["mixed-added-390", { files: qa, size: [390, 844] }],
    [
      "compress-target",
      {
        files: [qa[0]!],
        say: ["make this pdf less than 200kb without making it blurry"],
      },
    ],
    [
      "insert-merge",
      {
        files: qa,
        say: [
          "add the blue image as page 2 and the red one as page 5 and keep it under 700 KB",
        ],
      },
    ],
    [
      "to-word",
      { files: [file("docs/text-3p.pdf", PDF)], say: ["convert to word"] },
    ],
    [
      "word-to-pdf",
      { files: [file("docs/report-a.docx", DOCX)], say: ["convert to pdf"] },
    ],
    [
      "images-webp",
      {
        files: [qa[1]!, qa[2]!],
        say: ["convert all images to webp", "zip them"],
      },
    ],
    [
      "background",
      {
        files: [file("photo.jpg", "image/jpeg")],
        say: ["remove the background"],
      },
    ],
    ["failure", { files: [qa[0]!], say: ["compress to 2 kb"] }],
    ["unknown", { files: [qa[0]!], say: ["make it nice"] }],
    [
      "organizer",
      {
        path: "/tools/merge-powerpoint",
        files: [file("docs/deck-a.pptx", PPTX), file("docs/deck-b.pptx", PPTX)],
      },
    ],
    ["compress-pdf", { path: "/tools/compress-pdf", files: [qa[0]!] }],
    [
      "pdf-to-word",
      { path: "/tools/pdf-to-word", files: [file("docs/text-3p.pdf", PDF)] },
    ],
    [
      "edit-pdf",
      { path: "/tools/edit-pdf", files: [file("docs/text-3p.pdf", PDF)] },
    ],
    ["mcp", { path: "/mcp" }],
    ["mcp-dark", { path: "/mcp", dark: true }],
    ["compress-image", { path: "/tools/compress-image", files: [qa[1]!] }],
  ];
  // Every main screen at the sizes people use, light and dark. Only on request: "^view-".
  const sizes: [string, [number, number]][] = [
    ["1920", [1920, 1080]],
    ["1440", [1440, 900]],
    ["1366", [1366, 768]],
    ["820", [820, 1180]],
    ["390", [390, 844]],
  ];
  const screens: Record<string, (typeof flows)[number][1]> = {
    home: {},
    composer: { files: qa },
    result: {
      files: [qa[0]!],
      say: ["make this pdf less than 200kb"],
    },
    organizer: {
      path: "/tools/merge-powerpoint",
      files: [file("docs/deck-a.pptx", PPTX), file("docs/deck-b.pptx", PPTX)],
    },
    word: {
      path: "/tools/pdf-to-word",
      files: [file("docs/text-3p.pdf", PDF)],
    },
    mcp: { path: "/mcp" },
  };
  for (const [name, f] of Object.entries(screens))
    for (const [label, size] of sizes)
      for (const dark of [false, true])
        flows.push([
          `view-${name}-${label}${dark ? "-dark" : ""}`,
          { ...f, size, dark },
        ]);
  const run = async ([name, f]: (typeof flows)[number]) => {
    const [width, height] = f.size ?? [1440, 900];
    const ctx: BrowserContext = await browser.newContext({
      viewport: { width, height },
      colorScheme: f.dark ? "dark" : "light",
      acceptDownloads: true,
      hasTouch: width < 500,
      isMobile: width < 500,
    });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) =>
      errors.push("page: " + e.message.slice(0, 200)),
    );
    page.on(
      "console",
      (m) =>
        m.type() === "error" &&
        errors.push("console: " + m.text().slice(0, 200)),
    );
    await page.addInitScript(() =>
      localStorage.setItem("forge.mode", "Instant"),
    );
    const shot = async (n: string) => {
      await page.screenshot({ path: `${out}/${name}${n ? "." + n : ""}.png` });
    };
    const row: Record<string, unknown> = { flow: name };
    try {
      const t0 = Date.now();
      await page.goto(base + (f.path ?? "/"), { waitUntil: "load" });
      await page.waitForSelector("html[data-drop-ready]", {
        state: "attached",
        timeout: 60000,
      });
      row.readyMs = Date.now() - t0;
      if (f.files) {
        const t = Date.now();
        await page.getByTestId("file-input").first().setInputFiles(f.files);
        await page.waitForTimeout(300);
        await page
          .waitForFunction(
            () =>
              !/Checking|Identifying|Reading/.test(
                document.querySelector("main")?.textContent ?? "",
              ),
            null,
            { timeout: 60000 },
          )
          .catch(() => errors.push("never settled"));
        row.identifyMs = Date.now() - t;
        await page.waitForTimeout(1500);
      }
      await shot("");
      for (const [i, text] of (f.say ?? []).entries()) {
        const field = page.getByTestId("command").first();
        await field.fill(text);
        await page.waitForTimeout(300);
        const t = Date.now();
        await field.press("Enter");
        await page.waitForTimeout(350);
        if (!i) await shot("working");
        await page.waitForFunction(
          () =>
            !document.querySelector("[data-stop]") &&
            !/Applying your instruction/.test(document.body.innerText),
          null,
          { timeout: 150000 },
        );
        row["say" + i + "Ms"] = Date.now() - t;
        row["say" + i] = (
          await page.evaluate(() =>
            [
              ...document.querySelectorAll(
                "[data-testid=question],[role=alert],[data-testid=result],[data-testid=job-card],.job-card",
              ),
            ]
              .map((e) =>
                (e as HTMLElement).innerText.replace(/\s+/g, " ").slice(0, 260),
              )
              .filter(Boolean),
          )
        ).join(" || ");
        row["left" + i] = await field.inputValue().catch(() => "");
        await page.waitForTimeout(900);
        await shot("done" + i);
        await page.screenshot({
          path: `${out}/${name}.done${i}.full.png`,
          fullPage: true,
        });
      }
      if (f.act) await f.act(page, shot);
      row.overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      row.height = await page.evaluate(
        () => document.documentElement.scrollHeight,
      );
    } catch (e) {
      row.failed = String(e).slice(0, 300);
      await shot("failed").catch(() => {});
    }
    row.errors = errors;
    rows.push(row);
    console.log(JSON.stringify(row));
    await ctx.close();
  };
  const list = flows.filter(([n]) =>
    only ? new RegExp(only).test(n) : !n.startsWith("view-"),
  );
  // Three at a time keeps an eight-core machine responsive.
  await Promise.all(
    [0, 1, 2].map(async () => {
      for (let f; (f = list.shift());) await run(f);
    }),
  );
  writeFileSync(`${out}/rows.json`, JSON.stringify(rows, null, 1));
  await browser.close();
}
void main();
