use super::Frame;

pub const TILE: usize = 32;
pub const SOLID: u16 = 1;
pub const GRAPHIC: u16 = 2;
pub const GRADIENT: u16 = 4;
pub const TEXT: u16 = 8;
pub const SCAN: u16 = 16;
pub const PHOTO: u16 = 32;
pub const DETAIL: u16 = 64;
pub const NOISE: u16 = 128;
pub const TRANSPARENCY: u16 = 256;
pub const PATTERN: u16 = 512;

/// Independent flags for each tile. Text and scan are hints, never OCR.
pub fn analyze(f: Frame<'_>) -> Vec<u16> {
    let mut tiles = Vec::with_capacity(f.w.div_ceil(TILE) * f.h.div_ceil(TILE));
    for top in (0..f.h).step_by(TILE) {
        for left in (0..f.w).step_by(TILE) {
            let (w, h) = ((f.w - left).min(TILE), (f.h - top).min(TILE));
            let n = w * h;
            let mut flags = 0;
            let mut bins = [0u64; 8];
            let mut colors = 0;
            let (mut edges, mut varied, mut jumps, mut light, mut dark, mut turns) =
                (0, 0, 0, 0, 0, 0);
            let mut solid = true;
            let first = f.pixel(left, top);
            let mut above = [0i32; TILE];
            for y in 0..h {
                let mut last = 0i32;
                let mut slope = 0;
                for (x, up) in above.iter_mut().enumerate().take(w) {
                    let p = f.pixel(left + x, top + y);
                    solid &= p == first;
                    if p[3] != 255 {
                        flags |= TRANSPARENCY;
                    }
                    let [r, g, b, _] = p.map(i32::from);
                    let bin = ((r >> 5) * 64 + (g >> 5) * 8 + (b >> 5)) as usize;
                    let slot = &mut bins[bin / 64];
                    let bit = 1u64 << (bin % 64);
                    colors += usize::from(*slot & bit == 0);
                    *slot |= bit;
                    let l = (77 * r + 150 * g + 29 * b) >> 8;
                    light += usize::from(l >= 212);
                    dark += usize::from(l <= 96);
                    let dx = if x > 0 { l - last } else { 0 };
                    let dy = if y > 0 { l - *up } else { 0 };
                    let d = dx.abs().max(dy.abs());
                    edges += usize::from(d >= 50);
                    varied += usize::from(d > 0);
                    jumps += usize::from(d > 12);
                    turns += usize::from(dx * slope < -256);
                    slope = dx;
                    last = l;
                    *up = l;
                }
            }
            if solid {
                flags |= SOLID;
            } else {
                if colors <= 12 && varied * 2 < n {
                    flags |= GRAPHIC;
                }
                if varied * 3 >= n && jumps == 0 {
                    flags |= GRADIENT;
                }
                if edges * 9 > n || turns * 5 > n {
                    flags |= DETAIL;
                }
                if light * 2 > n && dark * 100 > n && edges * 30 > n {
                    flags |= TEXT;
                }
                if flags & TEXT != 0 && varied > edges + n / 8 {
                    flags |= SCAN;
                }
                if colors >= 20 && varied * 2 > n {
                    flags |= PHOTO;
                }
                if turns * 3 > n && colors > 24 {
                    flags |= NOISE;
                }
                if (left >= TILE && equal_tile(f, left, top, left - TILE, top, w, h))
                    || (top >= TILE && equal_tile(f, left, top, left, top - TILE, w, h))
                {
                    flags |= PATTERN;
                }
            }
            tiles.push(flags);
        }
    }
    tiles
}
fn equal_tile(f: Frame<'_>, x: usize, y: usize, a: usize, b: usize, w: usize, h: usize) -> bool {
    (0..h).all(|i| {
        let l = ((y + i) * f.w + x) * 4;
        let r = ((b + i) * f.w + a) * 4;
        f.bytes[l..l + w * 4] == f.bytes[r..r + w * 4]
    })
}

/// A negative preflight may miss a saving. A positive one still requires an
/// exact palette/geometry match, independent decoding and the caller's size cap.
pub fn suitable(tiles: &[u16]) -> bool {
    !tiles.is_empty()
        && tiles
            .iter()
            .filter(|&&v| v & (PHOTO | NOISE) != 0 && v & PATTERN == 0)
            .count()
            * 8
            <= tiles.len()
}
