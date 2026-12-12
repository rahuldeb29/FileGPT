"use client";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Edit } from "@/engines/pdfEdit";
import { resolveFace, register, systemFamily } from "@/engines/pdfFaces";

export function frame(
  c: Edit,
  transform: number[],
  baseline?: number,
  width = c.width,
): CSSProperties {
  const [a, b, d, e, x, y] = transform,
    theta = c.typography?.rotation ?? 0;
  const u = a * Math.cos(theta) + d * Math.sin(theta),
    v = b * Math.cos(theta) + e * Math.sin(theta);
  const factor = Math.hypot(u, v),
    angle = Math.atan2(v, u);
  const top =
    baseline ??
    (c.graphic ? 1 : Math.min(1.15, c.typography?.ascent ?? 0.91)) *
      c.size *
      factor;
  return {
    left: x + c.x * a + c.y * d + Math.sin(angle) * top,
    top: y + c.x * b + c.y * e - Math.cos(angle) * top,
    transformOrigin: "0 0",
    transform: "rotate(" + angle + "rad)",
    width: width * factor,
    height:
      top +
      (c.graphic
        ? 0
        : Math.max(0.2, -(c.typography?.descent ?? -0.22)) * c.size * factor),
  };
}
export function PdfInline({
  draft,
  transform,
  click,
  change,
  apply,
  cancel,
  limit,
  report,
}: {
  draft: Edit;
  transform: number[];
  click: number;
  change: (s: string) => void;
  apply: () => void;
  cancel: () => void;
  limit: number;
  report: (s: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [family, select] = useState("");
  const t = draft.typography,
    face = t?.face;
  const zoom = Math.hypot(transform[0], transform[1]),
    scale = t?.scale ?? 1;
  const size = draft.size * zoom;
  const first = useRef(true);
  const fallback = systemFamily(draft.font);
  const bold = draft.font.includes("Bold"),
    italic = /Italic|Oblique/.test(draft.font);
  const weight = family ? 400 : bold ? 700 : 400;
  const slant = italic && !family ? "italic" : "normal";
  const cssFont = family || fallback;
  const text = draft.text,
    font = draft.font;
  useLayoutEffect(() => {
    let live = true;
    void resolveFace(face, font, text)
      .then(async (chosen) => {
        const css = chosen.data ? await register(chosen.data) : "";
        if (live) {
          select(css);
          report(chosen.label + (chosen.approx ? " · approximate font" : ""));
        }
      })
      .catch((e) => {
        if (live) report(e instanceof Error ? e.message : "Font unavailable");
      });
    return () => {
      live = false;
    };
  }, [text, font, face, report]);
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = slant + " " + weight + " " + size + "px " + cssFont;
  const sample = ctx.measureText("Hg");
  const height = Math.max(
    size * 1.12,
    sample.fontBoundingBoxAscent + sample.fontBoundingBoxDescent,
  );
  const baseline =
    (height + sample.fontBoundingBoxAscent - sample.fontBoundingBoxDescent) / 2;
  const widthOf = (s: string) =>
    ctx.measureText(s).width +
    zoom *
      ((t?.charSpacing ?? 0) * s.length +
        (t?.wordSpacing ?? 0) * (s.split(" ").length - 1));
  const width = Math.min(
    (limit * zoom) / scale,
    Math.max((draft.width * zoom) / scale, widthOf(text) + 1),
  );
  const box = frame(draft, transform, baseline);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!first.current || !el) return;
    first.current = false;
    el.focus({ preventScroll: true });
    const offset =
      click * width -
      (draft.align === "right" ? 1 : draft.align === "center" ? 0.5 : 0) *
        (width - widthOf(text));
    let i = 0,
      last = 0;
    for (const ch of text) {
      const next = widthOf(text.slice(0, i + ch.length));
      if ((last + next) / 2 > offset) break;
      last = next;
      i += ch.length;
    }
    el.setSelectionRange(i, i);
  });
  return (
    <input
      ref={ref}
      aria-label="Edit text"
      type="text"
      value={draft.text}
      spellCheck={false}
      autoCorrect="off"
      autoComplete="off"
      autoCapitalize="none"
      data-gramm="false"
      style={{
        ...box,
        position: "absolute",
        transform: box.transform + " scaleX(" + scale + ")",
        width,
        height,
        lineHeight: height + "px",
        padding: 0,
        margin: 0,
        border: 0,
        boxShadow: "none",
        outline: "none",
        appearance: "none",
        borderRadius: 0,
        backgroundColor: draft.paper ?? "white",
        color: draft.color,
        caretColor: draft.color,
        fontFamily: cssFont,
        fontWeight: weight,
        fontSize: size,
        fontStyle: slant,
        fontSynthesis: "none",
        fontVariantLigatures: "none",
        letterSpacing: (t?.charSpacing ?? 0) * zoom,
        wordSpacing: (t?.wordSpacing ?? 0) * zoom,
        textAlign: draft.align ?? "left",
        textDecoration: draft.underline ? "underline" : "none",
      }}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => change(e.target.value)}
      onBlur={(e) => {
        if (
          e.relatedTarget instanceof Element &&
          e.relatedTarget.closest("[data-pdf-controls]")
        )
          return;
        if (!e.relatedTarget?.closest("[data-pdf-page]")) apply();
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") apply();
        if (e.key === "Escape") cancel();
      }}
    />
  );
}
