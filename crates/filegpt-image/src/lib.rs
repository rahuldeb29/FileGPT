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
    FilterType, MulDiv, PixelType, ResizeAlg, ResizeOptions, Resizer,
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

impl Crop {
    fn validate(self, frame: Size) -> Result<(), Error> {
        self.size.rgba_len()?;
        if self.size.width > frame.width
            || self.size.height > frame.height
            || self.x > frame.width - self.size.width
            || self.y > frame.height - self.size.height
        {
            return Err(Error::Plan);
        }
        Ok(())
    }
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
        self.crop.validate(self.source)?;
        if self.turns > 3 {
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
        self.run(input, p, progress, None, None)
    }

    /// Consume a disposable RGBA workspace. Its pixels may stay premultiplied
    /// on success, cancellation or failure. Never pass an undo/history frame.
    pub fn process_owned(
        &mut self,
        input: &mut [u8],
        p: Plan,
        progress: Checkpoint<'_>,
    ) -> Result<&[u8], Error> {
        self.process_owned_region(input, p, None, progress)
    }

    /// Select pixels *after* filtering and before mirror/turn/matte. Cropping
    /// the source instead would change the contributions at the crop edges.
    pub fn process_owned_region(
        &mut self,
        input: &mut [u8],
        p: Plan,
        region: Option<Crop>,
        progress: Checkpoint<'_>,
    ) -> Result<&[u8], Error> {
        p.validate()?;
        if let Some(rect) = region {
            rect.validate(p.target)?;
        }
        if input.len() != p.source.rgba_len()? {
            return Err(Error::Buffer);
        }
        let premultiply = p.target != p.crop.size
            && !matches!(p.filter, Filter::Nearest)
            && input.chunks_exact(4).any(|pixel| pixel[3] != 255);
        if premultiply {
            progress(0)?;
            let mut src =
                Image::from_slice_u8(p.source.width, p.source.height, input, PixelType::U8x4)
                    .map_err(|_| Error::Buffer)?;
            MulDiv::default()
                .multiply_alpha_inplace(&mut src)
                .map_err(|_| Error::Processing)?;
        }
        self.run(input, p, progress, Some(premultiply), region)
    }

    fn run(
        &mut self,
        input: &[u8],
        p: Plan,
        progress: Checkpoint<'_>,
        owned_alpha: Option<bool>,
        region: Option<Crop>,
    ) -> Result<&[u8], Error> {
        p.validate()?;
        if input.len() != p.source.rgba_len()? {
            return Err(Error::Buffer);
        }
        let premultiplied = owned_alpha == Some(true);
        progress(if premultiplied { 5 } else { 0 })?;
        let crop = p.crop;
        let (w, h) = (p.target.width, p.target.height);
        let n = p.target.rgba_len()?;
        let exact = p.target == crop.size;
        if !exact {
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
            let alpha = owned_alpha.is_none() && input.chunks_exact(4).any(|pixel| pixel[3] != 255);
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
            if premultiplied {
                MulDiv::default()
                    .divide_alpha_inplace(&mut dst)
                    .map_err(|_| Error::Processing)?;
            }
        }
        progress(if exact { 5 } else { 75 })?;
        let rect = region.unwrap_or(Crop {
            x: 0,
            y: 0,
            size: p.target,
        });
        let (w, h) = (rect.size.width, rect.size.height);
        let pixels = if !exact && p.turns % 2 == 0 {
            // The scaled frame is disposable. Compact a subrectangle toward
            // its front and handle both non-transposed reflections in place.
            if rect.size != p.target {
                let row = w as usize * 4;
                for y in 0..h {
                    let from = (4 * ((rect.y + y) * p.target.width + rect.x)) as usize;
                    self.scaled.copy_within(from..from + row, row * y as usize);
                }
                self.scaled.truncate(rect.size.rgba_len()?);
            }
            if p.turns == 2 || p.mirror {
                let (rgba, _) = self.scaled.as_chunks_mut::<4>();
                if p.turns == 2 {
                    rgba.reverse();
                }
                if p.mirror {
                    for row in rgba.chunks_exact_mut(w as usize) {
                        row.reverse();
                    }
                }
            }
            &mut self.scaled
        } else {
            // At 1:1 read directly from the source rectangle, avoiding an
            // entire extra RGBA buffer and preserving transparent RGB.
            let (source, stride, offset) = if exact {
                (input, p.source.width, crop.y * p.source.width + crop.x)
            } else {
                (self.scaled.as_slice(), p.target.width, 0)
            };
            let offset = offset + rect.y * stride + rect.x;
            reserve(&mut self.turned, rect.size.rgba_len()?)?;
            for y in 0..h {
                if y > 0 && y % 128 == 0 {
                    let base = if exact { 5 } else { 75 };
                    progress((base + y * (99 - base) / h) as u8)?;
                }
                let row = offset + y * stride;
                if !p.mirror && p.turns == 0 {
                    let from = (4 * row) as usize;
                    let to = (4 * y * w) as usize;
                    let bytes = (4 * w) as usize;
                    self.turned[to..to + bytes].copy_from_slice(&source[from..from + bytes]);
                    continue;
                }
                for x in 0..w {
                    let a = if p.mirror { w - 1 - x } else { x };
                    let index = match p.turns {
                        0 => y * w + a,
                        1 => a * h + h - 1 - y,
                        2 => (h - 1 - y) * w + w - 1 - a,
                        _ => (w - 1 - a) * h + y,
                    };
                    let from = ((row + x) * 4) as usize;
                    let to = (index * 4) as usize;
                    self.turned[to..to + 4].copy_from_slice(&source[from..from + 4]);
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
