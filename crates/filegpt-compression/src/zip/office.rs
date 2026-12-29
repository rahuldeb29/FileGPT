//! Repack a checked OOXML package. Immutable compressed streams are borrowed
//! from the original ZIP. A level changes only existing parts or drops them.
use super::{Entry, BAD};
use crate::{Error, MAX_INPUT, MAX_OUTPUT};
use flate2::{bufread::DeflateEncoder, Compression, Crc};
use std::io::Read;

struct Encoded {
    data: Vec<u8>,
    size: usize,
    crc: u32,
}

// Compression is never useful for these already packed formats. Other parts
// get a single trial, capped at the uncompressed size.
fn deflate(name: &[u8], data: &[u8]) -> Result<Option<Vec<u8>>, Error> {
    let ext = name.rsplit(|b| *b == b'.').next().unwrap_or_default();
    if data.is_empty()
        || [
            "jpg", "jpeg", "webp", "mp4", "m4a", "mp3", "zip", "gz", "7z", "docx", "pptx", "xlsx",
        ]
        .iter()
        .any(|s| ext.eq_ignore_ascii_case(s.as_bytes()))
    {
        return Ok(None);
    }
    let mut out = Vec::new();
    DeflateEncoder::new(data, Compression::best())
        .take(data.len() as u64)
        .read_to_end(&mut out)
        .map_err(|_| BAD)?;
    if out.len() >= data.len() || (data.len() > 10 * 1024 * 1024 && data.len() > 250 * out.len()) {
        return Ok(None);
    }
    Ok(Some(out))
}

#[derive(Default)]
enum Change {
    #[default]
    Original,
    Remove,
    Replace(Encoded),
}

#[derive(Default)]
struct Slot {
    checked: bool,
    compressed: Option<Vec<u8>>,
    change: Change,
}

/// The archive and its directory stay together for the entire session.
pub struct Package {
    entries: Vec<Entry>,
    slots: Vec<Slot>,
    changed_bytes: usize,
}

impl Package {
    pub fn new(entries: Vec<Entry>) -> Self {
        let slots = (0..entries.len()).map(|_| Slot::default()).collect();
        Self {
            entries,
            slots,
            changed_bytes: 0,
        }
    }

    pub fn entry(&self, i: usize) -> Option<&Entry> {
        self.entries.get(i)
    }

    /// Verify every payload even when its expanded data never crosses WASM.
    pub fn read<'a>(
        &mut self,
        i: usize,
        input: &'a [u8],
        scratch: &'a mut Vec<u8>,
    ) -> Result<&'a [u8], Error> {
        let entry = self.entries.get(i).ok_or(Error::Plan)?;
        let slot = &mut self.slots[i];
        slot.checked = false;
        let decoded = entry.decode(input, scratch)?;
        if !entry.deflated {
            slot.compressed = deflate(entry.name(input).ok_or(BAD)?, decoded)?;
        }
        slot.checked = true;
        Ok(decoded)
    }

    pub fn reset(&mut self) {
        for slot in &mut self.slots {
            slot.change = Change::Original;
        }
        self.changed_bytes = 0;
    }

    pub fn edit(&mut self, i: usize, input: &[u8], data: Option<&[u8]>) -> Result<(), Error> {
        let slot = self.slots.get_mut(i).ok_or(Error::Plan)?;
        if !slot.checked || !matches!(slot.change, Change::Original) {
            return Err(Error::Plan);
        }
        slot.change = if let Some(bytes) = data {
            if bytes.len() > MAX_OUTPUT - self.changed_bytes {
                return Err(Error::Budget);
            }
            let name = self.entries[i].name(input).ok_or(BAD)?;
            let mut crc = Crc::new();
            crc.update(bytes);
            let data = deflate(name, bytes)?.unwrap_or_else(|| bytes.to_vec());
            self.changed_bytes += bytes.len();
            Change::Replace(Encoded {
                data,
                size: bytes.len(),
                crc: crc.sum(),
            })
        } else {
            Change::Remove
        };
        Ok(())
    }

    /// Calculate the exact allocation before writing. Original names and UTF-8
    /// flags are retained. Emit fresh lengths and offsets without descriptors.
    pub fn write(&self, input: &[u8], out: &mut Vec<u8>) -> Result<(), Error> {
        out.clear();
        let mut total = 22;
        let mut expanded = 0;
        let mut records = Vec::with_capacity(self.entries.len());
        for (entry, slot) in self.entries.iter().zip(&self.slots) {
            if !slot.checked {
                return Err(Error::Plan);
            }
            let (data, size, crc, deflated) = match &slot.change {
                Change::Remove => continue,
                Change::Replace(e) => (e.data.as_slice(), e.size, e.crc, e.data.len() < e.size),
                Change::Original => (
                    slot.compressed
                        .as_deref()
                        .unwrap_or(input.get(entry.data.clone()).ok_or(BAD)?),
                    entry.size,
                    entry.crc,
                    entry.deflated || slot.compressed.is_some(),
                ),
            };
            let name = entry.name(input).ok_or(BAD)?;
            total += 76 + name.len() * 2 + data.len();
            expanded += size;
            if total > MAX_INPUT + MAX_OUTPUT || expanded > MAX_OUTPUT {
                return Err(Error::Budget);
            }
            // ZIP 2.0, UTF-8 bit, method, fixed DOS date 1980-01-01,
            // CRC32, packed length, expanded length, name and extra lengths.
            let mut fields = [0u8; 26];
            fields[0] = 20;
            fields[3] = if entry.utf8 { 8 } else { 0 };
            fields[4] = if deflated { 8 } else { 0 };
            fields[8] = 33;
            fields[10..14].copy_from_slice(&crc.to_le_bytes());
            fields[14..18].copy_from_slice(&(data.len() as u32).to_le_bytes());
            fields[18..22].copy_from_slice(&(size as u32).to_le_bytes());
            fields[22..24].copy_from_slice(&(name.len() as u16).to_le_bytes());
            records.push((fields, name, data));
        }
        out.try_reserve_exact(total).map_err(|_| Error::Budget)?;
        for (fields, name, data) in &records {
            out.extend_from_slice(b"PK\x03\x04");
            out.extend_from_slice(fields);
            out.extend_from_slice(name);
            out.extend_from_slice(data);
        }
        let start = out.len();
        let mut offset = 0usize;
        for (fields, name, data) in &records {
            out.extend_from_slice(b"PK\x01\x02\x14\0");
            out.extend_from_slice(fields);
            out.extend_from_slice(&[0; 10]);
            out.extend_from_slice(&(offset as u32).to_le_bytes());
            out.extend_from_slice(name);
            offset += 30 + name.len() + data.len();
        }
        let count = (records.len() as u16).to_le_bytes();
        let len = (out.len() - start) as u32;
        out.extend_from_slice(b"PK\x05\x06\0\0\0\0");
        out.extend_from_slice(&count);
        out.extend_from_slice(&count);
        out.extend_from_slice(&len.to_le_bytes());
        out.extend_from_slice(&(start as u32).to_le_bytes());
        out.extend_from_slice(&[0; 2]);
        debug_assert_eq!(total, out.len());
        Ok(())
    }
}
