use filegpt_compression::{process, Action, Format};
use filegpt_core::Error;

#[test]
fn gzip_hint_preserves_multi_member_growth_and_cancellation() {
    let input = vec![17; 257 * 1024 + 13];
    let mut packed = Vec::new();
    let mut output = Vec::new();
    process(
        &input,
        Format::Gzip,
        Action::Encode(0),
        &mut packed,
        &mut |_| Ok(()),
    )
    .unwrap();
    process(
        &packed,
        Format::Gzip,
        Action::Decode,
        &mut output,
        &mut |_| Ok(()),
    )
    .unwrap();
    assert_eq!(output, input);
    assert!(output.capacity() < 300 * 1024);
    packed.extend_from_within(..);
    process(
        &packed,
        Format::Gzip,
        Action::Decode,
        &mut output,
        &mut |_| Ok(()),
    )
    .unwrap();
    assert_eq!(output, input.repeat(2));
    let mut steps = 0;
    assert_eq!(
        process(
            &packed,
            Format::Gzip,
            Action::Decode,
            &mut output,
            &mut |_| {
                steps += 1;
                if steps > 2 {
                    Err(Error::Cancelled)
                } else {
                    Ok(())
                }
            }
        ),
        Err(Error::Cancelled)
    );
    assert!(output.is_empty());
}

#[test]
fn round_trip_all_formats_and_levels() {
    let mut packed = Vec::new();
    let mut plain = Vec::new();
    let input = b"data\0\xff".repeat(20000);
    for format in [Format::Deflate, Format::Zlib, Format::Gzip] {
        for level in 0..=9 {
            process(
                &input,
                format,
                Action::Encode(level),
                &mut packed,
                &mut |_| Ok(()),
            )
            .unwrap();
            process(&packed, format, Action::Decode, &mut plain, &mut |_| Ok(())).unwrap();
            assert!(plain == input);
        }
        assert_eq!(
            process(
                &input,
                format,
                Action::Encode(10),
                &mut packed,
                &mut |_| Ok(())
            ),
            Err(Error::Plan)
        );
        assert!(packed.is_empty());
    }
}

#[test]
fn expansion_limit_counts_actual_bytes() {
    let input = vec![0; 11 * 1024 * 1024];
    let mut packed = Vec::new();
    let mut plain = Vec::new();
    process(
        &input,
        Format::Gzip,
        Action::Encode(9),
        &mut packed,
        &mut |_| Ok(()),
    )
    .unwrap();
    assert!(packed.len() * 250 < input.len());
    assert_eq!(
        process(
            &packed,
            Format::Gzip,
            Action::Decode,
            &mut plain,
            &mut |_| Ok(())
        ),
        Err(Error::Budget)
    );
    assert!(plain.is_empty());
}

#[test]
fn cancellation_and_invalid_inputs_leave_no_output() {
    let mut output = vec![1];
    let mut calls = 0;
    let result = process(
        &vec![1; 128 * 1024],
        Format::Gzip,
        Action::Encode(0),
        &mut output,
        &mut |_| {
            calls += 1;
            if calls > 1 {
                Err(Error::Cancelled)
            } else {
                Ok(())
            }
        },
    );
    assert_eq!(result, Err(Error::Cancelled));
    assert!(output.is_empty());
    for invalid in [
        &[][..],
        b"bad gzip",
        &vec![0; filegpt_compression::MAX_INPUT + 1],
    ] {
        assert!(process(
            invalid,
            Format::Gzip,
            Action::Decode,
            &mut output,
            &mut |_| Ok(())
        )
        .is_err());
        assert!(output.is_empty());
    }
}

#[test]
fn round_trip_and_reject_partial_members() {
    let mut seed = 42u32;
    let mut encoded = Vec::new();
    let mut decoded = Vec::new();
    for len in [0, 1, 17, 511, 32767, 32768, 32769, 65537] {
        let input: Vec<_> = (0..len)
            .map(|_| {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                (seed >> 24) as u8
            })
            .collect();
        for level in [0, 1, 6, 9] {
            process(
                &input,
                Format::Gzip,
                Action::Encode(level),
                &mut encoded,
                &mut |_| Ok(()),
            )
            .unwrap();
            process(
                &encoded,
                Format::Gzip,
                Action::Decode,
                &mut decoded,
                &mut |_| Ok(()),
            )
            .unwrap();
            assert!(decoded == input);
            for cut in [1, 8, encoded.len() / 2, encoded.len() - 1] {
                let result = process(
                    &encoded[..cut],
                    Format::Gzip,
                    Action::Decode,
                    &mut decoded,
                    &mut |_| Ok(()),
                );
                assert_eq!(result, Err(Error::Processing));
                assert!(decoded.is_empty());
            }
        }
    }
}

#[test]
fn corrupt_second_member_never_returns_the_first() {
    let mut encoded = Vec::new();
    process(
        b"first member",
        Format::Gzip,
        Action::Encode(6),
        &mut encoded,
        &mut |_| Ok(()),
    )
    .unwrap();
    let n = encoded.len();
    encoded.extend_from_within(..);
    let mut decoded = Vec::new();
    for i in (n..n + 3).chain(2 * n - 8..2 * n) {
        for bit in 0..8 {
            encoded[i] ^= 1 << bit;
            assert!(process(
                &encoded,
                Format::Gzip,
                Action::Decode,
                &mut decoded,
                &mut |_| Ok(())
            )
            .is_err());
            assert!(decoded.is_empty());
            encoded[i] ^= 1 << bit;
        }
    }
}
