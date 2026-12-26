/**
 * Splits the picture of a scanned page into ink and paper. The ink keeps its full resolution as one
 * bit per pixel, so letters stay sharp. Paper and photos change slowly and need far fewer pixels.
 * Areas that look like a photo are left to the paper layer, where nothing is cut to black and white.
 */
export interface Samples {
  readonly width: number;
  readonly height: number;
  readonly channels: 1 | 3 | 4;
  readonly data: Uint8Array | Uint8ClampedArray;
}
export interface Plane {
  readonly width: number;
  readonly height: number;
  /** Packed RGB. */
  readonly data: Uint8Array;
}
export interface Layers {
  /** Size of `mask`. It can be finer than the picture when that has few pixels per letter. */
  readonly width: number;
  readonly height: number;
  /** One bit per pixel, 1 = ink, every row on whole bytes. */
  readonly mask: Uint8Array;
  /** The one colour of all ink, or null when it has several. */
  readonly solid: readonly [number, number, number] | null;
  readonly ink: Plane;
  readonly paper: Plane;
  /** Share of the page that holds photos or other continuous tones. */
  readonly tones: number;
}

const BINS = 64;
/** Difference in brightness, out of 255, between ink and paper that counts as writing. */
const CONTRAST = 34;

/** Brightness of every pixel, at twice the size when letters have too few pixels. */
function brightness(
  { width, height, channels, data }: Samples,
  twice: boolean,
) {
  const y = new Uint8Array(width * height);
  if (channels === 1) y.set(data);
  else
    for (let i = 0, j = 0; i < y.length; i++, j += channels)
      y[i] = (77 * data[j]! + 150 * data[j + 1]! + 29 * data[j + 2]!) >> 8;
  if (!twice) return { y, w: width, h: height };
  // Catmull-Rom between pixels keeps outlines round. Weights are -1, 9, 9, -1 out of 16.
  const w = width * 2,
    h = height * 2;
  const wide = new Uint8Array(w * height);
  const mix = (a: number, b: number, c: number, d: number) => {
    const v = (9 * (b + c) - a - d + 8) >> 4;
    return v < 0 ? 0 : v > 255 ? 255 : v;
  };
  for (let row = 0; row < height; row++) {
    const from = row * width,
      to = row * w,
      last = from + width - 1;
    for (let x = 0; x < width; x++) {
      const i = from + x;
      wide[to + 2 * x] = y[i]!;
      wide[to + 2 * x + 1] = mix(
        y[Math.max(from, i - 1)]!,
        y[i]!,
        y[Math.min(last, i + 1)]!,
        y[Math.min(last, i + 2)]!,
      );
    }
  }
  const out = new Uint8Array(w * h);
  for (let row = 0; row < height; row++) {
    const at = (r: number) => Math.max(0, Math.min(height - 1, r)) * w;
    const a = at(row - 1),
      b = at(row),
      c = at(row + 1),
      d = at(row + 2);
    out.set(wide.subarray(b, b + w), row * 2 * w);
    const to = (row * 2 + 1) * w;
    for (let x = 0; x < w; x++)
      out[to + x] = mix(wide[a + x]!, wide[b + x]!, wide[c + x]!, wide[d + x]!);
  }
  return { y: out, w, h };
}

/**
 * For every block, the brightness that divides ink from paper around it. Zero = no ink here:
 * empty paper, or tones that belong to a photo.
 */
