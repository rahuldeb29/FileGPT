import { FontNames } from "@pdf-lib/standard-fonts";
import { StandardFontEmbedder } from "pdf-lib";
import type { Run } from "./pdfAnalysis";

const cache = new Map<FontNames, StandardFontEmbedder>();
export function familyName(family: string) {
  if (/^(?:helvetica|sans-serif|arialmt)/i.test(family)) return "Arial";
  if (/^(?:courier|monospace)/i.test(family)) return "Courier New";
  if (/^(?:times|serif$)/i.test(family)) return "Times New Roman";
  return family || "Times New Roman";
}
export function advance(r: Run, size: number) {
  const family = familyName(r.family);
  const serif = /times|serif|roman|georgia|garamond|cambria/i.test(family);
  const base = /mono|courier/i.test(family)
    ? "Courier"
    : serif
      ? "Times"
      : "Helvetica";
  const variant =
    (r.bold ? "Bold" : "") + (r.italic ? (serif ? "Italic" : "Oblique") : "");
  const id = (base +
    (variant ? "-" + variant : base === "Times" ? "-Roman" : "")) as FontNames;
  if (!cache.has(id)) cache.set(id, StandardFontEmbedder.for(id));
  try {
    return cache.get(id)!.widthOfTextAtSize(r.text, size);
  } catch {
    return r.width;
  }
}

function middle(values: number[]) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)] || 0;
}
// Fit the two common print families to many word advances at once. Comparing
// residuals after fitting the scale avoids treating a larger font as a wider face.
export function scanTypeface(words: Run[]) {
  const samples = words.filter(
    (w) =>
      w.confidence !== undefined &&
      w.confidence >= 60 &&
      /^[A-Za-z]{4,}$/.test(w.text) &&
      w.width > 4,
  );
  if (samples.length < 4) return;
  const fits = ["Times New Roman", "Arial"].map((family) => {
    const sizes = samples.map((r) => r.width / advance({ ...r, family }, 1));
    const size = middle(sizes);
    return {
      family,
      size,
      error: middle(sizes.map((n) => Math.abs(n / size - 1))),
    };
  });
  const best = fits[1].error < fits[0].error * 0.92 ? fits[1] : fits[0];
  if (best.size > 5 && best.size <= 60 && best.error < 0.23) return best;
}
