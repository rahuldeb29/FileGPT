import type { CatalogTool, Glyph } from "../catalog";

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
  place: (
    <>
      <path d="M12 5H5.5A1.5 1.5 0 0 0 4 6.5v11A1.5 1.5 0 0 0 5.5 19h12a1.5 1.5 0 0 0 1.5-1.5V12" />
      <path d="m4.5 17 4.5-4 3 2.5 2.5-2 4.3 3.7M17.5 3v6.5M14.2 6.2h6.6" />
    </>
  ),
  pictures: (
    <>
      <rect x="7.5" y="4" width="13" height="11" rx="1.6" />
      <path d="M4 8.5V18a2 2 0 0 0 2 2h10.5M8 13l3.5-3 2.6 2.2 1.9-1.6 4.2 3.4" />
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
  rotate: <path d="M19.4 12.5a7.5 7.5 0 1 1-2-5.6l2.6 2.6M20 4.2v5.3h-5.3" />,
  trash: (
    <path d="M4.5 7h15M9.5 7V4.5h5V7M6.3 7l.9 12.5h9.6L17.7 7M10.2 11v5M13.8 11v5" />
  ),
  extract: (
    <path d="M13 4H5.5v16H15v-4M11 11.5h9.5m0 0-3.2-3.2m3.2 3.2-3.2 3.2" />
  ),
  number: (
    <path d="M9.8 4.5 7.6 19.5M16.4 4.5l-2.2 15M4.8 9.5h15M4.2 14.5h15" />
  ),
  stamp: (
    <path d="M12 3.5a3 3 0 0 1 3 3c0 1.7-1 2.3-1 4.7h3.5a1.5 1.5 0 0 1 1.5 1.5V15H5v-2.3a1.5 1.5 0 0 1 1.5-1.5H10c0-2.4-1-3-1-4.7a3 3 0 0 1 3-3ZM5.5 19.5h13" />
  ),
  lock: (
    <>
      <rect x="5.5" y="10.5" width="13" height="9.5" rx="2" />
      <path d="M8.3 10.5V8a3.7 3.7 0 0 1 7.4 0v2.5" />
    </>
  ),
  unlock: (
    <>
      <rect x="5.5" y="10.5" width="13" height="9.5" rx="2" />
      <path d="M8.3 10.5V7.6a3.7 3.7 0 0 1 7.1-1.4" />
    </>
  ),
  scan: (
    <path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5M8 9.5h8M8 14.5h5" />
  ),
  tag: (
    <>
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h6L20 12.5 12.5 20 4 11.5z" />
      <circle cx="8.2" cy="8.2" r="1" />
    </>
  ),
  erase: (
    <path d="m13.6 4.6 5.8 5.8-7.9 8H8L4.6 15zM9.6 8.6l5.8 5.8M11.5 18.4h8" />
  ),
  crop: <path d="M7 3v14h14M3 7h14v14" />,
  cutout: (
    <>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M5 20c.7-4 3.3-6 7-6s6.3 2 7 6" strokeDasharray="2.6 2.4" />
    </>
  ),
  replace: (
    <>
      <circle cx="10.2" cy="10.2" r="5.7" />
      <path d="m20 20-5.6-5.6M7.8 9h4.6l-1.5-1.5M12.6 11.6H8l1.5 1.5" />
    </>
  ),
  table: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1.6" />
      <path d="M4 10h16M4 14.5h16M10 5v14" />
    </>
  ),
};

const SIZES = {
  sm: ["size-6 rounded-[6px]", 15],
  md: ["size-9 rounded-[9px]", 21],
  lg: ["size-12 rounded-[12px]", 28],
} as const;

/**
 * A tool's icon: a solid tile in its file type's colour with a white drawing, or a white page
 * carrying the format name ("JPG", "PDF") for conversions. Original FileGPT artwork.
 */
export function ToolIcon({
  tool,
  size = "md",
}: {
  tool: Pick<CatalogTool, "category" | "glyph" | "letters">;
  size?: keyof typeof SIZES;
}) {
  const [box, glyph] = SIZES[size];
  return (
    <span
      aria-hidden
      className={`tool-symbol inline-flex shrink-0 items-center justify-center ${box}`}
      style={
        {
          "--symbol": "var(--color-cat-" + tool.category + ")",
        } as React.CSSProperties
      }
    >
      {tool.letters ? (
        <svg width={glyph + 5} height={glyph + 5} viewBox="0 0 26 26">
          <path
            d="M4 4.2A2.2 2.2 0 0 1 6.2 2H16l6 6v13.8a2.2 2.2 0 0 1-2.2 2.2H6.2A2.2 2.2 0 0 1 4 21.8z"
            fill="#fff"
          />
          <path
            d="M16 2v4.6A1.4 1.4 0 0 0 17.4 8H22z"
            fill="var(--symbol)"
            opacity=".42"
          />
          <text
            x="13"
            y="18.6"
            textAnchor="middle"
            fill="var(--symbol)"
            fontWeight="800"
            fontSize={tool.letters.length > 3 ? 6.4 : 8}
            letterSpacing="-.1"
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
          strokeWidth={size === "sm" ? 2.2 : 1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {GLYPHS[tool.glyph]}
        </svg>
      )}
    </span>
  );
}
