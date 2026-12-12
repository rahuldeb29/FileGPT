"use client";

import type { CSSProperties } from "react";
import type {
  PreviewPara,
  PreviewShape,
  SlidePreview,
} from "@/engines/pptxPreview";
import type { SlideDeck } from "@/lib/organizer/adapters";

/**
 * Draws FileForge's simplified slide preview: positioned text, fills, pictures, tables and
 * lines from the slide XML. Everything is sized in container-query units, so one model renders
 * crisply at thumbnail and preview sizes.
 */
export function SlideView({
  slide,
  deck,
}: {
  slide: SlidePreview;
  deck: SlideDeck;
}) {
  const W = deck.width;
  const H = deck.height;
  const cq = (emu: number) => `${(emu / W) * 100}cqw`;
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;

  const box = (s: PreviewShape): CSSProperties => ({
    position: "absolute",
    left: pct(s.x, W),
    top: pct(s.y, H),
    width: pct(Math.max(s.w, 1), W),
    height: pct(Math.max(s.h, 1), H),
    transform:
      [
        s.rot ? `rotate(${s.rot}deg)` : "",
        s.flipH ? "scaleX(-1)" : "",
        s.flipV ? "scaleY(-1)" : "",
      ]
        .filter(Boolean)
        .join(" ") || undefined,
  });

  const paras = (ps: readonly PreviewPara[]) =>
    ps.map((p, i) => (
      <div
        key={i}
        style={{
          textAlign:
            p.align === "ctr"
              ? "center"
              : p.align === "r"
                ? "right"
                : p.align === "just"
                  ? "justify"
                  : "left",
          paddingLeft: p.bullet
            ? cq(342900 * (p.level + 1))
            : cq(342900 * p.level),
          textIndent: p.bullet ? cq(-342900) : undefined,
          minHeight: "1em",
          fontSize: cq((p.runs[0]?.size ?? 18) * 12700),
          lineHeight: 1.12,
        }}
      >
        {p.bullet && (
          <span
            style={{
              display: "inline-block",
              width: cq(342900),
              textIndent: 0,
              color: p.runs[0]?.color,
            }}
          >
            {p.bullet}
          </span>
        )}
        {p.runs.map((r, j) => (
          <span
            key={j}
            style={{
              fontSize: cq(r.size * 12700),
              fontWeight: r.bold ? 700 : undefined,
              fontStyle: r.italic ? "italic" : undefined,
              textDecoration: r.underline ? "underline" : undefined,
              color: r.color,
              fontFamily: r.font ? `"${r.font}", var(--font-sans)` : undefined,
            }}
          >
            {r.text}
          </span>
        ))}
      </div>
    ));

  return (
    <div
      className="pointer-events-none relative size-full overflow-hidden select-none"
      style={{
        containerType: "inline-size",
        background: slide.background,
        whiteSpace: "pre-wrap",
        overflowWrap: "break-word",
        color: "#000",
      }}
      aria-hidden
    >
      {slide.backgroundImage && deck.media[slide.backgroundImage] && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={deck.media[slide.backgroundImage]}
          alt=""
          draggable={false}
          className="absolute inset-0 size-full object-cover"
        />
      )}
      {slide.shapes.map((s, i) => {
        if (s.t === "image")
          return deck.media[s.media] ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={i}
              src={deck.media[s.media]}
              alt=""
              draggable={false}
              style={{ ...box(s), objectFit: "fill" }}
            />
          ) : null;
        if (s.t === "line")
          return (
            <svg
              key={i}
              style={{ ...box(s), overflow: "visible" }}
              viewBox={`0 0 ${Math.max(s.w, 1)} ${Math.max(s.h, 1)}`}
              preserveAspectRatio="none"
            >
              <line
                x1={0}
                y1={0}
                x2={Math.max(s.w, 1)}
                y2={Math.max(s.h, 1)}
                stroke={s.color}
                strokeWidth={1.25}
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          );
        if (s.t === "placeholder")
          return (
            <div
              key={i}
              style={{
                ...box(s),
                border: "1px dashed #8a8f99",
                background: "#f1f3f5cc",
                color: "#5f626b",
                fontSize: cq(14 * 12700),
                display: "grid",
                placeItems: "center",
                textAlign: "center",
              }}
            >
              {s.label} (not shown in preview)
            </div>
          );
        if (s.t === "table") {
          const total = s.cols.reduce((a, b) => a + b, 0) || 1;
          return (
            <div
              key={i}
              style={{
                ...box(s),
                display: "grid",
                gridTemplateColumns: s.cols
                  .map((c) => `${(c / total) * 100}%`)
                  .join(" "),
                gridAutoRows: "auto",
                alignContent: "start",
              }}
            >
              {s.rows.flatMap((r, ri) =>
                r.cells.map((c, ci) => (
                  <div
                    key={`${ri}-${ci}`}
                    style={{
                      gridColumn: `span ${c.span}`,
                      minHeight: cq(r.h),
                      border: "1px solid #00000033",
                      background: c.fill ?? undefined,
                      padding: `${cq(45720)} ${cq(91440)}`,
                      overflow: "hidden",
                    }}
                  >
                    {paras(c.paras)}
                  </div>
                )),
              )}
            </div>
          );
        }
        // Shape (text box, autoshape, freeform).
        const clip = CLIP[s.geom];
        const radius =
          s.geom === "ellipse"
            ? "50%"
            : s.geom === "roundRect"
              ? cq(Math.min(s.w, s.h) * 0.1667)
              : undefined;
        const custom = s.paths && s.paths.length > 0;
        return (
          <div
            key={i}
            style={{
              ...box(s),
              display: "flex",
              flexDirection: "column",
              justifyContent:
                s.anchor === "ctr"
                  ? "center"
                  : s.anchor === "b"
                    ? "flex-end"
                    : "flex-start",
              padding: `${cq(s.inset[1])} ${cq(s.inset[2])} ${cq(s.inset[3])} ${cq(s.inset[0])}`,
              background: custom || s.image ? undefined : (s.fill ?? undefined),
              border:
                s.line && !clip && !custom
                  ? `max(1px, ${cq(s.lineWidth)}) solid ${s.line}`
                  : undefined,
              borderRadius: radius,
              clipPath: clip,
            }}
          >
            {custom && (
              <svg
                className="absolute inset-0 size-full"
                viewBox={`0 0 ${s.paths![0]!.w} ${s.paths![0]!.h}`}
                preserveAspectRatio="none"
                style={{ overflow: "visible" }}
              >
                {s.paths!.map((p, k) => (
                  <path
                    key={k}
                    d={p.d}
                    fill={p.fill ? (s.fill ?? "none") : "none"}
                    stroke={s.line ?? "none"}
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </svg>
            )}
            {s.image && deck.media[s.image] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={deck.media[s.image]}
                alt=""
                draggable={false}
                className="absolute inset-0 size-full object-cover"
              />
            )}
            {s.paras.length > 0 && (
              <div className="relative">{paras(s.paras)}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Common preset outlines as clip paths; others are drawn as their bounding rectangle. */
const CLIP: Readonly<Record<string, string>> = {
  triangle: "polygon(50% 0, 100% 100%, 0 100%)",
  rtTriangle: "polygon(0 0, 100% 100%, 0 100%)",
  diamond: "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)",
  parallelogram: "polygon(25% 0, 100% 0, 75% 100%, 0 100%)",
  trapezoid: "polygon(25% 0, 75% 0, 100% 100%, 0 100%)",
  pentagon: "polygon(50% 0, 100% 38%, 82% 100%, 18% 100%, 0 38%)",
  hexagon: "polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)",
  octagon:
    "polygon(29% 0, 71% 0, 100% 29%, 100% 71%, 71% 100%, 29% 100%, 0 71%, 0 29%)",
  homePlate: "polygon(0 0, 80% 0, 100% 50%, 80% 100%, 0 100%)",
  chevron: "polygon(0 0, 80% 0, 100% 50%, 80% 100%, 0 100%, 20% 50%)",
  rightArrow:
    "polygon(0 25%, 60% 25%, 60% 0, 100% 50%, 60% 100%, 60% 75%, 0 75%)",
  leftArrow:
    "polygon(100% 25%, 40% 25%, 40% 0, 0 50%, 40% 100%, 40% 75%, 100% 75%)",
  plus: "polygon(35% 0, 65% 0, 65% 35%, 100% 35%, 100% 65%, 65% 65%, 65% 100%, 35% 100%, 35% 65%, 0 65%, 0 35%, 35% 35%)",
};
