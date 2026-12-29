#![deny(unsafe_code)]
//! U²-Net pixel processing. Inference belongs to the caller.
use filegpt_core::Error;
#[cfg(target_arch = "wasm32")]
#[allow(unsafe_code)] // The cdylib needs named, unmangled ABI exports.
mod wasm;

pub const PIXELS: usize = 320 * 320;

// Match the existing JS Number -> Float32Array rounding, including near zero.
pub fn normalize(rgba: &[u8], tensor: &mut [f32]) -> Result<(), Error> {
    if rgba.len() != 4 * PIXELS || tensor.len() != 3 * PIXELS {
        return Err(Error::Buffer);
    }
    for (channel, (mean, std)) in [(0.485, 0.229), (0.456, 0.224), (0.406, 0.225)]
        .into_iter()
        .enumerate()
    {
        let plane = &mut tensor[channel * PIXELS..(channel + 1) * PIXELS];
        for (pixel, value) in rgba.chunks_exact(4).zip(plane) {
            *value = ((f64::from(pixel[channel]) / 255.0 - mean) / std) as f32;
        }
    }
    Ok(())
}

pub fn alpha(scores: &[f32], edge: f64, output: &mut [u8]) -> Result<(), Error> {
    write_alpha::<1>(scores, edge, output)
}

/// Preserve the RGB samples used for inference. Canvas reads this plane
/// directly for destination-in compositing at the final image resolution.
pub fn apply_alpha(scores: &[f32], edge: f64, rgba: &mut [u8]) -> Result<(), Error> {
    write_alpha::<4>(scores, edge, rgba)
}

fn write_alpha<const STRIDE: usize>(
    scores: &[f32],
    edge: f64,
    output: &mut [u8],
) -> Result<(), Error> {
    if scores.len() != PIXELS || output.len() != PIXELS * STRIDE {
        return Err(Error::Buffer);
    }
    if ![1.0, 1.5, 2.0].contains(&edge) {
        return Err(Error::Plan);
    }
    let (mut low, mut high) = (1.0_f64, 0.0_f64);
    for &score in scores {
        if !score.is_finite() {
            return Err(Error::Processing);
        }
        low = low.min(f64::from(score));
        high = high.max(f64::from(score));
    }
    let range = high - low;
    if range <= 0.01 {
        return Err(Error::Processing);
    }
    for (&score, pixel) in scores.iter().zip(output.chunks_exact_mut(STRIDE)) {
        let v = ((f64::from(score) - low) / range - 0.5) * edge + 0.5;
        pixel[STRIDE - 1] = (255.0 * v.clamp(0.0, 1.0) + 0.5) as u8;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn in_place_mask_preserves_rgb_and_rejects_bad_scores_atomically() {
        let mut rgba = vec![23; 4 * PIXELS];
        let mut scores: Vec<_> = (0..PIXELS).map(|i| (i % 256) as f32 / 255.0).collect();
        apply_alpha(&scores, 1.0, &mut rgba).unwrap();
        for (i, pixel) in rgba.chunks_exact(4).enumerate() {
            assert_eq!(pixel, [23, 23, 23, i as u8]);
        }
        let before = rgba.clone();
        scores[PIXELS - 1] = f32::NAN;
        assert_eq!(apply_alpha(&scores, 1.5, &mut rgba), Err(Error::Processing));
        assert_eq!(rgba, before);
    }

    #[test]
    fn rejects_bad_shapes_and_edges_before_writing() {
        let mut output = vec![7; PIXELS];
        assert_eq!(normalize(&output, &mut []), Err(Error::Buffer));
        let mut scores = vec![0.25; PIXELS];
        assert_eq!(alpha(&scores, 1.0, &mut output), Err(Error::Processing));
        scores[0] = f32::NAN;
        assert_eq!(alpha(&scores, 1.0, &mut output), Err(Error::Processing));
        assert_eq!(alpha(&scores, 0.0, &mut output), Err(Error::Plan));
        assert!(output.iter().all(|&b| b == 7));
    }
}