function thresholds(y: Uint8Array, w: number, h: number, size: number) {
  const across = Math.ceil(w / size),
    down = Math.ceil(h / size),
    count = across * down;
  const bins = new Uint16Array(count * BINS);
  for (let row = 0; row < h; row++) {
    const line = Math.floor(row / size) * across;
    for (let x = 0, i = row * w; x < w; x += size) {
      const to = (line + x / size) * BINS;
      for (const end = Math.min(w, x + size) + row * w; i < end; i++)
        bins[to + (y[i]! >> 2)]!++;
    }
  }
  // The paper's own brightness: the level most blocks reach, whatever is printed on them.
  const levels = new Uint8Array(count);
  const spots = new Uint32Array(BINS);
  for (let i = 0; i < count; i++) {
    let left = 0;
    for (let b = 0; b < BINS; b++) left += bins[i * BINS + b]!;
    left *= 0.2;
    let b = BINS - 1;
    while (b > 0 && (left -= bins[i * BINS + b]!) > 0) b--;
    levels[i] = b;
    spots[b]!++;
  }
  let light = BINS - 1;
  for (let seen = 0; light > 0; light--)
    if ((seen += spots[light]!) > count * 0.1) break;
  const cut = new Float32Array(count);
  /** 0 = plain, 1 = writing, 2 = tones, 3 = flat and dark. */
  const kind = new Uint8Array(count);
  const seen = new Uint32Array(BINS);
  for (let by = 0; by < down; by++)
    for (let bx = 0; bx < across; bx++) {
      seen.fill(0);
      for (let j = Math.max(0, by - 1); j <= Math.min(down - 1, by + 1); j++)
        for (
          let i = Math.max(0, bx - 1);
          i <= Math.min(across - 1, bx + 1);
          i++
        ) {
          const from = (j * across + i) * BINS;
          for (let b = 0; b < BINS; b++) seen[b]! += bins[from + b]!;
        }
      let total = 0,
        sum = 0,
        squares = 0;
      for (let b = 0; b < BINS; b++) {
        total += seen[b]!;
        sum += b * seen[b]!;
        squares += b * b * seen[b]!;
      }
      const spread = squares / total - (sum / total) ** 2;
      // Otsu: the split that explains most of the spread.
      let below = 0,
        dark = 0,
        best = 0,
        low = 0,
        high = 0;
      for (let b = 0; b < BINS - 1; b++) {
        below += seen[b]!;
        dark += b * seen[b]!;
        if (!below || below === total) continue;
        const m0 = dark / below,
          m1 = (sum - dark) / (total - below);
        const between = (below / total) * (1 - below / total) * (m1 - m0) ** 2;
        if (between > best) {
          best = between;
          low = m0;
          high = m1;
        }
      }
      const at = by * across + bx;
      if ((high - low) * 4 < CONTRAST) {
        // Flat, but clearly darker than the paper: part of a photo or a coloured area.
        if (levels[at]! < light * 0.72) kind[at] = 3;
        continue;
      }
      // Writing has two brightnesses and little in between. Photos fill the gap.
      let middle = 0;
      const from = low + (high - low) * 0.3,
        to = high - (high - low) * 0.3;
      for (let b = Math.ceil(from); b <= to; b++) middle += seen[b]!;
      const clear = best / (spread || 1);
      kind[at] = clear > 0.72 && middle / total < 0.24 ? 1 : 2;
      cut[at] = (low + high) * 2 + 2;
    }
  return { across, down, cut, kind };
}

/** Writing next to photos is still writing, and dark hair in a photo is still photo. */
function settle(kind: Uint8Array, across: number, down: number) {
  const reach = 4;
  // Running sums over the page, so each neighbourhood costs four look-ups.
  const sums = (of: number) => {
    const s = new Uint32Array((across + 1) * (down + 1));
    for (let y = 0; y < down; y++)
      for (let x = 0, row = 0; x < across; x++) {
        row += kind[y * across + x] === of ? 1 : 0;
        s[(y + 1) * (across + 1) + x + 1] = s[y * (across + 1) + x + 1]! + row;
      }
    return s;
  };
  const writing = sums(1),
    tones = sums(2),
    dark = sums(3);
  const out = new Uint8Array(kind.length);
  for (let y = 0; y < down; y++)
    for (let x = 0; x < across; x++) {
      const at = y * across + x;
      if (!kind[at]) continue;
      const inside = (s: Uint32Array, reach: number) => {
        const x0 = Math.max(0, x - reach),
          x1 = Math.min(across, x + reach + 1),
          y0 = Math.max(0, y - reach) * (across + 1),
          y1 = Math.min(down, y + reach + 1) * (across + 1);
        return s[y1 + x1]! - s[y0 + x1]! - s[y1 + x0]! + s[y0 + x0]!;
      };
      // The edge of a dark area has two brightnesses like writing, but belongs to the area.
      const edge = kind[at] === 3 || inside(dark, 3) > 0;
      out[at] =
        !edge && inside(writing, reach) > 2 * inside(tones, reach) ? 1 : 2;
    }
  return out;
}

