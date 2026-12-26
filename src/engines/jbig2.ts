/**
 * Lossless JBIG2 (ITU-T T.88) for one-bit pictures, as PDF embeds it: a page header and one generic
 * region, arithmetic coded with template 0 and row prediction. It never replaces a letter with a
 * similar one, because there is no symbol dictionary.
 */

/** Probability of the less likely symbol, by state. Table E.1 of the standard. */
const QE = [
  0x5601, 0x3401, 0x1801, 0x0ac1, 0x0521, 0x0221, 0x5601, 0x5401, 0x4801,
  0x3801, 0x3001, 0x2401, 0x1c01, 0x1601, 0x5601, 0x5401, 0x5101, 0x4801,
  0x3801, 0x3401, 0x3001, 0x2801, 0x2401, 0x2201, 0x1c01, 0x1801, 0x1601,
  0x1401, 0x1201, 0x1101, 0x0ac1, 0x09c1, 0x08a1, 0x0521, 0x0441, 0x02a1,
  0x0221, 0x0141, 0x0111, 0x0085, 0x0049, 0x0025, 0x0015, 0x0009, 0x0005,
  0x0001, 0x5601,
];
const AFTER_LIKELY = [
  1, 2, 3, 4, 5, 38, 7, 8, 9, 10, 11, 12, 13, 29, 15, 16, 17, 18, 19, 20, 21,
  22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40,
  41, 42, 43, 44, 45, 45, 46,
];
const AFTER_UNLIKELY = [
  1, 6, 9, 12, 29, 33, 6, 14, 14, 14, 17, 18, 20, 21, 14, 14, 15, 16, 17, 18,
  19, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  37, 38, 39, 40, 41, 42, 43, 46,
];
/** After an unlikely symbol these states also swap which symbol is the likely one. */
const SWAPS = [0, 6, 14];

// A state and its likely symbol share one number: state * 2 + symbol.
const PROBABILITY = new Uint16Array(94);
const LIKELY = new Uint8Array(94);
const UNLIKELY = new Uint8Array(94);
for (let s = 0; s < 47; s++)
  for (const symbol of [0, 1]) {
    const i = s * 2 + symbol;
    PROBABILITY[i] = QE[s]!;
    LIKELY[i] = AFTER_LIKELY[s]! * 2 + symbol;
    UNLIKELY[i] =
      AFTER_UNLIKELY[s]! * 2 + (SWAPS.includes(s) ? 1 - symbol : symbol);
  }
/** The context that codes "this row equals the one above". */
const SAME_ROW = 0x9b25;

/** `rows` holds one bit per pixel, 1 = ink, with every row starting on a new byte. */
function arithmetic(rows: Uint8Array, width: number, height: number) {
  const stride = (width + 7) >> 3;
  const states = new Uint8Array(1 << 16);
  // Rows with a margin, so the neighbours of the first and last pixel are simply empty.
  let above2 = new Uint8Array(width + 8);
  let above = new Uint8Array(width + 8);
  let row = new Uint8Array(width + 8);
  let out = new Uint8Array(4096 + (rows.length >> 3));
  // out[0] stands in for the byte before the first one. It is dropped at the end.
  let at = 0,
    a = 0x8000,
    c = 0,
    left = 12,
    wasSame = 0;
  for (let y = 0; y < height; y++) {
    const start = y * stride;
    let same = 1;
    for (let i = 0; i < stride; i++)
      if (rows[start + i] !== (y ? rows[start - stride + i] : 0)) {
        same = 0;
        break;
      }
    if (!same)
      for (let x = 0; x < width; x++)
        row[x + 4] = (rows[start + (x >> 3)]! >> (7 - (x & 7))) & 1;
    // First whether the row repeats, then its pixels when it does not.
    let context = SAME_ROW,
      bit = same ^ wasSame;
    wasSame = same;
    let far = (above2[4]! << 2) | (above2[5]! << 1) | above2[6]!,
      near = (above[4]! << 3) | (above[5]! << 2) | (above[6]! << 1) | above[7]!,
      before = 0;
    for (let x = 0; ; x++) {
      const state = states[context]!;
      const q = PROBABILITY[state]!;
      a -= q;
      let renormalise = true;
      if (bit === (state & 1)) {
        if (a & 0x8000) {
          c += q;
          renormalise = false;
        } else {
          if (a < q) a = q;
          else c += q;
          states[context] = LIKELY[state]!;
        }
      } else {
        if (a < q) c += q;
        else a = q;
        states[context] = UNLIKELY[state]!;
      }
      if (renormalise)
        do {
          a <<= 1;
          c <<= 1;
          if (--left === 0) {
            if (at + 8 > out.length) {
              const more = new Uint8Array(out.length * 2);
              more.set(out);
              out = more;
            }
            if (c >= 0x8000000 && out[at] !== 0xff) {
              out[at]!++;
              c &= 0x7ffffff;
            }
            // A byte after FF carries seven bits, so no carry can reach it.
            const bits = out[at] === 0xff ? 20 : 19;
            out[++at] = c >>> bits;
            c &= (1 << bits) - 1;
            left = bits === 20 ? 7 : 8;
          }
        } while (!(a & 0x8000));
      if (same || x === width) break;
      context = (far << 11) | (near << 4) | before;
      bit = row[x + 4]!;
      far = ((far << 1) | above2[x + 7]!) & 31;
      near = ((near << 1) | (above[x + 8] ?? 0)) & 127;
      before = ((before << 1) | bit) & 15;
    }
    const spare = above2;
    above2 = above;
    if (same) {
      above = spare;
      above.set(above2);
    } else {
      above = row;
      row = spare;
    }
  }
  // Flush: as many one bits as fit in the last interval.
  const limit = c + a;
  c |= 0xffff;
  if (c >= limit) c -= 0x8000;
  c *= 2 ** left;
  for (let i = 0; i < 2; i++) {
    if (c >= 0x8000000 && out[at] !== 0xff) {
      out[at]!++;
      c %= 0x8000000;
    }
    const bits = out[at] === 0xff ? 20 : 19;
    out[++at] = Math.floor(c / 2 ** bits);
    c = (c % 2 ** bits) * 2 ** (bits === 20 ? 7 : 8);
  }
  if (out[at] !== 0xff) out[++at] = 0xff;
  out[++at] = 0xac;
  return out.subarray(1, at + 1);
}

export function encodeJbig2(
  rows: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const data = arithmetic(rows, width, height);
  const out = new Uint8Array(11 + 19 + 11 + 26 + data.length);
  const view = new DataView(out.buffer);
  let at = 0;
  const segment = (number: number, type: number, length: number) => {
    view.setUint32(at, number);
    out[at + 4] = type;
    out[at + 6] = 1; // the page it belongs to
    view.setUint32(at + 7, length);
    at += 11;
  };
  segment(0, 48, 19); // page information
  view.setUint32(at, width);
  view.setUint32(at + 4, height);
  out[at + 16] = 1; // lossless
  at += 19;
  segment(1, 38, 26 + data.length); // immediate generic region
  view.setUint32(at, width);
  view.setUint32(at + 4, height);
  out[at + 17] = 8; // template 0 with row prediction
  out.set([3, -1, -3, -1, 2, -2, -2, -2], at + 18); // where the template looks
  out.set(data, at + 26);
  return out;
}
