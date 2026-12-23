// Synthetic PDFs for the Word fidelity benchmark (scripts/word-bench.ts).
// Chromium prints them, so fonts are embedded subsets with real kerning and
// justification. Nothing here is copied from a real person or company.
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument } from "pdf-lib";
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const lorem = [
  "The committee reviewed the annual maintenance plan and agreed that the older pumps should be replaced before the start of the monsoon season.",
  "Engineers compared three suppliers, checked delivery times against the construction calendar and recorded every assumption in a shared register.",
  "Several stations reported lower pressure during the evening, although the difference stayed within the limits set by the original design.",
  "Operators suggested moving the inspection to an earlier hour, because the morning shift has more staff and the road is less crowded.",
  "A short trial in two districts confirmed the estimate and showed that the new valves reduce leakage without affecting the flow downstream.",
  "The final report lists the open questions, the people responsible for each answer and the dates on which the work will be checked again.",
];
const text = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => lorem[(from + i) % 6]).join(" ");
const font = (file: string) =>
  readFileSync(join("public/latin-modern", file)).toString("base64");
const latin = (["regular", "bold", "italic", "bolditalic"] as const)
  .map(
    (v) =>
      `@font-face{font-family:LM;font-weight:${v.startsWith("bold") ? 700 : 400};font-style:${v.endsWith("italic") ? "italic" : "normal"};src:url(data:font/otf;base64,${font(`lmroman10-${v}.otf`)})}`,
  )
  .join("");

type Case = { name: string; css: string; body: string; footer?: boolean };
const job = (title: string, date: string, place: string, points: number[]) =>
  `<div class="row"><b>${title}</b><span>${date}</span></div><div class="row"><i>${place}</i><i>Remote</i></div><ul>${points.map((i) => `<li>${lorem[i]}</li>`).join("")}</ul>`;

