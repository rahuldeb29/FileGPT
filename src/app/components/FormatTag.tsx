import type { ImageFormat } from "@/core/contracts/file";

const TAG_STYLE: Record<ImageFormat, string> = {
  jpeg: "bg-[#fbecd9] text-[#7a3e00] ring-[#efd2ae]",
  png: "bg-[#e3efe6] text-[#1f5131] ring-[#c6dccb]",
  webp: "bg-[#ece7f6] text-[#4a3a78] ring-[#d6cdea]",
};

const TAG_LABEL: Record<ImageFormat, string> = {
  jpeg: "JPG",
  png: "PNG",
  webp: "WEBP",
};

/** Compact, colour-coded format tag. Text-on-tint contrast is above 7:1. */
export function FormatTag({
  format,
  size = "sm",
}: {
  format: ImageFormat;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={[
        "inline-flex shrink-0 items-center justify-center rounded-[5px] font-mono font-semibold tracking-wide ring-1 ring-inset",
        size === "sm"
          ? "h-5 min-w-9 px-1.5 text-[10px]"
          : "h-6 min-w-11 px-2 text-[11px]",
        TAG_STYLE[format],
      ].join(" ")}
    >
      {TAG_LABEL[format]}
    </span>
  );
}
