//! Exact standard encodings for low complexity graphics. Analysis is advisory.
//! All pixel data and result views belong to one invocation of the worker.
mod analysis;
mod graphics;
pub mod residual;
#[cfg(target_arch = "wasm32")]
mod wasm;

pub use analysis::*;
pub use graphics::{indexed_png, svg};

pub const MAX_PIXELS: usize = 4_194_304;
pub fn pixel_count(w: usize, h: usize) -> Option<usize> {
    if w == 0 || h == 0 || w > 16384 || h > 16384 {
        return None;
    }
    w.checked_mul(h).filter(|&n| n <= MAX_PIXELS)
}

#[derive(Clone, Copy)]
pub struct Frame<'a> {
    pub(crate) w: usize,
    pub(crate) h: usize,
    pub(crate) bytes: &'a [u8],
}
impl<'a> Frame<'a> {
    pub fn new(w: usize, h: usize, bytes: &'a [u8]) -> Option<Self> {
        (pixel_count(w, h)? * 4 == bytes.len()).then_some(Self { w, h, bytes })
    }
    fn pixel(self, x: usize, y: usize) -> [u8; 4] {
        let p = 4 * (self.w * y + x);
        self.bytes[p..p + 4].try_into().unwrap()
    }
}