const svg = (markup: string) => sharp(Buffer.from(markup));
const cases = async (): Promise<Case[]> => {
  const photo =
    "data:image/jpeg;base64," +
    (
      await svg(
        '<svg width="900" height="600"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#2a6f97"/><stop offset="1" stop-color="#f2b56b"/></linearGradient></defs><rect width="900" height="600" fill="url(#g)"/><circle cx="650" cy="180" r="90" fill="#fff3c4"/><path d="M0 600L260 260 460 480 620 330 900 600z" fill="#1d3b36"/></svg>',
      )
        .jpeg({ quality: 88 })
        .toBuffer()
    ).toString("base64");
  const logo =
    "data:image/png;base64," +
    (
      await svg(
        '<svg width="240" height="240"><circle cx="120" cy="120" r="110" fill="#b3402a"/><path d="M70 150L120 60l50 90z" fill="#fff"/></svg>',
      )
        .png()
        .toBuffer()
    ).toString("base64");
  return [
    {
      name: "latin-resume",
      css: `${latin}@page{size:Letter;margin:.5in}body{font:10.95pt/13.6pt LM}h1{font-size:24.8pt;line-height:30pt;text-align:center}.c{text-align:center;font-size:10pt}h2{font-size:12pt;font-weight:400;border-bottom:.4pt solid #000;margin:9pt 0 4pt;line-height:15pt}.row{display:flex;justify-content:space-between;margin-left:10pt}ul{margin:2pt 0 5pt 26pt}li{font-size:10pt;line-height:12pt;margin-bottom:1.5pt}`,
      body: `<h1>Arun Sample</h1><p class="c">555 010 0199 | <a href="mailto:arun@example.org">arun@example.org</a> | <a href="https://example.org/arun">example.org/arun</a></p><h2>Education</h2><div class="row"><b>Example Institute of Technology</b><span>Agartala, India</span></div><div class="row"><i>Bachelor of Technology in Computer Science</i><i>Aug. 2018 – May 2022</i></div><h2>Experience</h2>${job("Software Engineer", "June 2022 – Present", "Northern Water Board", [0, 1, 2])}${job("Research Assistant", "Jan. 2021 – May 2022", "Example Institute", [3, 4])}<h2>Projects</h2>${job("Pressure Monitor", "2021", "Python, Flask, PostgreSQL", [5, 0])}<h2>Technical Skills</h2><p style="margin-left:10pt"><b>Languages</b>: Java, Python, SQL, JavaScript, TypeScript<br><b>Tools</b>: Git, Docker, Linux, PostgreSQL</p>`,
    },
    {
      name: "sidebar-resume",
      css: `@page{size:A4;margin:0}body{font:9.8pt/13.4pt Calibri;display:flex;min-height:297mm}aside{width:66mm;background:#1f3d4d;color:#fff;padding:14mm 8mm}main{flex:1;padding:14mm 12mm 10mm 10mm}h1{font-size:25pt;line-height:29pt;color:#1f3d4d}h2{font-size:12.5pt;margin:13pt 0 5pt;text-transform:uppercase;letter-spacing:.8pt}main h2{color:#1f3d4d;border-bottom:1pt solid #9db4bf}aside p,aside li{font-size:9.2pt;line-height:14.6pt}ul{padding-left:11pt}.row{display:flex;justify-content:space-between}aside img{width:34mm;height:34mm}`,
      body: `<aside><img src="${logo}"><h2>Contact</h2><p>12 Lake Road, Agartala</p><p>555 010 0111</p><p>mira@example.org</p><h2>Skills</h2><ul><li>Project planning</li><li>Budget control</li><li>Data analysis</li><li>Public speaking</li><li>Process design</li></ul><h2>Languages</h2><p>English, fluent</p><p>Bengali, native</p><p>Hindi, working</p></aside><main><h1>Mira Example</h1><p style="font-size:13pt;color:#5a6f78">Operations Manager</p><h2>Profile</h2><p>${text(0, 2)}</p><h2>Employment</h2>${job("Operations Manager", "2019 – 2024", "Lakeside Logistics", [1, 3])}${job("Team Lead", "2015 – 2019", "Harbour Freight", [4, 5])}<h2>Education</h2><div class="row"><b>MSc Industrial Engineering</b><span>2014</span></div><p>Example University</p></main>`,
    },
    {
      name: "article-columns",
      css: `@page{size:A4;margin:20mm 18mm}body{font:10pt/12.6pt "Times New Roman"}h1{font-size:19pt;line-height:23pt;text-align:center}.c{text-align:center;margin:6pt 0 12pt;font-style:italic}.cols{columns:2;column-gap:7mm;text-align:justify}h2{font-size:11.5pt;margin:9pt 0 4pt;text-align:left}p+p{text-indent:12pt}`,
      body: `<h1>Leakage in Regional Water Networks</h1><p class="c">A. Sample and M. Example, Example Institute</p><div class="cols"><h2>Abstract</h2><p>${text(0, 3)}</p><h2>1. Introduction</h2><p>${text(2, 4)}</p><p>${text(5, 4)}</p><h2>2. Method</h2><p>${text(1, 5)}</p><p>${text(4, 4)}</p><h2>3. Results</h2><p>${text(3, 5)}</p><p>${text(0, 6)}</p><h2>4. Discussion</h2><p>${text(2, 5)}</p></div>`,
    },
    {
      name: "report-headers",
      css: `@page{size:A4;margin:28mm 22mm 24mm}body{font:11pt/15.5pt Cambria}h1{font-size:21pt;line-height:26pt;color:#234;margin-bottom:10pt}h2{font-size:14pt;color:#2b5c84;margin:14pt 0 6pt}p{margin-bottom:8pt;text-align:justify}ol,ul{margin:0 0 8pt 22pt}`,
      footer: true,
      body: `<h1>Annual Maintenance Report</h1><p>${text(0, 4)}</p><h2>Scope of work</h2><p>${text(3, 5)}</p><ol><li>Replace the pumps at the northern station.</li><li>${lorem[2]}</li><li>Record the results in the shared register.</li></ol><p>${text(1, 5)}</p><h2>Findings</h2><p>${text(5, 5)}</p><ul><li>Pressure was stable during the day.</li><li>${lorem[4]}</li></ul><p>${text(2, 6)}</p><h2>Recommendations</h2><p>${text(4, 6)}</p><p>${text(0, 6)}</p><h2>Next steps</h2><p>${text(3, 6)}</p>`,
    },
    {
      name: "invoice-table",
      css: `@page{size:A4;margin:16mm}body{font:10pt/14pt Arial}.row{display:flex;justify-content:space-between}h1{font-size:22pt;line-height:28pt}table{width:100%;border-collapse:collapse;margin:16pt 0}td,th{border:.75pt solid #7a8791;padding:5pt 6pt;vertical-align:top}th{background:#234a5e;color:#fff;text-align:left}td.n,th.n{text-align:right}tr:nth-child(even) td{background:#eef3f5}.tot td{font-weight:700;background:#dce7ec}`,
      body: `<div class="row"><div><img src="${logo}" style="width:22mm"></div><div style="text-align:right"><h1>Invoice</h1><p>Number 2024-0042</p><p>12 March 2024</p></div></div><p style="margin-top:12pt"><b>Billed to</b><br>Northern Water Board<br>4 Station Road<br>Agartala 799001</p><table><tr><th>Item</th><th>Description</th><th class="n">Quantity</th><th class="n">Unit price</th><th class="n">Amount</th></tr>${[
        [
          "P-100",
          "Centrifugal pump with stainless steel housing and spare seals",
          "2",
          "1,250.00",
          "2,500.00",
        ],
        ["V-220", "Gate valve", "14", "86.50", "1,211.00"],
        [
          "S-010",
          "Site visit, inspection and written summary of the findings",
          "3",
          "140.00",
          "420.00",
        ],
        ["T-031", "Pressure sensor", "8", "42.25", "338.00"],
      ]
        .map(
          (r) =>
            `<tr>${r.map((c, i) => `<td${i > 1 ? ' class="n"' : ""}>${c}</td>`).join("")}</tr>`,
        )
        .join(
          "",
        )}<tr class="tot"><td colspan="4" class="n">Total</td><td class="n">4,469.00</td></tr></table><p>Payment is due within 30 days. Please quote the invoice number.</p>`,
    },
    {
      name: "schedule-merged",
      css: `@page{size:11in 8.5in;margin:.6in}body{font:10pt/13pt Calibri}h1{font-size:18pt;line-height:24pt;margin-bottom:8pt}table{border-collapse:collapse;width:100%}td,th{border:1pt solid #333;padding:4pt 6pt;text-align:center}th{background:#e3e3e3}.l{text-align:left}`,
      body: `<h1>Training schedule</h1><table><tr><th rowspan="2">Day</th><th colspan="2">Morning</th><th colspan="2">Afternoon</th></tr><tr><th>Room</th><th>Topic</th><th>Room</th><th>Topic</th></tr>${["Monday", "Tuesday", "Wednesday", "Thursday"].map((d, i) => `<tr><td rowspan="2"><b>${d}</b></td><td>A${i + 1}</td><td class="l">Safety briefing</td><td>B${i + 1}</td><td class="l">Pump maintenance</td></tr><tr><td>A${i + 5}</td><td class="l">Reading pressure charts</td><td colspan="2">Site visit</td></tr>`).join("")}</table><p style="margin-top:10pt">Rooms may change. Check the notice board each morning.</p>`,
    },
    {
      name: "images-text",
      css: `@page{size:A4;margin:20mm}body{font:11pt/15pt Georgia}h1{font-size:20pt;line-height:26pt;margin-bottom:8pt}.r{float:right;width:72mm;margin:2pt 0 6pt 8mm}.r img{width:100%;display:block}.w img{display:block}figcaption{font:italic 9pt/12pt Georgia;color:#555;margin-top:3pt}p{margin-bottom:8pt}.w{margin:8pt 0}`,
      body: `<h1>Field visit to the northern station</h1><figure class="r"><img src="${photo}"><figcaption>Figure 1. The reservoir at sunrise.</figcaption></figure><p>${text(0, 4)}</p><p>${text(2, 3)}</p><figure class="w"><img src="${photo}" style="height:70mm"><figcaption>Figure 2. View from the access road.</figcaption></figure><p>${text(4, 4)}</p>`,
    },
    {
      name: "typography",
      css: `@page{size:A4;margin:18mm}body{font:11pt/16pt Georgia}h1{font:700 30pt/36pt "Segoe UI";color:#7a1f3d;letter-spacing:-.4pt}.k{font:600 9pt/14pt "Segoe UI";letter-spacing:2.4pt;text-transform:uppercase;color:#666}.q{font:italic 16pt/23pt Georgia;text-align:center;margin:14pt 22mm;color:#234}.r{text-align:right}p{margin-bottom:8pt}sup{font-size:7pt;line-height:0}code{font:9.5pt Consolas;color:#0a5}.v{position:absolute;right:-12mm;top:120mm;transform:rotate(90deg);font:9pt "Segoe UI";color:#888}`,
      body: `<p class="k">Quarterly review</p><h1>Water, pressure and patience</h1><p>${lorem[0]} <b>${lorem[2]}</b> <i>${lorem[3]}</i></p><p>The station uses H<sub style="font-size:7pt;line-height:0">2</sub>O at 4.2&nbsp;m<sup>3</sup> per second<sup>1</sup>, set with <code>--flow=4.2</code> in the console. See <a href="https://example.org/data" style="color:#0645ad">the data page</a> for <span style="color:#b00020;font-weight:700">warnings</span> and <span style="font-size:14pt">larger notes</span>.</p><p class="q">“A quiet pump is a good pump, and a good pump is a boring pump.”</p><p class="r">Agartala, 12 March 2024<br><b>Mira Example</b></p><p>${text(4, 4)}</p><p style="text-align:center">* * *</p><p style="font:8pt/11pt Georgia;color:#555"><sup>1</sup> Measured at the northern outlet on a dry day.</p><p class="v">Internal copy</p>`,
    },
    {
      name: "mixed-sizes",
      css: `@page{margin:18mm}@page a{size:A4}@page b{size:A4 landscape}@page c{size:148mm 210mm}.a{page:a}.b{page:b}.c{page:c}body{font:11pt/15pt Calibri}h1{font-size:20pt;line-height:26pt;margin-bottom:8pt}p{margin-bottom:8pt}`,
      body: `<div class="a"><h1>Portrait page</h1><p>${text(0, 6)}</p><p>${text(3, 5)}</p></div><div class="b"><h1>Landscape page</h1><p>${text(1, 6)}</p></div><div class="c"><h1>Small page</h1><p>${text(2, 4)}</p></div>`,
    },
  ];
};

