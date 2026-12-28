use super::*;
use std::cell::RefCell;

#[derive(Default)]
struct Session {
    input: Vec<u8>,
    output: Vec<u8>,
    pending: bool,
    success: bool,
}
thread_local! {static SESSION:RefCell<Session>=RefCell::new(Session::default());}

#[no_mangle]
pub extern "C" fn abi_version() -> u32 {
    1
}

// Like the image ABI, pointers belong to one synchronous lease. No exported
// function accepts an address. prepare invalidates both previous views.
#[no_mangle]
pub extern "C" fn prepare(len: usize) -> u32 {
    SESSION.with_borrow_mut(|s| {
        s.pending = false;
        s.success = false;
        s.input.clear();
        if len > MAX_INPUT || s.input.try_reserve_exact(len).is_err() {
            return Error::Budget as u32;
        }
        s.input.resize(len, 0);
        s.pending = true;
        0
    })
}
#[no_mangle]
pub extern "C" fn input_ptr() -> usize {
    SESSION.with_borrow_mut(|s| {
        if s.pending {
            s.input.as_mut_ptr() as usize
        } else {
            0
        }
    })
}
#[no_mangle]
pub extern "C" fn execute(format: u32, encode: u32, level: u32) -> u32 {
    SESSION.with_borrow_mut(|s| {
        s.success = false;
        if !std::mem::take(&mut s.pending) {
            return Error::Plan as u32;
        }
        let format = match format {
            0 => Format::Deflate,
            1 => Format::Zlib,
            2 => Format::Gzip,
            _ => return Error::Plan as u32,
        };
        let action = match encode {
            0 => Action::Decode,
            1 => Action::Encode(level),
            _ => return Error::Plan as u32,
        };
        match process(&s.input, format, action, &mut s.output, &mut |_| Ok(())) {
            Ok(()) => {
                s.success = true;
                0
            }
            Err(e) => e as u32,
        }
    })
}
#[no_mangle]
pub extern "C" fn output_ptr() -> usize {
    SESSION.with_borrow(|s| {
        if s.success {
            s.output.as_ptr() as usize
        } else {
            0
        }
    })
}
#[no_mangle]
pub extern "C" fn output_len() -> usize {
    SESSION.with_borrow(|s| if s.success { s.output.len() } else { 0 })
}