/** Marks every pixel darker than the threshold, which changes smoothly between blocks. */
function binarise(
  y: Uint8Array,
  w: number,
  h: number,
  size: number,
  across: number,
  down: number,
  cut: Float32Array,
) {
  const stride = (w + 7) >> 3;
  const mask = new Uint8Array(stride * h);
  const line = new Float32Array(across);
  for (let row = 0; row < h; row++) {
    const v = Math.max(0, Math.min(down - 1, (row + 0.5) / size - 0.5));
    const top = Math.floor(v),
      under = Math.min(down - 1, top + 1),
      f = v - top;
    let any = false;
    for (let b = 0; b < across; b++) {
      const p = cut[top * across + b]!,
        q = cut[under * across + b]!;
      // Next to a block without ink the threshold stays level instead of fading out.
      line[b] = p && q ? p + (q - p) * f : f < 0.5 ? p : q;
      any ||= line[b]! > 0;
    }
    if (!any) continue;
    const from = row * w,
      to = row * stride;
    for (let b = 0; b < across; b++) {
      const here = line[b]!;
      const x0 = b * size,
        x1 = Math.min(w, x0 + size),
        half = x0 + size / 2;
      if (!here) continue;
      const before = (b && line[b - 1]) || here,
        after = (b < across - 1 && line[b + 1]) || here;
      for (let x = x0; x < x1; x++) {
        const d = (x + 0.5 - half) / size;
        const t =
          d < 0 ? here + (here - before) * d : here + (after - here) * d;
        if (y[from + x]! < t) mask[to + (x >> 3)]! |= 128 >> (x & 7);
      }
    }
  }
  return { mask, stride };
}

/** Drops single specks and fills single holes. They cost bytes and carry no writing. */
function clean(mask: Uint8Array, stride: number, h: number) {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++)
    for (let i = 0, at = y * stride; i < stride; i++, at++) {
      const v = mask[at]!;
      const up = y ? mask[at - stride]! : 0,
        low = y < h - 1 ? mask[at + stride]! : 0;
      const left = (v >> 1) | (i ? (mask[at - 1]! & 1) << 7 : 0),
        right = ((v << 1) & 255) | (i < stride - 1 ? mask[at + 1]! >> 7 : 0);
      out[at] = (v & (up | low | left | right)) | (up & low & left & right);
    }
  return out;
}

/** Fills cells without a colour from their surroundings, coarse to fine. */
function fill(rgb: Float32Array, weight: Float32Array, w: number, h: number) {
  if (w <= 1 && h <= 1) return;
  const w2 = (w + 1) >> 1,
    h2 = (h + 1) >> 1;
  const small = new Float32Array(w2 * h2 * 3),
    known = new Float32Array(w2 * h2);
  let holes = false;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        to = (y >> 1) * w2 + (x >> 1),
        n = weight[i]!;
      if (!n) {
        holes = true;
        continue;
      }
      known[to]! += n;
      for (let c = 0; c < 3; c++) small[to * 3 + c]! += rgb[i * 3 + c]! * n;
    }
  if (!holes) return;
  for (let i = 0; i < known.length; i++)
    if (known[i]) {
      for (let c = 0; c < 3; c++) small[i * 3 + c]! /= known[i]!;
      known[i] = Math.min(1, known[i]!);
    }
  fill(small, known, w2, h2);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (weight[i]) continue;
      const u = Math.max(0, Math.min(w2 - 1, (x - 0.5) / 2)),
        v = Math.max(0, Math.min(h2 - 1, (y - 0.5) / 2));
      const x0 = Math.floor(u),
        y0 = Math.floor(v),
        x1 = Math.min(w2 - 1, x0 + 1),
        y1 = Math.min(h2 - 1, y0 + 1),
        fx = u - x0,
        fy = v - y0;
      const a = (y0 * w2 + x0) * 3,
        b = (y0 * w2 + x1) * 3,
        d = (y1 * w2 + x0) * 3,
        e = (y1 * w2 + x1) * 3;
      for (let c = 0; c < 3; c++)
        rgb[i * 3 + c] =
          (small[a + c]! * (1 - fx) + small[b + c]! * fx) * (1 - fy) +
          (small[d + c]! * (1 - fx) + small[e + c]! * fx) * fy;
      weight[i] = 1;
    }
}

