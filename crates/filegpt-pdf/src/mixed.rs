//! Separate high-contrast marks and continuous tone in borrowed horizontal
//! spans. Keep every source sample. PDF predictors apply to a whole row,
//! so recombine the spans into one image before painting to avoid seams.
use flate2::{write::ZlibEncoder, Compression};
use std::io::Write;

const SPAN: usize = 32 * 3;

#[derive(Clone, Copy, PartialEq)]
enum Layer {
    Paper,
    Ink,
    Tone,
}

fn classify(span: &[u8]) -> Layer {
    let mut changes = 0;
    let mut hard = 0;
    for p in span.windows(6).step_by(3) {
        let d = p[0]
            .abs_diff(p[3])
            .max(p[1].abs_diff(p[4]))
            .max(p[2].abs_diff(p[5]));
        changes += usize::from(d > 0);
        hard += usize::from(d >= 64);
    }
    let n = span.len() / 3;
    if n >= 8 && changes * 3 >= n * 2 && hard * 3 < n {
        Layer::Tone
    } else if hard > 0 {
        Layer::Ink
    } else {
        Layer::Paper
    }
}

fn paeth(left: u8, above: u8, corner: u8) -> u8 {
    let a = i16::from(left);
    let b = i16::from(above);
    let c = i16::from(corner);
    let da = (b - c).abs();
    let db = (a - c).abs();
    let dc = (a + b - 2 * c).abs();
    if da <= db && da <= dc {
        left
    } else if db <= dc {
        above
    } else {
        corner
    }
}

/// Scores for photo spans use local residuals. In the foreground we count
/// disrupted flat runs instead, as ink/paper transitions repeat frequently.
fn filter(row: &[u8], prev: &[u8], layers: &[Layer], out: &mut [u8]) {
    if !layers.contains(&Layer::Tone) {
        out[0] = 0;
        out[1..].copy_from_slice(row);
        return;
    }
    let mut score = [0u64; 3];
    for (k, layer) in layers.iter().enumerate() {
        if *layer == Layer::Paper {
            continue;
        }
        for x in (k * SPAN..((k + 1) * SPAN).min(row.len())).step_by(6) {
            let left = if x >= 3 { row[x - 3] } else { 0 };
            let above = prev[x];
            let corner = if x >= 3 { prev[x - 3] } else { 0 };
            for (cost, prediction) in
                score
                    .iter_mut()
                    .zip([left, above, paeth(left, above, corner)])
            {
                let d = row[x].wrapping_sub(prediction) as i8;
                *cost += match layer {
                    Layer::Tone => u64::from(d.unsigned_abs()),
                    _ => 8 * u64::from(d != 0),
                };
            }
        }
    }
    let kind = if score[0] <= score[1].min(score[2]) {
        1
    } else if score[1] <= score[2] {
        2
    } else {
        4
    };
    out[0] = kind;
    for (x, &value) in row.iter().enumerate() {
        let left = if x >= 3 { row[x - 3] } else { 0 };
        let above = prev[x];
        let prediction = match kind {
            1 => left,
            2 => above,
            _ => paeth(left, above, if x >= 3 { prev[x - 3] } else { 0 }),
        };
        out[x + 1] = value.wrapping_sub(prediction);
    }
}

pub(super) fn encode(samples: &[u8], width: usize, limit: usize) -> Option<Vec<u8>> {
    if !(128..=16_384).contains(&width) || samples.len() < 300_000 * 3 {
        return None;
    }
    let stride = width * 3;
    let columns = stride.div_ceil(SPAN);
    let layers: Vec<_> = samples
        .chunks_exact(stride)
        .flat_map(|row| row.chunks(SPAN).map(classify))
        .collect();
    let tones = layers.iter().filter(|&&l| l == Layer::Tone).count();
    let ink = layers.iter().filter(|&&l| l == Layer::Ink).count();
    // Avoid another full compression for a rare mark or a photograph.
    if tones * 100 < layers.len() || tones * 10 > layers.len() * 9 || ink * 200 < layers.len() {
        return None;
    }
    let mut header = vec![0];
    header.extend_from_slice(&(tones as u32).to_le_bytes());
    header.extend_from_slice(&(ink as u32).to_le_bytes());
    let mut writer = ZlibEncoder::new(header, Compression::default());
    let zero = vec![0; stride];
    let mut previous = zero.as_slice();
    let mut output = vec![0; stride + 1];
    for (row, map) in samples
        .chunks_exact(stride)
        .zip(layers.chunks_exact(columns))
    {
        filter(row, previous, map, &mut output);
        writer.write_all(&output).ok()?;
        if writer.get_ref().len() >= limit {
            return None;
        }
        previous = row;
    }
    let bytes = writer.finish().ok()?;
    (bytes.len() + 128 < limit).then_some(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::read::ZlibDecoder;
    use std::io::Read;

    #[test]
    fn mixed_rows_restore_every_channel_and_reject_unprofitable_streams() {
        let width = 613;
        let mut pixels = vec![];
        for y in 0..521 {
            for x in 0..width {
                let rgb = if x < 320 && y > 100 {
                    [x as u8, y as u8, (x * y) as u8]
                } else if x % 15 == 1 {
                    [30, 1, 2]
                } else {
                    [255; 3]
                };
                pixels.extend_from_slice(&rgb);
            }
        }
        let packet = crate::encode_scan(&pixels, width, 521, false).unwrap();
        assert_eq!(packet[0], 0);
        assert!(encode(&pixels, width, 512).is_none());
        let mut stream = vec![];
        ZlibDecoder::new(&packet[9..])
            .read_to_end(&mut stream)
            .unwrap();
        let stride = width * 3;
        assert_eq!(stream.len(), (stride + 1) * 521);
        for (y, row) in stream.chunks_exact(stride + 1).enumerate() {
            for x in 0..stride {
                let i = y * stride + x;
                let left = if x >= 3 { pixels[i - 3] } else { 0 };
                let above = if y > 0 { pixels[i - stride] } else { 0 };
                let corner = if x >= 3 && y > 0 {
                    pixels[i - stride - 3]
                } else {
                    0
                };
                let predict = match row[0] {
                    0 => 0,
                    1 => left,
                    2 => above,
                    4 => paeth(left, above, corner),
                    _ => panic!("invalid predictor"),
                };
                assert_eq!(row[x + 1].wrapping_add(predict), pixels[i]);
            }
        }
    }
}
