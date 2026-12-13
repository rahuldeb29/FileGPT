import {
  PDFDocument,
  PDFName,
  PDFString,
  StandardFonts,
  degrees,
  rgb,
} from "pdf-lib";
import sharp from "sharp";
export async function pdfCase(
  kind:
    "scan" | "mixed" | "rotated" | "resume" | "structure" | "nested" | "form",
) {
  const d = await PDFDocument.create(),
    p = d.addPage([612, 792]);
  if (kind === "form") {
    const logo = await sharp(
      Buffer.from(
        '<svg width="120" height="60"><circle cx="60" cy="30" r="26" fill="navy"/></svg>',
      ),
    )
      .png()
      .toBuffer();
    const stamp = await d.embedPng(logo);
    p.drawRectangle({
      x: 35,
      y: 700,
      width: 540,
      height: 60,
      color: rgb(0.92, 0.95, 1),
    });
    p.drawImage(stamp, { x: 45, y: 711, width: 72, height: 36 });
    p.drawText("Department of Records", {
      x: 155,
      y: 724,
      size: 18,
      font: await d.embedFont(StandardFonts.HelveticaBold),
    });
    p.drawText("Application 0042", { x: 40, y: 650, size: 13 });
    const line = (x: number, y: number, u: number, v: number) =>
      p.drawLine({ start: { x, y }, end: { x: u, y: v }, thickness: 0.8 });
    for (const y of [610, 570, 490]) line(40, y, 550, y);
    line(40, 530, 380, 530);
    for (const x of [40, 380, 550]) line(x, 610, x, 490);
    line(140, 570, 140, 490);
    for (const [text, x, y] of [
      ["Applicant record", 55, 585],
      ["Status", 410, 585],
      ["First", 55, 545],
      ["Arun", 155, 545],
      ["Last", 55, 505],
      ["Das", 155, 505],
      ["Approved", 410, 525],
    ] as const)
      p.drawText(text, { x, y, size: 12 });
    line(40, 410, 240, 410);
    p.drawText("Signature", { x: 40, y: 390, size: 10 });
    const sign = await sharp(
      Buffer.from(
        '<svg width="200" height="65"><path d="M5 55 Q80 -30 54 40 T150 26 L180 50" stroke="navy" stroke-width="3" fill="none"/></svg>',
      ),
    )
      .png()
      .toBuffer();
    p.drawImage(await d.embedPng(sign), {
      x: 49,
      y: 415,
      width: 130,
      height: 42,
    });
  } else if (kind === "rotated") {
    p.setRotation(degrees(90));
    p.drawText("Rotated developer", { x: 60, y: 40, rotate: degrees(90) });
  } else if (kind === "scan" || kind === "mixed" || kind === "nested") {
    const png = await sharp(
      Buffer.from(
        '<svg width="1200" height="480"><rect width="100%" height="100%" fill="white"/><text x="90" y="250" font-size="80" font-family="Arial">Engineering Skills</text></svg>',
      ),
    )
      .png()
      .toBuffer();
    const img = await d.embedPng(png);
    p.drawImage(img, { x: 20, y: 240, width: 570, height: 228 });
    if (kind === "mixed") p.drawText("Native heading", { x: 40, y: 720 });
    if (kind === "nested") {
      await d.flush();
      const outer = await PDFDocument.create();
      outer.addPage([612, 792]).drawPage(await outer.embedPage(p));
      return outer.save();
    }
  } else {
    const bold = await d.embedFont(StandardFonts.TimesRomanBold),
      italic = await d.embedFont(StandardFonts.TimesRomanItalic);
    p.drawText("Alex Example", { x: 40, y: 740, size: 25, font: bold });
    p.drawText("alex@example.org", {
      x: 40,
      y: 710,
      size: 12,
      color: rgb(0, 0, 0.8),
    });
    p.node.addAnnot(
      d.context.register(
        d.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [39, 708, 170, 726],
          A: { S: "URI", URI: PDFString.of("mailto:alex@example.org") },
        }),
      ),
    );
    p.drawText("Education", { x: 40, y: 660, size: 18, font: bold });
    p.drawText("Example University", { x: 40, y: 630, size: 12, font: italic });
    p.drawText("2022 - 2026", { x: 480, y: 630, size: 12 });
    p.drawText("Skills", { x: 40, y: 590, size: 16, font: bold });
    p.drawText("- TypeScript", { x: 40, y: 560, size: 12 });
    for (let j = 0; j < 3; j++) {
      p.drawText("Left " + j, { x: 40, y: 500 - j * 20, size: 12 });
      p.drawText("Right " + j, { x: 360, y: 500 - j * 20, size: 12 });
    }
    if (kind === "structure") {
      d.getForm()
        .createTextField("example")
        .addToPage(p, { x: 80, y: 90, width: 140, height: 24 });
      const stream = d.context.stream(
        new TextEncoder().encode(
          "q 0 G 40 200 m 550 200 l S Q\n" +
            "% producer padding\n".repeat(20800),
        ),
      );
      p.node.addContentStream(d.context.register(stream));
      d.context.register(d.context.obj({ Type: PDFName.of("Unused") }));
    }
  }
  return d.save();
}
