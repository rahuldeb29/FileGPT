use filegpt_compression::zip::directory;
use filegpt_core::Error;

// A stored one-byte file "x" with known CRC32 for "a". The second form
// models a streaming ZIP writer which emits the metadata after the data.
fn stored(descriptor: bool) -> Vec<u8> {
    let mut bytes = [0u8; 30].to_vec();
    bytes[..4].copy_from_slice(b"PK\x03\x04");
    bytes[4] = 20;
    bytes[6] = if descriptor { 8 } else { 0 };
    bytes[26] = 1;
    let fields = [0x43, 0xbe, 0xb7, 0xe8, 1, 0, 0, 0, 1, 0, 0, 0];
    bytes.extend_from_slice(b"xa");
    if descriptor {
        bytes.extend_from_slice(b"PK\x07\x08");
        bytes.extend_from_slice(&fields);
    } else {
        bytes[14..26].copy_from_slice(&fields);
    }
    let offset = bytes.len() as u8;
    let mut central = [0; 46];
    central[..4].copy_from_slice(b"PK\x01\x02");
    central[8] = bytes[6];
    central[16..28].copy_from_slice(&fields);
    central[28] = 1;
    bytes.extend_from_slice(&central);
    bytes.push(b'x');
    let mut footer = [0; 22];
    footer[..4].copy_from_slice(b"PK\x05\x06");
    footer[8] = 1;
    footer[10] = 1;
    footer[12] = 47;
    footer[16] = offset;
    bytes.extend_from_slice(&footer);
    bytes
}

#[test]
fn local_or_descriptor_crc_checked_before_release() {
    for descriptor in [true, false] {
        let mut bytes = stored(descriptor);
        let entries = directory(&bytes).unwrap();
        let mut output = vec![42];
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].name(&bytes), Some(&b"x"[..]));
        let data = entries[0].decode(&bytes, &mut output).unwrap();
        assert_eq!(data, b"a");
        assert_eq!(data.as_ptr(), bytes[31..].as_ptr());
        assert_eq!(entries[0].scratch_size(), 0);
        assert!(output.is_empty());
        bytes[31] ^= 1;
        assert_eq!(
            entries[0].decode(&bytes, &mut output),
            Err(Error::Processing)
        );
        assert!(output.is_empty());
        bytes[if descriptor { 36 } else { 14 }] ^= 1;
        assert!(directory(&bytes).is_err());
    }
}

#[test]
fn damaged_offsets_and_truncations_fail_without_panicking() {
    for mut bytes in [stored(false), stored(true)] {
        for end in 0..bytes.len() {
            assert!(directory(&bytes[..end]).is_err());
        }
        for i in 0..bytes.len() {
            for bit in 0..8 {
                bytes[i] ^= 1 << bit;
                if let Ok(entries) = directory(&bytes) {
                    for entry in entries {
                        assert!(entry.name(&bytes).is_some());
                        let mut output = vec![0];
                        if entry.decode(&bytes, &mut output).is_err() {
                            assert!(output.is_empty());
                        }
                    }
                }
                bytes[i] ^= 1 << bit;
            }
        }
        let start = bytes.len() - 22 - 47;
        bytes[start + 42..start + 46].copy_from_slice(&0xffff_fffeu32.to_le_bytes());
        assert!(directory(&bytes).is_err());
    }
}

#[test]
fn office_reuses_only_verified_entries_and_discards_temporary_edits() {
    use filegpt_compression::zip::office::Package;
    let input = stored(true);
    let mut office = Package::new(directory(&input).unwrap());
    let mut scratch = Vec::new();
    let mut out = Vec::new();
    assert_eq!(office.write(&input, &mut out), Err(Error::Plan));
    let mut corrupt = input.clone();
    corrupt[31] ^= 1;
    assert_eq!(
        office.read(0, &corrupt, &mut scratch),
        Err(Error::Processing)
    );
    assert_eq!(office.write(&corrupt, &mut out), Err(Error::Plan));
    assert_eq!(office.read(0, &input, &mut scratch).unwrap(), b"a");
    let data = b"<xml>content</xml>".repeat(2048);
    office.edit(0, &input, Some(&data)).unwrap();
    office.write(&input, &mut out).unwrap();
    assert!(out.len() < 512);
    let records = directory(&out).unwrap();
    assert_eq!(records[0].decode(&out, &mut scratch).unwrap(), data);
    let mut copy = Package::new(records);
    copy.read(0, &out, &mut scratch).unwrap();
    let mut rebuilt = Vec::new();
    copy.write(&out, &mut rebuilt).unwrap();
    assert_eq!(out, rebuilt);
    office.reset();
    office.edit(0, &input, None).unwrap();
    office.write(&input, &mut out).unwrap();
    assert!(directory(&out).unwrap().is_empty());
    office.reset();
    office.write(&input, &mut out).unwrap();
    assert_eq!(
        directory(&out).unwrap()[0]
            .decode(&out, &mut scratch)
            .unwrap(),
        b"a"
    );
}