function plane(rgb: Float32Array, width: number, height: number): Plane {
  const data = new Uint8Array(rgb.length);
  for (let i = 0; i < data.length; i++)
    data[i] = Math.max(0, Math.min(255, Math.round(rgb[i]!)));
  return { width, height, data };
}

/**
 * Share of the writing whose background has a different tint from the rest. Paper keeps its tint in
 * shadow too. Behind the grain of a photo the colour changes from place to place.
 */
function tintChanges(paper: Float32Array, at: readonly number[]) {
  const red: number[] = [],
    green: number[] = [];
  for (const i of at) {
    const sum = paper[i]! + paper[i + 1]! + paper[i + 2]! + 1;
    red.push(paper[i]! / sum);
    green.push(paper[i + 1]! / sum);
  }
  const middle = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;
  const r = middle(red),
    g = middle(green);
  let other = 0;
  for (let i = 0; i < red.length; i++)
    if (Math.abs(red[i]! - r) + Math.abs(green[i]! - g) > 0.05) other++;
  return other / red.length;
}

/**
 * The layers of a scanned page, or null when it holds too little writing to gain from them.
 * `dpi` is how finely the picture is shown: its pixels per inch on the page.
 */
export function separate(source: Samples, dpi: number): Layers | null {
  const { width, height, channels, data } = source;
  const twice = dpi < 220 && width * height <= 6_000_000;
  const { y, w, h } = brightness(source, twice);
  const fine = twice ? dpi * 2 : dpi;
  const size = Math.max(8, Math.min(48, Math.round(fine / 18)));
  const found = thresholds(y, w, h, size);
  const { across, down, cut } = found;
  const kind = settle(found.kind, across, down);
  let writing = 0,
    tones = 0;
  for (let i = 0; i < kind.length; i++) {
    if (kind[i] === 1) writing++;
    else cut[i] = 0;
    if (kind[i] === 2) tones++;
  }
  // Mostly tones: a photo. The rest is too little to gain from.
  if (writing < kind.length * 0.015 || tones > kind.length * 0.6) return null;
  const { mask: rough, stride } = binarise(y, w, h, size, across, down, cut);
  const mask = clean(rough, stride, h);

  const step = twice ? 2 : 1;
  const inked = (x: number, row: number) =>
    (mask[row * stride + (x >> 3)]! >> (7 - (x & 7))) & 1;
  // Paper keeps up to about 170 dots per inch, ink colours change far more slowly than that.
  // Photos on the page are left at the resolution that the gentlest setting asks for.
  const photos = tones > kind.length * 0.01;
  const cell = Math.max(
      1,
      photos ? Math.floor(dpi / 200) : Math.round(dpi / 170),
    ),
    blot = Math.max(3, Math.round(dpi / 38));
  const pw = Math.ceil(width / cell),
    ph = Math.ceil(height / cell),
    iw = Math.ceil(width / blot),
    ih = Math.ceil(height / blot);
  const paper = new Float32Array(pw * ph * 3),
    paperSeen = new Float32Array(pw * ph),
    ink = new Float32Array(iw * ih * 3),
    inkSeen = new Float32Array(iw * ih);
  const second = channels > 1 ? 1 : 0,
    third = channels > 1 ? 2 : 0;
  for (let row = 0; row < height; row++) {
    const line = Math.floor(row / cell) * pw,
      inkLine = Math.floor(row / blot) * iw;
    const my = row * step;
    const up = Math.max(0, my - 1),
      low = Math.min(h - 1, my + step);
    for (let x = 0, i = row * width * channels; x < width; x++, i += channels) {
      const mx = x * step;
      const l = Math.max(0, mx - 1),
        r = Math.min(w - 1, mx + step);
      const here = inked(mx, my);
      const around =
        inked(l, my) + inked(r, my) + inked(mx, up) + inked(mx, low);
      // Edge pixels are a mix of both and would leave a halo in either layer.
      if (!here && !around) {
        const to = line + Math.floor(x / cell);
        paperSeen[to]!++;
        paper[to * 3]! += data[i]!;
        paper[to * 3 + 1]! += data[i + second]!;
        paper[to * 3 + 2]! += data[i + third]!;
      } else if (here && around === 4) {
        const to = inkLine + Math.floor(x / blot);
        inkSeen[to]!++;
        ink[to * 3]! += data[i]!;
        ink[to * 3 + 1]! += data[i + second]!;
        ink[to * 3 + 2]! += data[i + third]!;
      }
    }
  }
  const average = (sum: Float32Array, seen: Float32Array) => {
    for (let i = 0; i < seen.length; i++)
      if (seen[i]) for (let c = 0; c < 3; c++) sum[i * 3 + c]! /= seen[i]!;
  };
  average(paper, paperSeen);
  average(ink, inkSeen);
  // One colour for all ink, unless a few neighbouring spots clearly differ from the rest.
  const mean = [0, 0, 0];
  let total = 0;
  for (let i = 0; i < inkSeen.length; i++) {
    total += inkSeen[i]!;
    for (let c = 0; c < 3; c++) mean[c]! += ink[i * 3 + c]! * inkSeen[i]!;
  }
  for (let c = 0; c < 3; c++) mean[c] = total ? mean[c]! / total : 0;
  let other = 0;
  const enough = Math.max(4, blot * blot * 0.08);
  for (let i = 0; i < inkSeen.length; i++)
    if (
      inkSeen[i]! >= enough &&
      Math.max(...mean.map((m, c) => Math.abs(m - ink[i * 3 + c]!))) > 44
    )
      other++;
  for (const seen of [paperSeen, inkSeen])
    for (let i = 0; i < seen.length; i++) if (seen[i]) seen[i] = 1;
  fill(paper, paperSeen, pw, ph);
  const behind: number[] = [];
  for (let i = 0; i < kind.length; i++)
    if (kind[i] === 1) {
      const px = Math.floor((((i % across) + 0.5) * size) / step / cell),
        py = Math.floor(((Math.floor(i / across) + 0.5) * size) / step / cell);
      behind.push((Math.min(ph - 1, py) * pw + Math.min(pw - 1, px)) * 3);
    }
  if (tintChanges(paper, behind) > 0.3) return null;
  fill(ink, inkSeen, iw, ih);
  return {
    width: w,
    height: h,
    mask,
    solid:
      other < 3
        ? (mean.map((m) => Math.round(m)) as [number, number, number])
        : null,
    ink: plane(ink, iw, ih),
    paper: plane(paper, pw, ph),
    tones: tones / kind.length,
  };
}

