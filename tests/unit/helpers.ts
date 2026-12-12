import sharp from "sharp";

/** Real encoded images from sharp, so detection is tested against genuine encoder output. */
export async function makeImage(
  format: "jpeg" | "png" | "webp",
  width: number,
  height: number,
  opts: { alpha?: boolean; lossless?: boolean } = {},
): Promise<Uint8Array> {
  const channels = opts.alpha ? 4 : 3;
  const img = sharp({
    create: {
      width,
      height,
      channels,
      background: { r: 200, g: 90, b: 30, alpha: opts.alpha ? 0.5 : 1 },
    },
  });
  const buf =
    format === "jpeg"
      ? await img.jpeg({ quality: 80 }).toBuffer()
      : format === "png"
        ? await img.png().toBuffer()
        : await img
            .webp(opts.lossless ? { lossless: true } : { quality: 80 })
            .toBuffer();
  return new Uint8Array(buf);
}

export function bytes(...parts: (number[] | string)[]): Uint8Array {
  const out: number[] = [];
  for (const p of parts) {
    if (typeof p === "string") for (const ch of p) out.push(ch.charCodeAt(0));
    else out.push(...p);
  }
  return new Uint8Array(out);
}
