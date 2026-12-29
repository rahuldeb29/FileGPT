export type ImageSize = { width: number; height: number };

// Use one crop for the visible tile rectangle. Decoding separately for each
// tile can make a browser reread the same compressed image dozens of times.
export function previewTiles(
  image: ImageSize,
  viewport: ImageSize,
  zoom: number,
  panX: number,
  panY: number,
  pixelRatio: number,
) {
  const { width, height } = image;
  const vw = viewport.width, vh = viewport.height;
  if (Math.min(width, height, vw, vh, zoom, pixelRatio) <= 0) return;
  const scale = Math.min(vw / width, vh / height) * zoom;
  const left = (vw - width * scale) / 2 + panX;
  const top = (vh - height * scale) / 2 + panY;
  // Never enlarge decoded samples. Limit either viewport axis to 1536
  // samples plus the two partial 256px boundary tiles, even in fullscreen.
  const density = Math.min(1, scale * Math.min(pixelRatio, 1536 / Math.max(vw, vh)));
  const step = Math.max(1, Math.floor(256 / density));
  function span(start: number, extent: number, limit: number) {
    const a = Math.max(0, Math.floor(-start / scale / step) * step);
    const b = Math.min(limit, Math.ceil((extent - start) / scale / step) * step);
    return [a, b - a] as const;
  }
  const [x, w] = span(left, vw, width);
  const [y, h] = span(top, vh, height);
  if (w <= 0 || h <= 0) return;
  const resizeWidth = Math.min(2048, Math.ceil(w * density));
  const resizeHeight = Math.min(2048, Math.ceil(h * density));
  return {
    x, y, w, h, resizeWidth, resizeHeight,
    left, top, scale,
    key: [x, y, w, h, resizeWidth, resizeHeight].join(","),
  };
}
