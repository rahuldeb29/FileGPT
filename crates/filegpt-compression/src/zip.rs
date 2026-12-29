//! Bounded, single-disk ZIP32 extraction. Keep offsets into the caller's
//! immutable archive and reuse one output allocation across all files.
use super::{Error, MAX_INPUT, MAX_OUTPUT};
use flate2::{Crc, Decompress, FlushDecompress, Status};
use std::ops::Range;

pub mod office;

const BAD: Error = Error::Processing;

fn word(bytes: &[u8], i: usize) -> Result<usize, Error> {
    Ok(u16::from_le_bytes(*bytes.get(i..).and_then(<[_]>::first_chunk).ok_or(BAD)?) as usize)
}

fn dword(bytes: &[u8], i: usize) -> Result<usize, Error> {
    Ok(u32::from_le_bytes(*bytes.get(i..).and_then(<[_]>::first_chunk).ok_or(BAD)?) as usize)
}

#[derive(Debug)]
pub struct Entry {
    name: Range<usize>,
    data: Range<usize>,
    pub utf8: bool,
    deflated: bool,
    size: usize,
    crc: u32,
}

impl Entry {
    pub fn name<'a>(&self, archive: &'a [u8]) -> Option<&'a [u8]> {
        archive.get(self.name.clone())
    }

    pub fn scratch_size(&self) -> usize {
        if self.deflated {
            self.size
        } else {
            0
        }
    }

    /// Borrow stored data directly from the checked archive. Deflated files
    /// borrow the reusable scratch buffer. Neither view escapes a failed CRC.
    pub fn decode<'a>(
        &self,
        archive: &'a [u8],
        output: &'a mut Vec<u8>,
    ) -> Result<&'a [u8], Error> {
        output.clear();
        let input = archive.get(self.data.clone()).ok_or(BAD)?;
        let mut crc = Crc::new();
        if self.deflated {
            output
                .try_reserve_exact(self.size)
                .map_err(|_| Error::Budget)?;
            output.resize(self.size, 0);
            let mut decoder = Decompress::new(false);
            if !matches!(
                decoder.decompress(input, output, FlushDecompress::Finish),
                Ok(Status::StreamEnd)
            ) || decoder.total_in() != input.len() as u64
                || decoder.total_out() != self.size as u64
            {
                output.clear();
                return Err(BAD);
            }
            crc.update(output);
        } else {
            crc.update(input);
        }
        if crc.sum() != self.crc {
            output.clear();
            return Err(BAD);
        }
        Ok(if self.deflated { output } else { input })
    }
}

/// Preflight every entry before allocating any expanded bytes. Plan means
/// the archive requires a different reader (ZIP64 or beyond the trial size).
pub fn directory(bytes: &[u8]) -> Result<Vec<Entry>, Error> {
    if bytes.len() > MAX_INPUT {
        return Err(Error::Plan);
    }
    let end = bytes.len().checked_sub(22).ok_or(BAD)?;
    let footer = (end.saturating_sub(65535)..=end)
        .rev()
        .find(|&i| bytes[i..].starts_with(b"PK\x05\x06") && word(bytes, i + 20) == Ok(end - i))
        .ok_or(BAD)?;
    let count = word(bytes, footer + 10)?;
    let start = dword(bytes, footer + 16)?;
    let length = dword(bytes, footer + 12)?;
    if count == 65535 || start == 0xffff_ffff || length == 0xffff_ffff {
        return Err(Error::Plan);
    }
    if dword(bytes, footer + 4)? != 0
        || word(bytes, footer + 8)? != count
        || start.checked_add(length) != Some(footer)
    {
        return Err(BAD);
    }
    if count > 5000 {
        return Err(Error::Budget);
    }
    let mut entries = Vec::new();
    entries
        .try_reserve_exact(count)
        .map_err(|_| Error::Budget)?;
    let mut pos = start;
    let mut total = 0;
    for _ in 0..count {
        let central = bytes.get(pos..footer).ok_or(BAD)?;
        if !central.starts_with(b"PK\x01\x02") || word(central, 34)? != 0 {
            return Err(BAD);
        }
        let flags = word(central, 8)?;
        let method = word(central, 10)?;
        let crc = dword(central, 16)? as u32;
        let packed = dword(central, 20)?;
        let size = dword(central, 24)?;
        let offset = dword(central, 42)?;
        if [packed, size, offset].contains(&0xffff_ffff) {
            return Err(Error::Plan);
        }
        if flags & !0x080e != 0
            || !matches!(method, 0 | 8)
            || (method == 0 && size != packed)
            || packed > start
        {
            return Err(BAD);
        }
        if size > 10 * 1024 * 1024 && size > packed * 250 {
            return Err(Error::Budget);
        }
        if size > MAX_OUTPUT - total {
            return Err(Error::Plan);
        }
        total += size;
        let name_len = word(central, 28)?;
        let name = pos + 46..pos + 46 + name_len;
        pos = name.end + word(central, 30)? + word(central, 32)?;
        let local = bytes.get(offset..start).ok_or(BAD)?;
        if pos > footer
            || !local.starts_with(b"PK\x03\x04")
            || word(local, 6)? != flags
            || word(local, 8)? != method
            || word(local, 26)? != name_len
            || local.get(30..30 + name_len) != bytes.get(name.clone())
        {
            return Err(BAD);
        }
        let data_start = offset + 30 + name_len + word(local, 28)?;
        let data = data_start..data_start + packed;
        if data.end > start {
            return Err(BAD);
        }
        let expected = &central[16..28];
        if flags & 8 == 0 {
            if local.get(14..26) != Some(expected) {
                return Err(BAD);
            }
        } else {
            let descriptor = &bytes[data.end..start];
            if !descriptor.starts_with(expected)
                && !descriptor
                    .strip_prefix(b"PK\x07\x08")
                    .is_some_and(|d| d.starts_with(expected))
            {
                return Err(BAD);
            }
        }
        entries.push(Entry {
            name,
            data,
            utf8: flags & 0x800 != 0,
            deflated: method == 8,
            size,
            crc,
        });
    }
    if pos != footer {
        return Err(BAD);
    }
    Ok(entries)
}