export async function makeCases(dir: string) {
  mkdirSync(dir, { recursive: true });
  const all = await cases();
  const missing = all.filter((c) => !existsSync(join(dir, c.name + ".pdf")));
  if (missing.length) {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      for (const c of missing) {
        await page.setContent(
          `<!doctype html><html lang="en"><style>*{margin:0;padding:0;box-sizing:border-box}${c.css}</style><body>${c.body}</body></html>`,
        );
        await page.evaluate(() => document.fonts.ready.then(() => 0));
        writeFileSync(
          join(dir, c.name + ".pdf"),
          await page.pdf({
            preferCSSPageSize: true,
            printBackground: true,
            displayHeaderFooter: !!c.footer,
            headerTemplate:
              '<div style="font:9px Cambria;width:100%;margin:0 22mm;color:#555;display:flex;justify-content:space-between"><span>Northern Water Board</span><span>Maintenance 2024</span></div>',
            footerTemplate:
              '<div style="font:9px Cambria;width:100%;text-align:center;color:#555">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
          }),
        );
      }
    } finally {
      await browser.close();
    }
  }
  return all.map((c) => c.name);
}

/** Photographed copies of typed cases, each paired with the typed original it is scored against. */
export async function makeScans(dir: string): Promise<Map<string, string>> {
  const plans: { name: string; pages: [string, "typed" | "scan"][] }[] = [
    { name: "scan-article", pages: [["article-columns", "scan"]] },
    { name: "scan-invoice", pages: [["invoice-table", "scan"]] },
    {
      name: "scan-mixed",
      pages: [
        ["images-text", "typed"],
        ["invoice-table", "scan"],
      ],
    },
  ];
  const api = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const out = new Map<string, string>();
  for (const { name, pages } of plans) {
    const file = join(dir, name + ".pdf"),
      reference = join(dir, name + "-original.pdf");
    out.set(file, reference);
    if (existsSync(file) && existsSync(reference)) continue;
    const mixed = await PDFDocument.create(),
      typed = await PDFDocument.create();
    for (const [source, kind] of pages) {
      const data = readFileSync(join(dir, source + ".pdf"));
      const original = await PDFDocument.load(data);
      typed.addPage((await typed.copyPages(original, [0]))[0]);
      if (kind === "typed") {
        mixed.addPage((await mixed.copyPages(original, [0]))[0]);
        continue;
      }
      const doc = await api.getDocument({
        data: new Uint8Array(data),
        verbosity: 0,
      }).promise;
      const view = (await doc.getPage(1)).getViewport({ scale: 200 / 72 });
      const canvas = createCanvas(
        Math.round(view.width),
        Math.round(view.height),
      );
      await (
        await doc.getPage(1)
      ).render({
        canvas: canvas as unknown as HTMLCanvasElement,
        viewport: view,
      }).promise;
      const { width, height } = original.getPage(0).getSize();
      mixed
        .addPage([width, height])
        .drawImage(await mixed.embedJpg(canvas.toBuffer("image/jpeg", 88)), {
          x: 0,
          y: 0,
          width,
          height,
        });
      await doc.loadingTask.destroy();
    }
    writeFileSync(file, await mixed.save());
    writeFileSync(reference, await typed.save());
  }
  return out;
}
