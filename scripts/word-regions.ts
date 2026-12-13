import type { LayoutPage } from "../src/engines/wordLayout";
import type { Box } from "../src/engines/pdfAnalysis";
import { auditGeometry } from "../src/engines/wordAudit";

// Compare the ink envelopes in corresponding source regions. This is a local
// displacement estimate, not OCR ground truth. Record absent regions separately.
export function regions(page: LayoutPage, source: Buffer, result: Buffer) {
  const width = Math.round(page.width),
    height = Math.round(page.height);
  function ink(pixels: Buffer, box: Box, extra: number) {
    let x0 = width,
      x1 = -1,
      y0 = height,
      y1 = -1,
      points = 0;
    const endX = Math.min(width, Math.ceil(box.x + box.width + extra));
    const endY = Math.min(height, Math.ceil(box.y + box.height + extra));
    for (let y = Math.max(0, Math.floor(box.y - extra)); y < endY; y++)
      for (let x = Math.max(0, Math.floor(box.x - extra)); x < endX; x++) {
        if (pixels[y * width + x] > 195) continue;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
        points++;
      }
    if (points < 4) return;
    return {
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      width: x1 - x0 + 1,
      height: y1 - y0 + 1,
    };
  }
  const regions: { kind: "text" | "image" | "table"; area: Box }[] = [];
  for (const b of page.blocks) {
    if (b.kind === "picture") regions.push({ kind: "image", area: b });
    else if (b.kind === "table") {
      regions.push({ kind: "table", area: b });
      for (const c of b.cells)
        if (c.picture) regions.push({ kind: "image", area: c.picture });
    } else for (const l of b.lines) regions.push({ kind: "text", area: l });
  }
  const detail = regions.map(({ kind, area }) => {
    const extra = kind === "text" ? 2 : 5;
    const a = ink(source, area, extra),
      b = ink(result, area, extra);
    return {
      kind,
      x: area.x,
      y: area.y,
      missing: !!a && !b,
      error: a && b ? Math.hypot(a.x - b.x, a.y - b.y) : undefined,
      width: a && b ? Math.abs(a.width - b.width) : undefined,
      height: a && b ? Math.abs(a.height - b.height) : undefined,
    };
  });
  const stats = (kind: string) => {
    const matches = detail.filter(
      (d) => d.kind === kind && d.error !== undefined,
    );
    const average = (attr: "error" | "width" | "height") =>
      matches.length
        ? matches.reduce((s, d) => s + d[attr]!, 0) / matches.length
        : null;
    return {
      count: matches.length,
      center: average("error"),
      width: average("width"),
      height: average("height"),
    };
  };
  return {
    ...auditGeometry(page),
    text: stats("text"),
    image: stats("image"),
    table: stats("table"),
    missing: detail.filter((d) => d.missing).length,
    review: detail
      .filter(
        (d) =>
          d.missing ||
          (d.error ?? 0) > 5 ||
          (d.width ?? 0) > 18 ||
          (d.height ?? 0) > 5,
      )
      .slice(0, 25),
  };
}
