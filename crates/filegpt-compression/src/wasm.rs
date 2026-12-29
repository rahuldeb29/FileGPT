use super::*;
use std::cell::RefCell;

#[derive(Default)]
struct Session {
    input: Vec<u8>,
    output: Vec<u8>,
    entries: Vec<zip::Entry>,
    office: Option<zip::office::Package>,
    editing: bool,
    pending: bool,
    // Published only after validation. No new allocation until invalidated.
    result: (usize, usize),
}
impl Session {
    fn entry(&self, index: usize) -> Option<&zip::Entry> {
        if let Some(package) = &self.office {
            package.entry(index)
        } else {
            self.entries.get(index)
        }
    }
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
        s.result = (0, 0);
        s.entries.clear();
        s.office = None;
        s.editing = false;
        s.input.clear();
        if len > MAX_INPUT || s.input.try_reserve_exact(len).is_err() {
            return Error::Budget as u32;
        }
        s.input.resize(len, 0);
        s.pending = true;
        0
    })
}

// A successful open consumes the prepare lease and returns the entry count.
// Negative values are preflight errors. prepare invalidates the directory.
#[no_mangle]
pub extern "C" fn zip_open() -> i32 {
    SESSION.with_borrow_mut(|s| {
        s.result = (0, 0);
        s.entries.clear();
        if !std::mem::take(&mut s.pending) {
            return -(Error::Plan as i32);
        }
        match zip::directory(&s.input) {
            Ok(entries) => {
                // Avoid reallocation and linear-memory growth for archives
                // whose entries get progressively larger.
                let size = entries
                    .iter()
                    .map(zip::Entry::scratch_size)
                    .max()
                    .unwrap_or(0);
                s.output.clear();
                if s.output.try_reserve_exact(size).is_err() {
                    return -(Error::Budget as i32);
                }
                s.entries = entries;
                s.entries.len() as i32
            }
            Err(err) => -(err as i32),
        }
    })
}

#[no_mangle]
pub extern "C" fn zip_name_ptr(index: usize) -> usize {
    SESSION.with_borrow(|s| {
        s.entry(index)
            .and_then(|entry| entry.name(&s.input))
            .map_or(0, |name| name.as_ptr() as usize)
    })
}

#[no_mangle]
pub extern "C" fn zip_name_len(index: usize) -> usize {
    SESSION.with_borrow(|s| {
        s.entry(index)
            .and_then(|entry| entry.name(&s.input))
            .map_or(0, <[u8]>::len)
    })
}

#[no_mangle]
pub extern "C" fn zip_utf8(index: usize) -> bool {
    SESSION.with_borrow(|s| s.entry(index).is_some_and(|entry| entry.utf8))
}

#[no_mangle]
pub extern "C" fn zip_extract(index: usize) -> u32 {
    SESSION.with_borrow_mut(|s| {
        s.result = (0, 0);
        s.editing = false;
        let result = if let Some(package) = &mut s.office {
            package.read(index, &s.input, &mut s.output)
        } else {
            s.entries
                .get(index)
                .ok_or(Error::Plan)
                .and_then(|entry| entry.decode(&s.input, &mut s.output))
        };
        match result {
            Ok(bytes) => {
                s.result = (bytes.as_ptr() as usize, bytes.len());
                0
            }
            Err(e) => e as u32,
        }
    })
}

#[no_mangle]
pub extern "C" fn office_start() -> u32 {
    SESSION.with_borrow_mut(|s| {
        s.result = (0, 0);
        if s.entries.is_empty() {
            return Error::Plan as u32;
        }
        s.office = Some(zip::office::Package::new(std::mem::take(&mut s.entries)));
        0
    })
}

#[no_mangle]
pub extern "C" fn office_reset() {
    SESSION.with_borrow_mut(|s| {
        s.result = (0, 0);
        s.editing = false;
        if let Some(package) = &mut s.office {
            package.reset();
        }
    });
}

// Reuse the decode workspace for a single edit. No pointer crosses calls
// other than the synchronous write immediately preceding office_apply.
#[no_mangle]
pub extern "C" fn office_prepare(len: usize) -> usize {
    SESSION.with_borrow_mut(|s| {
        s.result = (0, 0);
        s.editing = false;
        s.output.clear();
        if s.office.is_none() || len > MAX_OUTPUT || s.output.try_reserve_exact(len).is_err() {
            return 0;
        }
        s.output.resize(len, 0);
        s.editing = true;
        s.output.as_mut_ptr() as usize
    })
}

#[no_mangle]
pub extern "C" fn office_apply(index: usize, remove: bool) -> u32 {
    SESSION.with_borrow_mut(|s| {
        s.result = (0, 0);
        let Some(package) = &mut s.office else {
            return Error::Plan as u32;
        };
        if !std::mem::take(&mut s.editing) && !remove {
            return Error::Plan as u32;
        }
        package
            .edit(index, &s.input, (!remove).then_some(&s.output))
            .map_or_else(|e| e as u32, |_| 0)
    })
}

#[no_mangle]
pub extern "C" fn office_write() -> u32 {
    SESSION.with_borrow_mut(|s| {
        s.result = (0, 0);
        let Some(package) = &s.office else {
            return Error::Plan as u32;
        };
        if std::mem::take(&mut s.editing) {
            return Error::Plan as u32;
        }
        match package.write(&s.input, &mut s.output) {
            Ok(()) => {
                s.result = (s.output.as_ptr() as usize, s.output.len());
                0
            }
            Err(e) => e as u32,
        }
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
        s.result = (0, 0);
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
                s.result = (s.output.as_ptr() as usize, s.output.len());
                0
            }
            Err(e) => e as u32,
        }
    })
}
#[no_mangle]
pub extern "C" fn output_ptr() -> usize {
    SESSION.with_borrow(|s| s.result.0)
}
#[no_mangle]
pub extern "C" fn output_len() -> usize {
    SESSION.with_borrow(|s| s.result.1)
}