/** The mask at a smaller size: a pixel is ink when at least half of its area is. */
export function shrinkMaskBits(
  { mask, width, height }: Pick<Layers, "mask" | "width" | "height">,
  w: number,
  h: number,
): Uint8Array {
  const stride = (width + 7) >> 3,
    to = (w + 7) >> 3;
  const out = new Uint8Array(to * h);
  const sums = new Uint32Array(w);
  const column = new Uint32Array(width);
  for (let x = 0; x < width; x++) column[x] = Math.floor((x * w) / width);
  const wide = new Uint32Array(w);
  for (let x = 0; x < width; x++) wide[column[x]!]!++;
  for (let y = 0, row = 0; y < h; y++) {
    sums.fill(0);
    const end = Math.max(row + 1, Math.floor(((y + 1) * height) / h));
    const rows = end - row;
    for (; row < end; row++)
      for (let i = 0, from = row * stride; i < stride; i++) {
        const v = mask[from + i]!;
        if (!v) continue;
        for (let b = 0; b < 8; b++)
          if (v & (128 >> b)) sums[column[i * 8 + b]!]!++;
      }
    for (let x = 0; x < w; x++)
      if (sums[x]! * 2 >= wide[x]! * rows)
        out[y * to + (x >> 3)]! |= 128 >> (x & 7);
  }
  return out;
}
