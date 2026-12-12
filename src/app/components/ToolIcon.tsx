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
    <path d="M6 4v3.5c0 3 6 3.5 6 7V20M18 4v3.5c0 3-6 3.5-6 7M8.5 17.5 12 21l3.5-3.5" />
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
 * A tool's icon: a coloured tile in its file-type category colour with a white glyph, or a
 * short format label for conversions ("JPG", "PDF"). Original FileForge artwork.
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
  const glyph = size === "lg" ? 28 : size === "sm" ? 17 : 22;
  return (
    <span
      aria-hidden
      className={`relative inline-flex shrink-0 items-center justify-center text-white ${box} ${CATEGORY_BG[tool.category]}`}
    >
      {tool.letters ? (
        <>
          <span
            className={`font-mono font-bold tracking-tight ${size === "lg" ? "text-[15px]" : size === "sm" ? "text-[8.5px]" : "text-[11px]"}`}
          >
            {tool.letters}
          </span>
          <svg
            width={size === "sm" ? 9 : 13}
            height={size === "sm" ? 9 : 13}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`absolute ${size === "sm" ? "top-0.5 left-0.5" : "top-1 left-1"} opacity-90`}
          >
            <path d="M7 17 17 7m0 0H9m8 0v8" />
          </svg>
        </>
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
