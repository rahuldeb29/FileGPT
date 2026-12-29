//! Internal experiment only. All parameters, dimensions, model resources, error
//! bound, decoded CRC and zlib bytes are charged. No document export uses this.
use super::{graphics::tile, pixel_count, Frame};
use flate2::{write::ZlibEncoder, Compression, Decompress, FlushDecompress, Status};
use std::io::Write;

const MODEL_ONLY: u8 = 0x80;

#[derive(Clone, Copy)]
pub enum Mode {
    Exact,
    /// Explicit opt-in. Round RGB to the nearest representable residual,
    /// preserving alpha exactly. The bound is in straight 8-bit samples.
    Experimental {
        max_error: u8,
    },
}

struct Model<'a> {
    w: usize,
    h: usize,
    tw: usize,
    th: usize,
    data: &'a [u8],
}

impl Model<'_> {
    fn predict(&self, x: usize, y: usize, c: usize) -> u8 {
        if self.tw != 0 {
            return self.data[4 * ((y % self.th) * self.tw + x % self.tw) + c];
        }
        // Bilinear interpolation in two integer steps, including 1-pixel axes.
        let blend = |a: usize, b: usize, i: usize, n: usize| {
            let k = n.saturating_sub(1).max(1);
            (a * (k - i) + b * i + k / 2) / k
        };
        let across = |s| {
            blend(
                self.data[s + c] as usize,
                self.data[s + c + 4] as usize,
                x,
                self.w,
            )
        };
        blend(across(0usize), across(8), y, self.h) as u8
    }
}

pub fn encode(f: Frame<'_>, mode: Mode) -> Option<Vec<u8>> {
    let error = match mode {
        Mode::Exact => 0,
        Mode::Experimental {
            max_error: e @ 1..=4,
        } => e,
        _ => return None,
    };
    let (mut tw, mut th) = tile(f);
    let mut data = Vec::new();
    if tw * th <= 4096 && tw * th * 2 <= f.w * f.h {
        for row in f.bytes.chunks_exact(f.w * 4).take(th) {
            data.extend(&row[..tw * 4]);
        }
    } else {
        tw = 0;
        th = 0;
        for y in [0, f.h - 1] {
            for x in [0, f.w - 1] {
                data.extend(f.pixel(x, y));
            }
        }
    }
    let model = Model {
        w: f.w,
        h: f.h,
        tw,
        th,
        data: &data,
    };
    let mut header = Vec::from(*b"FSR2");
    for n in [f.w, f.h, tw, th] {
        header.extend((n as u16).to_le_bytes());
    }
    header.push(error);
    header.extend([0; 4]);
    // The period search compared every row and column. The tile reproduces
    // even clipped final repetitions exactly. Store its pixels once.
    if tw != 0 {
        header[12] |= MODEL_ONLY;
        header[13..17].copy_from_slice(&crc32fast::hash(f.bytes).to_le_bytes());
        let mut encoder = ZlibEncoder::new(header, Compression::default());
        encoder.write_all(&data).ok()?;
        return encoder.finish().ok();
    }
    header.extend(data.iter());
    // Delay allocation and compression until the first nonzero residual.
    let mut encoder = None;
    let mut crc = crc32fast::Hasher::new();
    let mut row = vec![0; f.w * 4];
    let step = 2 * i16::from(error) + 1;
    for (y, line) in f.bytes.chunks_exact(f.w * 4).enumerate() {
        for (i, &v) in line.iter().enumerate() {
            row[i] = if error == 0 || i % 4 == 3 {
                v
            } else {
                let base = model.predict(i / 4, y, i % 4);
                let delta = i16::from(v) - i16::from(base);
                let q = (delta + delta.signum() * i16::from(error)) / step;
                (i16::from(base) + q * step).clamp(0, 255) as u8
            };
        }
        crc.update(&row);
        for (i, v) in row.iter_mut().enumerate() {
            *v = v.wrapping_sub(model.predict(i / 4, y, i % 4));
        }
        if encoder.is_none() && row.iter().any(|&v| v != 0) {
            let mut z = ZlibEncoder::new(std::mem::take(&mut header), Compression::default());
            // The preceding rows were predicted exactly. Materialize one
            // zero row only if the packet actually needs residuals.
            if y != 0 {
                let zeros = vec![0; row.len()];
                for _ in 0..y {
                    z.write_all(&zeros).ok()?;
                }
            }
            encoder = Some(z);
        }
        if let Some(z) = &mut encoder {
            z.write_all(&row).ok()?;
        }
    }
    let mut out = if let Some(z) = encoder {
        z.finish().ok()?
    } else {
        header[12] |= MODEL_ONLY;
        header
    };
    out[13..17].copy_from_slice(&crc.finalize().to_le_bytes());
    Some(out)
}

fn inflate(bytes: &[u8], len: usize) -> Option<Vec<u8>> {
    let mut out = vec![0; len + 1];
    let mut stream = Decompress::new(true);
    if stream
        .decompress(bytes, &mut out, FlushDecompress::Finish)
        .ok()?
        != Status::StreamEnd
        || stream.total_in() != bytes.len() as u64
        || stream.total_out() != len as u64
    {
        return None;
    }
    out.truncate(len);
    Some(out)
}

pub fn decode(bytes: &[u8], allowed_error: u8) -> Option<Vec<u8>> {
    if bytes.get(..4)? != b"FSR2" || *bytes.get(12)? & !MODEL_ONLY > allowed_error.min(4) {
        return None;
    }
    let dimension = |i: usize| u16::from_le_bytes([bytes[i], bytes[i + 1]]) as usize;
    let (w, h, tw, th) = (dimension(4), dimension(6), dimension(8), dimension(10));
    let len = 4 * pixel_count(w, h)?;
    if tw > w || th > h || (tw == 0) != (th == 0) || tw * th > 4096 {
        return None;
    }
    let only = bytes[12] & MODEL_ONLY != 0;
    let tile_data;
    let (data, mut out) = if tw != 0 {
        if !only {
            return None;
        }
        tile_data = inflate(bytes.get(17..)?, 4 * tw * th)?;
        (tile_data.as_slice(), vec![0; len])
    } else {
        let corners = bytes.get(17..33)?;
        let residual = if only {
            if bytes.len() != 33 {
                return None;
            }
            vec![0; len]
        } else {
            inflate(&bytes[33..], len)?
        };
        (corners, residual)
    };
    let model = Model { w, h, tw, th, data };
    for (y, row) in out.chunks_exact_mut(4 * w).enumerate() {
        for (i, v) in row.iter_mut().enumerate() {
            *v = v.wrapping_add(model.predict(i / 4, y, i % 4));
        }
    }
    (crc32fast::hash(&out).to_le_bytes() == bytes[13..17]).then_some(out)
}
