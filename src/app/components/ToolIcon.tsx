import type { CatalogTool, FileCategory, Glyph } from "../catalog";

/** Category tile colours (see --color-cat-* in globals.css). */
export const CATEGORY_BG: Record<FileCategory, string> = {
  pdf: "bg-cat-pdf",
  images: "bg-cat-images",
  word: "bg-cat-word",
  powerpoint: "bg-cat-powerpoint",
  excel: "bg-cat-excel",
  video: "bg-cat-video",
  audio: "bg-cat-audio",
  archives: "bg-cat-archives",
  data: "bg-cat-data",
};

const GLYPHS: Record<Glyph, React.ReactNode> = {
  convert: <path d="M5 9h12l-3.5-3.5M19 15H7l3.5 3.5" />,
  compress: (
    <path d="M9.5 4v5.5H4M14.5 4v5.5H20M9.5 20v-5.5H4M14.5 20v-5.5H20" />
  ),
  resize: (
    <>
      <rect x="4" y="9" width="11" height="11" rx="1.5" />
      <path d="M13 4h7v7M20 4l-6.5 6.5" />
    </>
  ),
  merge: (
    <path d="M7 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v2M11 9h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z" />
  ),
  split: (
    <path d="M12 3v6c0 3.5-6 4-6 7.5V21M12 9c0 3.5 6 4 6 7.5V21M3.5 18.5 6 21l2.5-2.5M15.5 18.5 18 21l2.5-2.5" />
  ),
  edit: <path d="M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4" />,
  organize: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.2" />
      <rect x="13" y="4" width="7" height="7" rx="1.2" />
      <rect x="4" y="13" width="7" height="7" rx="1.2" />
      <rect x="13" y="13" width="7" height="7" rx="1.2" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m4 17 5-4.5 3.5 3 3-2.5L20 17" />
    </>
  ),
  zip: (
    <>
      <path d="M7 3h10v18H7z" />
      <path d="M12 3v1.5M12 6.5V8M12 10v1.5M10.5 14h3v3.5h-3z" />
    </>
  ),
  unzip: <path d="M4 9h16v11H4zM3 5h18v4H3zM12 12v5m0 0-2-2m2 2 2-2" />,
  video: <path d="M4 6.5h11v11H4zM15 10.5l5-3v9l-5-3" />,
  audio: (
    <>
      <path d="M9 17.5V6l10-2v11.5" />
      <circle cx="6.5" cy="17.5" r="2.5" />
      <circle cx="16.5" cy="15.5" r="2.5" />
    </>
  ),
  text: <path d="M5 6h14M5 10h14M5 14h9M5 18h6" />,
};

/**
 * A tool's icon: a tinted file-type tile with a line glyph, or a
 * short format label for conversions ("JPG", "PDF"). Original FileGPT artwork.
 */
export function ToolIcon({
  tool,
  size = "md",
}: {
  tool: Pick<CatalogTool, "category" | "glyph" | "letters">;
  size?: "sm" | "md" | "lg";
}) {
  const box =
    size === "lg"
      ? "size-14 rounded-xl"
      : size === "sm"
        ? "size-8 rounded-lg"
        : "size-11 rounded-[10px]";
  const glyph = size === "lg" ? 28 : size === "sm" ? 19 : 23;
  return (
    <span
      aria-hidden
      className={`tool-symbol relative inline-flex shrink-0 items-center justify-center ${box}`}
      style={
        {
          "--symbol": "var(--color-cat-" + tool.category + ")",
        } as React.CSSProperties
      }
    >
      {tool.letters ? (
        <svg width={glyph + 5} height={glyph + 5} viewBox="0 0 28 28">
          <path
            d="M5 5a2 2 0 0 1 2-2h10l6 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM17 3v6h6"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <rect
            x="1"
            y="11"
            width="21"
            height="10"
            rx="2"
            fill="currentColor"
          />
          <text
            x="11.5"
            y="18.5"
            textAnchor="middle"
            fill="var(--surface)"
            fontWeight="750"
            fontSize={tool.letters.length > 3 ? 6 : 7}
          >
            {tool.letters}
          </text>
        </svg>
      ) : (
        <svg
          width={glyph}
          height={glyph}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {GLYPHS[tool.glyph]}
        </svg>
      )}
    </span>
  );
}
