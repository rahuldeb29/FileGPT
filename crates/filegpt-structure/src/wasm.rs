use super::*;
use std::cell::RefCell;

#[derive(Default)]
struct State {
    width: usize,
    height: usize,
    input: Vec<u8>,
    output: Vec<u8>,
    tiles: Vec<u16>,
}

thread_local! {static STATE:RefCell<State>=RefCell::new(State::default());}
#[no_mangle]
pub extern "C" fn abi_version() -> u32 {
    1
}

#[no_mangle]
pub extern "C" fn prepare(width: usize, height: usize) -> usize {
    STATE.with_borrow_mut(|s| {
        *s = State::default();
        let Some(n) = pixel_count(width, height) else {
            return 1;
        };
        s.width = width;
        s.height = height;
        s.input.resize(4 * n, 0);
        0
    })
}

#[no_mangle]
pub extern "C" fn input_ptr() -> usize {
    STATE.with_borrow(|s| {
        if s.input.is_empty() {
            0
        } else {
            s.input.as_ptr() as usize
        }
    })
}

#[no_mangle]
pub extern "C" fn output_ptr() -> usize {
    STATE.with_borrow(|s| {
        if s.output.is_empty() {
            0
        } else {
            s.output.as_ptr() as usize
        }
    })
}
#[no_mangle]
pub extern "C" fn output_len() -> usize {
    STATE.with_borrow(|s| s.output.len())
}

#[no_mangle]
pub extern "C" fn tiles_ptr() -> usize {
    STATE.with_borrow(|s| {
        if s.tiles.is_empty() {
            0
        } else {
            s.tiles.as_ptr() as usize
        }
    })
}

/// 0 = analysis only, 1 = indexed PNG, 2 = SVG. Operations 3 and 4
/// are local benchmark entry points and never selected by the worker.
#[no_mangle]
pub extern "C" fn execute(op: u32, limit: usize, error: u32) -> i32 {
    STATE.with_borrow_mut(|s| {
        let Some(f) = Frame::new(s.width, s.height, &s.input) else {
            return -1;
        };
        let decoded = if op == 4 {
            if error > 4 {
                None
            } else {
                residual::decode(&s.output, error as u8)
            }
        } else {
            None
        };
        s.output = Vec::new();
        if matches!(op, 0 | 2) && s.tiles.is_empty() {
            s.tiles = analyze(f);
        }
        let result = match op {
            0 => return suitable(&s.tiles) as i32,
            // Palette discovery stops at the 257th colour. A full image
            // classification would make rejected photographs cost O(pixels).
            1 => indexed_png(f, limit),
            2 if suitable(&s.tiles) => graphics::draw(f, limit).map(String::into_bytes),
            2 => None,
            3 if error <= 4 => residual::encode(
                f,
                if error == 0 {
                    residual::Mode::Exact
                } else {
                    residual::Mode::Experimental {
                        max_error: error as u8,
                    }
                },
            ),
            4 => decoded,
            _ => return -1,
        };
        if let Some(bytes) = result {
            s.output = bytes;
            1
        } else {
            0
        }
    })
}
