//! Lossless scan coding for indexed ink and mixed continuous-tone content.
use flate2::{write::ZlibEncoder, Compression, Decompress, FlushDecompress, Status};
use std::{collections::BTreeMap, io::Write};

mod mixed;
#[cfg(target_arch = "wasm32")]
mod wasm;

const MAX_PIXELS: usize = 10_000_000;
const MAX_BYTES: usize = MAX_PIXELS * 3;

/// Output is a worker message, never a file. A non-zero depth byte means
/// high index, RGB triples, then zlib-compressed MSB-first selectors.
/// Zero means a PNG predictor stream with the original RGB samples.
/// Unsupported, malformed or unprofitable inputs leave the original alone.
pub fn encode_scan(encoded: &[u8], width: usize, height: usize, flate: bool) -> Option<Vec<u8>> {
    let pixels = width.checked_mul(height)?;
    if !(1..=MAX_PIXELS).contains(&pixels) || encoded.len() > MAX_BYTES {
        return None;
    }
    let mut decoded;
    let samples = if flate {
        // One excess byte distinguishes exact output from truncated output.
        decoded = vec![0; pixels * 3 + 1];
        let mut reader = Decompress::new(true);
        if reader
            .decompress(encoded, &mut decoded, FlushDecompress::Finish)
            .ok()?
            != Status::StreamEnd
            || reader.total_in() != encoded.len() as u64
            || reader.total_out() != (pixels * 3) as u64
        {
            return None;
        }
        &decoded[..pixels * 3]
    } else if encoded.len() == pixels * 3 {
        encoded
    } else {
        return None;
    };
    let mut palette = BTreeMap::<[u8; 3], u8>::new();
    let mut message = vec![0, 0];
    for colour in samples.chunks_exact(3) {
        let index = palette.len();
        if let std::collections::btree_map::Entry::Vacant(entry) =
            palette.entry(colour.try_into().ok()?)
        {
            // Never quantize a photograph or replace a rare stamp colour.
            if index == 256 {
                return mixed::encode(samples, width, encoded.len());
            }
            entry.insert(index as u8);
            message.extend_from_slice(colour);
        }
    }
    let bits = match palette.len() {
        1..=2 => 1,
        3..=4 => 2,
        5..=16 => 4,
        _ => 8,
    };
    message[0] = bits as u8;
    message[1] = (palette.len() - 1) as u8;
    let mut row = vec![0; (width * bits).div_ceil(8)];
    let mut writer = ZlibEncoder::new(message, Compression::default());
    for samples in samples.chunks_exact(width * 3) {
        row.fill(0);
        for (x, colour) in samples.chunks_exact(3).enumerate() {
            let code = palette.get(colour)?;
            row[x * bits / 8] |= code << (8 - bits - (x * bits % 8));
        }
        writer.write_all(&row).ok()?;
    }
    let output = writer.finish().ok()?;
    // The lookup is written as hex, plus PDF colour space and filter names.
    // The caller also compares the complete serialized document.
    (output.len() + palette.len() * 3 + 96 < encoded.len()).then_some(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::read::ZlibDecoder;
    use std::io::Read;

    #[test]
    fn reassembles_all_colours_even_at_odd_row_widths() {
        for (colours, bits) in [(2, 1), (3, 2), (16, 4), (256, 8)] {
            let width = 257;
            let data: Vec<_> = (0..width * 32)
                .flat_map(|x| [(x % colours) as u8, 42, 19])
                .collect();
            let packed = encode_scan(&data, width, 32, false).unwrap();
            assert_eq!(packed[0], bits as u8);
            assert_eq!(packed[1] as usize + 1, colours);
            let mut mask = vec![];
            ZlibDecoder::new(&packed[2 + 3 * colours..])
                .read_to_end(&mut mask)
                .unwrap();
            let stride = (width * bits).div_ceil(8);
            assert_eq!(mask.len(), stride * 32);
            for (i, pixel) in data.chunks_exact(3).enumerate() {
                let x = i % width * bits;
                let byte = mask[i / width * stride + x / 8];
                let code = byte >> (8 - bits - x % 8) & (255 >> (8 - bits));
                let start = 2 + code as usize * 3;
                assert_eq!(pixel, &packed[start..start + 3]);
            }
        }
    }

    #[test]
    fn rejects_overflow_excess_colours_and_bad_flate_boundaries() {
        let data: Vec<_> = (0..100_000)
            .flat_map(|i| [i as u8, (i >> 8) as u8, 123])
            .collect();
        assert!(encode_scan(&data, 500, 200, false).is_none());
        assert!(encode_scan(&data, usize::MAX, 2, true).is_none());
        let mut encoder = ZlibEncoder::new(vec![], Compression::none());
        encoder.write_all(&vec![13; 300_000]).unwrap();
        let mut stream = encoder.finish().unwrap();
        assert!(encode_scan(&stream, 500, 200, true).is_some());
        assert!(encode_scan(&stream, 499, 200, true).is_none());
        assert!(encode_scan(&stream, 501, 200, true).is_none());
        assert!(encode_scan(&stream[..stream.len() - 1], 500, 200, true).is_none());
        stream.push(5);
        assert!(encode_scan(&stream, 500, 200, true).is_none());
    }
}
