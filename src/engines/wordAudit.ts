import type { LayoutPage } from "./wordLayout";
import type { Box } from "./pdfAnalysis";
function intersects(a: Box, b: Box) {
  const area =
    Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return area > 0.25 * Math.min(a.width * a.height, b.width * b.height);
}
// Count possible geometry problems before serialization. These checks do
// not purport to know where Word will finally break or paginate the text.
export function auditGeometry(page: LayoutPage) {
  const blocks = page.blocks;
  const active: Box[] = [];
  let overlaps = 0,
    overflow = 0,
    lines = 0,
    cells = 0,
    pictures = 0;
  for (const b of blocks) {
    if (
      b.x < -0.5 ||
      b.y < -0.5 ||
      b.x + b.width > page.width + 0.5 ||
      b.y + b.height > page.height + 0.5
    )
      overflow++;
    if (b.kind === "picture") {
      pictures++;
      continue;
    }
    for (let i = active.length - 1; i >= 0; i--) {
      const prev = active[i];
      if (prev.y + prev.height <= b.y) active.splice(i, 1);
      else if (intersects(prev, b)) overlaps++;
    }
    active.push(b);
    if (b.kind === "table") {
      cells += b.cells.length;
      for (const c of b.cells) {
        if (c.picture) pictures++;
        for (const p of c.paragraphs) lines += p.lines.length;
      }
    } else lines += b.lines.length;
  }
  return { overlaps, overflow, cells, pictures, lines };
}
