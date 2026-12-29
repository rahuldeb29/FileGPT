use filegpt_core::Size;
#[no_mangle]
pub extern "C" fn abi_version() -> u32 {
    1
}

#[no_mangle]
pub extern "C" fn preflight(w: u32, h: u32, dw: u32, dh: u32) -> u32 {
    filegpt_image::check(
        Size {
            width: w,
            height: h,
        },
        Size {
            width: dw,
            height: dh,
        },
    )
    .map_or_else(|e| e as u32, |_| 0)
}

use filegpt_core::Error;
use filegpt_image::{reserve, Crop, Filter, Pipeline, Plan};
use std::cell::RefCell;

#[derive(Default)]
struct Session {
    input: Vec<u8>,
    pipeline: Pipeline,
    pending: Option<Plan>,
    output: usize,
}
thread_local! { static SESSION:RefCell<Session>=RefCell::new(Session::default()); }

// One synchronous lease per worker. Never accept a pointer from the caller.
// JS writes the exact RGBA length after prepare and borrows the result until
// the encoder releases it. Memory growth invalidates all previous JS views.
#[no_mangle]
pub extern "C" fn prepare(
    w: u32,
    h: u32,
    x: u32,
    y: u32,
    cw: u32,
    ch: u32,
    dw: u32,
    dh: u32,
    filter: u32,
    flags: u32,
    matte: u32,
) -> u32 {
    SESSION.with_borrow_mut(|s| {
        s.pending = None;
        s.output = 0;
        let filter = match filter {
            0 => Filter::Nearest,
            1 => Filter::Bilinear,
            2 => Filter::Bicubic,
            3 => Filter::Lanczos,
            _ => return Error::Plan as u32,
        };
        if flags > 7 || matte > 0x1000000 {
            return Error::Plan as u32;
        }
        let p = Plan {
            source: Size {
                width: w,
                height: h,
            },
            crop: Crop {
                x,
                y,
                size: Size {
                    width: cw,
                    height: ch,
                },
            },
            target: Size {
                width: dw,
                height: dh,
            },
            filter,
            mirror: flags & 4 != 0,
            turns: (flags & 3) as u8,
            matte: (matte != 0x1000000).then_some([
                (matte >> 16) as u8,
                (matte >> 8) as u8,
                matte as u8,
            ]),
        };
        if let Err(e) = p
            .validate()
            .and_then(|_| reserve(&mut s.input, p.source.rgba_len()?))
        {
            return e as u32;
        }
        s.pending = Some(p);
        0
    })
}

#[no_mangle]
pub extern "C" fn input_ptr() -> usize {
    SESSION.with_borrow_mut(|s| {
        if s.pending.is_some() {
            s.input.as_mut_ptr() as usize
        } else {
            0
        }
    })
}
#[no_mangle]
pub extern "C" fn execute() -> u32 {
    execute_region(None)
}

#[no_mangle]
pub extern "C" fn execute_cropped(x: u32, y: u32, width: u32, height: u32) -> u32 {
    execute_region(Some(Crop {
        x,
        y,
        size: Size { width, height },
    }))
}

fn execute_region(region: Option<Crop>) -> u32 {
    SESSION.with_borrow_mut(|s| {
        s.output = 0;
        let Some(plan) = s.pending.take() else {
            return Error::Plan as u32;
        };
        match s
            .pipeline
            .process_owned_region(&mut s.input, plan, region, &mut |_| Ok(()))
        {
            Ok(data) => {
                s.output = data.as_ptr() as usize;
                0
            }
            Err(e) => e as u32,
        }
    })
}
#[no_mangle]
pub extern "C" fn output_ptr() -> usize {
    SESSION.with_borrow(|s| s.output)
}
#[no_mangle]
pub extern "C" fn retained_bytes() -> usize {
    SESSION.with_borrow(|s| s.input.capacity() + s.pipeline.retained())
}
