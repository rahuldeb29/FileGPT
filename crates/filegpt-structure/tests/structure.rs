use filegpt_structure::{
    residual::{decode, encode, Mode},
    *,
};
#[test]
fn fit_roundtrips_arbitrary_data_and_bounds_rgb_only() {
    for (w, h) in [(1, 1), (1, 57), (31, 13), (128, 96)] {
        let mut state = 42u32;
        let rgba: Vec<_> = (0..w * h * 4)
            .map(|_| {
                state = state.wrapping_mul(1664525).wrapping_add(1013904223);
                (state >> 24) as u8
            })
            .collect();
        let f = Frame::new(w, h, &rgba).unwrap();
        let mut packet = encode(f, Mode::Exact).unwrap();
        assert_eq!(decode(&packet, 0).unwrap(), rgba);
        packet[13] ^= 1;
        assert!(decode(&packet, 0).is_none());
        let approx = encode(f, Mode::Experimental { max_error: 2 }).unwrap();
        assert!(decode(&approx, 0).is_none());
        for (i, (a, b)) in decode(&approx, 2).unwrap().iter().zip(&rgba).enumerate() {
            assert!(a.abs_diff(*b) <= if i % 4 == 3 { 0 } else { 2 });
        }
        if w == 128 {
            assert_eq!(svg(f, 50000), None);
            assert!(analyze(f).iter().all(|v| v & PHOTO != 0));
        }
    }
}
#[test]
fn tile_is_shared_and_reconstructed_with_zero_error() {
    let p: Vec<u8> = (0..128 * 64)
        .flat_map(|i| {
            if (i % 128 / 4 + i / 128 / 4) % 2 == 0 {
                [255; 4]
            } else {
                [0; 4]
            }
        })
        .collect();
    let f = Frame::new(128, 64, &p).unwrap();
    let packet = encode(f, Mode::Exact).unwrap();
    assert_eq!(decode(&packet, 0).unwrap(), p);
    assert!(packet.len() < 500);
    assert!(analyze(f)
        .iter()
        .any(|v| v & PATTERN != 0 && v & TRANSPARENCY != 0));
    let drawing = svg(f, 5000).unwrap();
    assert!(drawing.contains("<pattern"));
    assert_eq!(svg(f, drawing.len()), None);
    let png = indexed_png(f, 5000).unwrap();
    assert_eq!(indexed_png(f, png.len()), None);
}
#[test]
fn limits_and_invalid_headers() {
    assert!(Frame::new(65536, 65536, &[]).is_none());
    assert!(Frame::new(0, 1, &[]).is_none());
    for n in 0..32 {
        assert_eq!(decode(&b"FSR2".repeat(8)[..n], 0), None);
    }
    let f = Frame::new(1, 1, &[1, 2, 3, 0]).unwrap();
    assert!(svg(f, 999).is_none());
    assert!(encode(f, Mode::Experimental { max_error: 5 }).is_none());
}

#[test]
fn residual_rejects_incomplete_streams_even_after_the_last_pixel() {
    let pixels = [0x7f; 256];
    let frame = Frame::new(8, 8, &pixels).unwrap();
    let mut packet = encode(frame, Mode::Exact).unwrap();
    for n in 0..packet.len() {
        assert!(decode(&packet[..n], 0).is_none(), "accepted {n} bytes");
    }
    packet.push(0);
    assert!(decode(&packet, 0).is_none());
}

#[test]
fn exact_plane_omits_residual_and_preserves_a_late_exception() {
    let mut pixels: Vec<_> = (0..256 * 32)
        .flat_map(|i| [i as u8, 0, (i / 256 * 4) as u8, 255])
        .collect();
    for exception in [false, true] {
        if exception {
            pixels[256 * 29 * 4 + 1] = 7;
        }
        let f = Frame::new(256, 32, &pixels).unwrap();
        let mut packet = encode(f, Mode::Exact).unwrap();
        assert_eq!(packet.len() == 33, !exception);
        assert_eq!(decode(&packet, 0).unwrap(), pixels);
        assert!(decode(&packet[..packet.len() - 1], 0).is_none());
        packet.push(0);
        assert!(decode(&packet, 0).is_none());
    }
}

#[test]
fn recurring_ramps_use_a_pattern_and_single_ramps_use_a_gradient() {
    let pixels: Vec<_> = (0..32).flat_map(|i| [85 * (i % 4), 0, 0, 255]).collect();
    for (w, h) in [(8, 4), (1, 32), (32, 1)] {
        let drawing = svg(Frame::new(w, h, &pixels).unwrap(), 4096).unwrap();
        assert!(drawing.contains("<pattern"));
        assert!(!drawing.contains("<linearGradient"));
    }
    assert!(svg(Frame::new(4, 8, &pixels).unwrap(), 4096)
        .unwrap()
        .contains("<linearGradient"));
}

#[test]
fn analysis_distinguishes_solid_graphics_and_noisy_scanned_text() {
    let frame = |generate: fn(usize, usize) -> u8| {
        let data: Vec<_> = (0..1024)
            .flat_map(|i| {
                let l = generate(i % 32, i / 32);
                [l, l, l, 255]
            })
            .collect();
        analyze(Frame::new(32, 32, &data).unwrap())[0]
    };
    assert_eq!(frame(|_, _| 77), SOLID);
    assert_ne!(frame(|x, _| x as u8 * 8) & GRADIENT, 0);
    assert_ne!(frame(|x, _| if x < 16 { 0 } else { 255 }) & GRAPHIC, 0);
    let scan = frame(|x, y| {
        if y % 5 == 0 && x % 3 != 0 {
            15
        } else {
            225 + (x % 20) as u8
        }
    });
    assert_eq!(scan & (TEXT | SCAN | DETAIL), TEXT | SCAN | DETAIL);
}
