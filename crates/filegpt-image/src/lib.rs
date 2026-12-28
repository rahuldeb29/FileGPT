#![forbid(unsafe_code)]
use filegpt_core::{Error, Size};

/// Bound both possible separable filter intermediates, including thin, transposed inputs.
pub fn check(source: Size, target: Size) -> Result<(), Error> {
    source.rgba_len()?;
    target.rgba_len()?;
    if (source.width * target.height).max(source.height * target.width) > 8_000_000 {
        return Err(Error::Budget);
    }
    Ok(())
}

#[test]
fn pathological_aspect_ratio() {
    assert_eq!(
        check(
            Size {
                width: 16000,
                height: 1
            },
            Size {
                width: 1,
                height: 16000
            }
        ),
        Err(Error::Budget)
    );
}

use fast_image_resize::{
    images::{Image, ImageRef},
    FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer,
};
use filegpt_core::Checkpoint;

#[derive(Clone, Copy, Debug)]
pub enum Filter {
    Nearest,
    Bilinear,
    Bicubic,
    Lanczos,
}

#[derive(Clone, Copy, Debug)]
pub struct Crop {
    pub x: u32,
    pub y: u32,
    pub size: Size,
}

/// Crop in source coordinates, resample, flip horizontally and then turn clockwise.
/// Apply the optional RGB matte last, so filtering respects transparent edges.
#[derive(Clone, Copy, Debug)]
pub struct Plan {
    pub source: Size,
    pub crop: Crop,
    pub target: Size,
    pub filter: Filter,
    pub mirror: bool,
    pub turns: u8,
    pub matte: Option<[u8; 3]>,
}

impl Plan {
    pub fn validate(self) -> Result<Size, Error> {
        check(self.source, self.target)?;
        let c = self.crop;
        c.size.rgba_len()?;
        if self.turns > 3
            || c.x > self.source.width.saturating_sub(c.size.width)
            || c.y > self.source.height.saturating_sub(c.size.height)
            || c.size.width > self.source.width
            || c.size.height > self.source.height
        {
            return Err(Error::Plan);
        }
        Ok(if self.turns % 2 == 0 {
            self.target
        } else {
            Size {
                width: self.target.height,
                height: self.target.width,
            }
        })
    }
}

#[derive(Default)]
pub struct Pipeline {
    resizer: Resizer,
    scaled: Vec<u8>,
    turned: Vec<u8>,
}

pub fn reserve(buffer: &mut Vec<u8>, len: usize) -> Result<(), Error> {
    buffer
        .try_reserve_exact(len.saturating_sub(buffer.len()))
        .map_err(|_| Error::Budget)?;
    buffer.resize(len, 0);
    Ok(())
}

impl Pipeline {
    pub fn retained(&self) -> usize {
        self.scaled.capacity() + self.turned.capacity() + self.resizer.size_of_internal_buffers()
    }

    pub fn process(
        &mut self,
        input: &[u8],
        p: Plan,
        progress: Checkpoint<'_>,
    ) -> Result<&[u8], Error> {
        p.validate()?;
        if input.len() != p.source.rgba_len()? {
            return Err(Error::Buffer);
        }
        progress(0)?;
        let crop = p.crop;
        let (w, h) = (p.target.width, p.target.height);
        let n = p.target.rgba_len()?;
        reserve(&mut self.scaled, n)?;
        let src = ImageRef::new(p.source.width, p.source.height, input, PixelType::U8x4)
            .map_err(|_| Error::Buffer)?;
        let mut dst = Image::from_slice_u8(w, h, &mut self.scaled, PixelType::U8x4)
            .map_err(|_| Error::Buffer)?;
        let algorithm = match p.filter {
            Filter::Nearest => ResizeAlg::Nearest,
            Filter::Bilinear => ResizeAlg::Convolution(FilterType::Bilinear),
            Filter::Bicubic => ResizeAlg::Convolution(FilterType::CatmullRom),
            Filter::Lanczos => ResizeAlg::Convolution(FilterType::Lanczos3),
        };
        // Skip the full premultiplication scratch image only after proving
        // every pixel is opaque. Never rely on a filename or declared MIME.
        let alpha = input.chunks_exact(4).any(|pixel| pixel[3] != 255);
        let options = ResizeOptions::new()
            .use_alpha(alpha)
            .resize_alg(algorithm)
            .crop(
                crop.x.into(),
                crop.y.into(),
                crop.size.width.into(),
                crop.size.height.into(),
            );
        self.resizer
            .resize(&src, &mut dst, &options)
            .map_err(|_| Error::Processing)?;
        progress(75)?;
        let pixels = if p.turns == 0 && !p.mirror {
            &mut self.scaled
        } else {
            reserve(&mut self.turned, n)?;
            for y in 0..h {
                for x in 0..w {
                    let a = if p.mirror { w - 1 - x } else { x };
                    let index = match p.turns {
                        0 => y * w + a,
                        1 => a * h + h - 1 - y,
                        2 => (h - 1 - y) * w + w - 1 - a,
                        _ => (w - 1 - a) * h + y,
                    };
                    let from = ((y * w + x) * 4) as usize;
                    let to = (index * 4) as usize;
                    self.turned[to..to + 4].copy_from_slice(&self.scaled[from..from + 4]);
                }
            }
            &mut self.turned
        };
        if let Some(rgb) = p.matte {
            for pixel in pixels.chunks_exact_mut(4) {
                let a = u32::from(pixel[3]);
                if a == 255 {
                    continue;
                }
                for k in 0..3 {
                    pixel[k] = ((u32::from(pixel[k]) * a + u32::from(rgb[k]) * (255 - a) + 127)
                        / 255) as u8;
                }
                pixel[3] = 255;
            }
        }
        progress(100)?;
        Ok(pixels)
    }
}
