#![deny(unsafe_code)]
use filegpt_core::{Checkpoint, Error};
use flate2::{read::*, Compression};
use std::io::Read;

pub const MAX_INPUT: usize = 16 * 1024 * 1024;
pub const MAX_OUTPUT: usize = 32 * 1024 * 1024;

#[derive(Clone, Copy, Debug)]
pub enum Format {
    Deflate,
    Zlib,
    Gzip,
}
#[derive(Clone, Copy, Debug)]
pub enum Action {
    Decode,
    Encode(u32),
}

/// The limit applies to actual bytes across all members regardless of ISIZE.
/// The caller owns the output only on success. Errors discard partial results.
pub fn process(
    input: &[u8],
    format: Format,
    action: Action,
    output: &mut Vec<u8>,
    progress: Checkpoint<'_>,
) -> Result<(), Error> {
    output.clear();
    if input.len() > MAX_INPUT {
        return Err(Error::Budget);
    }
    let (mut reader, limit): (Box<dyn Read + '_>, usize) = match action {
        Action::Encode(level) => {
            if level > 9 {
                return Err(Error::Plan);
            }
            let c = Compression::new(level);
            let reader: Box<dyn Read + '_> = match format {
                Format::Deflate => Box::new(DeflateEncoder::new(input, c)),
                Format::Zlib => Box::new(ZlibEncoder::new(input, c)),
                Format::Gzip => Box::new(GzEncoder::new(input, c)),
            };
            (reader, MAX_OUTPUT)
        }
        Action::Decode => {
            if input.is_empty() {
                return Err(Error::Buffer);
            }
            let reader: Box<dyn Read + '_> = match format {
                Format::Deflate => Box::new(DeflateDecoder::new(input)),
                Format::Zlib => Box::new(ZlibDecoder::new(input)),
                Format::Gzip => Box::new(MultiGzDecoder::new(input)),
            };
            (
                reader,
                input
                    .len()
                    .saturating_mul(250)
                    .clamp(10 * 1024 * 1024, MAX_OUTPUT),
            )
        }
    };
    let mut block = [0; 32768];
    let result = (|| loop {
        progress((output.len() * 99 / limit) as u8)?;
        let n = reader.read(&mut block).map_err(|_| Error::Processing)?;
        if n == 0 {
            return progress(100);
        }
        if n > limit - output.len() {
            return Err(Error::Budget);
        }
        output.try_reserve(n).map_err(|_| Error::Budget)?;
        output.extend_from_slice(&block[..n]);
    })();
    if result.is_err() {
        output.clear()
    }
    result
}

#[cfg(target_arch = "wasm32")]
#[allow(unsafe_code)] // exported ABI names only, no unsafe memory operations
mod wasm;
