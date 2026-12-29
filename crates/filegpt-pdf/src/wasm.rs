use super::{indexed_scan, MAX_BYTES};
use std::cell::RefCell;

#[derive(Default)]
struct Scan {
    input: Vec<u8>,
    output: Vec<u8>,
    ready: bool,
}

thread_local! { static SCAN: RefCell<Scan> = RefCell::default(); }

#[no_mangle]
pub extern "C" fn abi_version() -> u32 {
    1
}

#[no_mangle]
pub extern "C" fn prepare(len: usize) -> u32 {
    SCAN.with_borrow_mut(|s| {
        s.ready = false;
        s.output.clear();
        s.input.clear();
        if !(1..=MAX_BYTES).contains(&len) || s.input.try_reserve_exact(len).is_err() {
            return 1;
        }
        s.input.resize(len, 0);
        s.ready = true;
        0
    })
}

#[no_mangle]
pub extern "C" fn input_ptr() -> usize {
    SCAN.with_borrow(|s| {
        if s.ready {
            s.input.as_ptr() as usize
        } else {
            0
        }
    })
}

#[no_mangle]
pub extern "C" fn encode(width: usize, height: usize, flate: u32) -> u32 {
    SCAN.with_borrow_mut(|s| {
        s.output.clear();
        if !std::mem::take(&mut s.ready) || flate > 1 {
            return 1;
        }
        let Some(result) = indexed_scan(&s.input, width, height, flate == 1) else {
            return 1;
        };
        s.output = result;
        0
    })
}

#[no_mangle]
pub extern "C" fn output_ptr() -> usize {
    SCAN.with_borrow(|s| s.output.as_ptr() as usize)
}

#[no_mangle]
pub extern "C" fn output_len() -> usize {
    SCAN.with_borrow(|s| s.output.len())
}
