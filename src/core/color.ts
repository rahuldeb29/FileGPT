/** Names for the colour a picture mostly has, so "the blue image" can be told apart. */
const name = (r: number, g: number, b: number): string => {
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b);
  const light = (max + min) / 510,
    spread = (max - min) / 255;
  const saturation =
    spread === 0 ? 0 : spread / (1 - Math.abs(2 * light - 1) || 1);
  if (light < 0.12) return "black";
  if (light > 0.93) return "white";
  if (saturation < 0.16 || spread < 0.08)
    return light > 0.88 ? "white" : light < 0.2 ? "black" : "gray";
  let hue =
    max === r
      ? ((g - b) / (max - min)) % 6
      : max === g
        ? (b - r) / (max - min) + 2
        : (r - g) / (max - min) + 4;
  hue = (hue * 60 + 360) % 360;
  if (hue < 14 || hue >= 345) return light > 0.72 ? "pink" : "red";
  if (hue < 42) return light < 0.42 ? "brown" : "orange";
  if (hue < 68) return "yellow";
  if (hue < 170) return "green";
  if (hue < 255) return "blue";
  if (hue < 295) return "purple";
  return "pink";
};

/** The colour of at least half of the visible pixels in RGBA data. */
export function dominantColor(
  data: Uint8ClampedArray | Uint8Array,
): string | undefined {
  const votes = new Map<string, number>();
  let visible = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3]! < 128) continue;
    visible++;
    const key = name(data[i]!, data[i + 1]!, data[i + 2]!);
    votes.set(key, (votes.get(key) ?? 0) + 1);
  }
  const [best] = [...votes].sort((a, b) => b[1] - a[1]);
  return best && best[1] >= visible / 2 ? best[0] : undefined;
}
