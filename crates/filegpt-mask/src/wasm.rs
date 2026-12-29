use super::{alpha, apply_alpha, normalize, PIXELS};
use std::cell::RefCell;

// One instance per serial inference worker. Inference reads the RGB planes
// before we reuse the first plane for its scores and RGBA for the matte.
struct Buffers {
    bytes: Vec<u8>,
    planes: Vec<f32>,
}

thread_local! {
    static BUFFERS: RefCell<Buffers> = RefCell::new(Buffers {
        bytes: vec![0; 4 * PIXELS],
        planes: vec![0.0; 3 * PIXELS],
    });
}

#[no_mangle]
pub extern "C" fn abi_version() -> u32 {
    1
}

#[no_mangle]
pub extern "C" fn rgba_ptr() -> usize {
    BUFFERS.with_borrow_mut(|b| b.bytes.as_mut_ptr() as usize)
}

#[no_mangle]
pub extern "C" fn tensor_ptr() -> usize {
    BUFFERS.with_borrow_mut(|b| b.planes.as_mut_ptr() as usize)
}

#[no_mangle]
pub extern "C" fn prepare_rgb() -> u32 {
    BUFFERS.with_borrow_mut(|b| normalize(&b.bytes, &mut b.planes).map_or_else(|e| e as u32, |_| 0))
}

#[no_mangle]
pub extern "C" fn matte(edge: f64) -> u32 {
    BUFFERS.with_borrow_mut(|b| {
        alpha(&b.planes[..PIXELS], edge, &mut b.bytes[..PIXELS]).map_or_else(|e| e as u32, |_| 0)
    })
}

#[no_mangle]
pub extern "C" fn matte_rgba(edge: f64) -> u32 {
    BUFFERS.with_borrow_mut(|b| {
        apply_alpha(&b.planes[..PIXELS], edge, &mut b.bytes).map_or_else(|e| e as u32, |_| 0)
    })
}
