use super::{analyze, suitable, Frame};
use flate2::{write::ZlibEncoder, Compression};
use std::{collections::BTreeMap, fmt::Write as _, io::Write};

fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], bytes: &[u8]) {
    out.extend((bytes.len() as u32).to_be_bytes());
    let start = out.len();
    out.extend(kind);
    out.extend(bytes);
    out.extend(crc32fast::hash(&out[start..]).to_be_bytes());
}

/// No quantization. Alpha, including hidden RGB at zero alpha, is a palette component.
pub fn indexed_png(f: Frame<'_>, limit: usize) -> Option<Vec<u8>> {
    if limit < 82 {
        return None;
    }
    let mut palette = BTreeMap::new();
    let mut rgb = Vec::new();
    let mut alpha = Vec::new();
    let mut last = None;
    for p in f.bytes.chunks_exact(4) {
        if last == Some(p) {
            continue;
        }
        last = Some(p);
        let next = palette.len();
        if let std::collections::btree_map::Entry::Vacant(e) = palette.entry(p) {
            if next == 256 {
                return None;
            }
            e.insert(next as u8);
            rgb.extend(&p[..3]);
            alpha.push(p[3]);
        }
    }
    let bits = match palette.len() {
        0..=2 => 1,
        3..=4 => 2,
        5..=16 => 4,
        _ => 8,
    };
    let mut out = Vec::from(*b"\x89PNG\r\n\x1a\n");
    let mut header = Vec::new();
    header.extend((f.w as u32).to_be_bytes());
    header.extend((f.h as u32).to_be_bytes());
    header.extend([bits as u8, 3, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &header);
    chunk(&mut out, b"PLTE", &rgb);
    while alpha.last() == Some(&255) {
        alpha.pop();
    }
    if !alpha.is_empty() {
        chunk(&mut out, b"tRNS", &alpha);
    }
    if out.len() + 24 >= limit {
        return None;
    }
    let mut z = ZlibEncoder::new(Vec::new(), Compression::default());
    let mut row = vec![0; 1 + (bits * f.w).div_ceil(8)];
    let mut index = 0;
    last = None;
    for pixels in f.bytes.chunks_exact(4 * f.w) {
        row.fill(0);
        for (x, p) in pixels.chunks_exact(4).enumerate() {
            if last != Some(p) {
                index = palette[p];
                last = Some(p);
            }
            row[1 + x * bits / 8] |= index << (8 - bits - x * bits % 8);
        }
        z.write_all(&row).ok()?;
        if z.get_ref().len() + out.len() + 24 >= limit {
            return None;
        }
    }
    chunk(&mut out, b"IDAT", &z.finish().ok()?);
    chunk(&mut out, b"IEND", &[]);
    (out.len() < limit).then_some(out)
}

// Find a short exact period even when the first row is entirely blank.
// A prefix function limits comparisons to linear work per axis.
fn period(n: usize, equal: impl Fn(usize, usize) -> bool) -> usize {
    let mut prefix = vec![0; n];
    for i in 1..n {
        let mut k = prefix[i - 1];
        while k > 0 && !equal(i, k) {
            k = prefix[k - 1];
        }
        if equal(i, k) {
            k += 1;
        }
        prefix[i] = k;
    }
    let p = n - prefix[n - 1];
    if p * 2 <= n {
        p
    } else {
        n
    }
}
pub(crate) fn tile(f: Frame<'_>) -> (usize, usize) {
    let row = |y: usize| &f.bytes[y * f.w * 4..(y + 1) * f.w * 4];
    let h = period(f.h, |a, b| row(a) == row(b));
    let w = period(f.w, |a, b| (0..h).all(|y| f.pixel(a, y) == f.pixel(b, y)));
    (w, h)
}
fn color(p: [u8; 4]) -> String {
    format!("#{:02x}{:02x}{:02x}", p[0], p[1], p[2])
}
fn gradient(f: Frame<'_>, w: usize, h: usize) -> Option<String> {
    if w > 1 && h > 1 || w.max(h) < 3 {
        return None;
    }
    // An SVG gradient pads beyond the last stop. A ramp that restarts
    // along its own axis needs a repeating pattern instead.
    if (w > 1 && w != f.w) || (h > 1 && h != f.h) {
        return None;
    }
    let a = f.pixel(0, 0);
    let b = f.pixel(w - 1, h - 1);
    if a[3] != 255 || b[3] != 255 || a == b {
        return None;
    }
    let end = w.max(h) - 1;
    for i in 0..=end {
        let p = f.pixel(i.min(w - 1), i.min(h - 1));
        for c in 0..4 {
            let value = ((end - i) * a[c] as usize + i * b[c] as usize + end / 2) / end;
            if value != p[c] as usize {
                return None;
            }
        }
    }
    let axis = if w > 1 { "x" } else { "y" };
    let other = if w > 1 { "y" } else { "x" };
    Some(format!(
        r##"<linearGradient id="g" gradientUnits="userSpaceOnUse" {axis}1=".5" {axis}2="{end}.5" {other}2="0"><stop stop-color="{}"/><stop offset="1" stop-color="{}"/></linearGradient><path fill="url(#g)" d="M0 0H{}V{}H0Z"/>"##,
        color(a),
        color(b),
        f.w,
        f.h
    ))
}

/// Integer grid, no text, scripts or external references. The consumer MUST
/// rasterize and compare with the source before accepting a candidate.
pub fn svg(f: Frame<'_>, limit: usize) -> Option<String> {
    if limit < 100 || !suitable(&analyze(f)) {
        return None;
    }
    draw(f, limit)
}

pub(crate) fn draw(f: Frame<'_>, limit: usize) -> Option<String> {
    let limit = limit.min(512 * 1024);
    let (w, h) = tile(f);
    let mut out = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="{}" height="{}" viewBox="0 0 {} {}">"#,
        f.w, f.h, f.w, f.h
    );
    if let Some(g) = gradient(f, w, h) {
        out += &g;
    } else {
        let repeat = (w, h) != (f.w, f.h) && (w, h) != (1, 1);
        if repeat {
            write!(
                out,
                r#"<pattern id="p" patternUnits="userSpaceOnUse" width="{w}" height="{h}">"#
            )
            .ok()?;
        }
        let mut paths = BTreeMap::<[u8; 4], String>::new();
        let mut total = 0;
        let mut row = 0;
        while row < h {
            let mut bottom = row + 1;
            let line = |y: usize| &f.bytes[4 * f.w * y..4 * (f.w * y + w)];
            while bottom < h && line(bottom) == line(row) {
                bottom += 1;
            }
            let mut x = 0;
            while x < w {
                let p = f.pixel(x, row);
                let mut end = x + 1;
                while end < w && f.pixel(end, row) == p {
                    end += 1;
                }
                if p[3] == 255 {
                    let path = paths.entry(p).or_default();
                    let start = path.len();
                    let (r, b) = if (w, h) == (1, 1) {
                        (f.w, f.h)
                    } else {
                        (end, bottom)
                    };
                    write!(path, "M{x} {row}H{r}V{b}H{x}Z").ok()?;
                    total += path.len() - start;
                    if total >= limit || paths.len() > 256 {
                        return None;
                    }
                } else if p != [0; 4] {
                    return None;
                }
                x = end;
            }
            row = bottom;
        }
        for (p, d) in paths {
            write!(out, r#"<path fill="{}" d="{d}"/>"#, color(p)).ok()?;
        }
        if repeat {
            write!(
                out,
                r##"</pattern><path fill="url(#p)" d="M0 0H{}V{}H0Z"/>"##,
                f.w, f.h
            )
            .ok()?;
        }
    }
    out += "</svg>";
    (out.len() < limit).then_some(out)
}
