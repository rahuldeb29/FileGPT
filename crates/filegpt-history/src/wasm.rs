use super::{replay_words, MAX_WORDS};
use std::cell::RefCell;

#[derive(Default)]
struct Replay {
    input: Vec<u32>,
    output: Vec<u32>,
}
thread_local! { static JOB: RefCell<Replay> = RefCell::default(); }
#[no_mangle]
pub extern "C" fn abi_version() -> u32 {
    1
}
#[no_mangle]
pub extern "C" fn prepare(words: usize) -> u32 {
    JOB.with_borrow_mut(|job| {
        job.output.clear();
        job.input.clear();
        if !(1..=MAX_WORDS).contains(&words) {
            return 1;
        }
        job.input.resize(words, 0);
        0
    })
}
#[no_mangle]
pub extern "C" fn input_ptr() -> usize {
    JOB.with_borrow(|job| job.input.as_ptr() as usize)
}
#[no_mangle]
pub extern "C" fn replay() -> u32 {
    JOB.with_borrow_mut(|job| {
        job.output.clear();
        let input = std::mem::take(&mut job.input);
        let Some(result) = replay_words(&input) else {
            return 1;
        };
        job.output = result;
        0
    })
}
#[no_mangle]
pub extern "C" fn output_ptr() -> usize {
    JOB.with_borrow(|job| job.output.as_ptr() as usize)
}
#[no_mangle]
pub extern "C" fn output_len() -> usize {
    JOB.with_borrow(|job| job.output.len())
}
