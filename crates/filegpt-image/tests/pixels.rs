use filegpt_core::{Error, Size};
use filegpt_image::{Crop, Filter, Pipeline, Plan};

fn plan(width: u32, height: u32) -> Plan {
    let source = Size { width, height };
    Plan {
        source,
        crop: Crop {
            x: 0,
            y: 0,
            size: source,
        },
        target: source,
        filter: Filter::Lanczos,
        mirror: false,
        turns: 0,
        matte: None,
    }
}
#[test]
fn ordered_crop_mirror_turn_matte() {
    let mut p = plan(3, 2);
    p.crop.x = 1;
    p.crop.size.width = 2;
    p.target.width = 2;
    p.mirror = true;
    p.turns = 1;
    p.matte = Some([255; 3]);
    let src = [0, 1, 2, 3, 4, 5]
        .map(|n| [n, 0, 0, if n == 1 { 0 } else { 255 }])
        .concat();
    let mut engine = Pipeline::default();
    let out = engine.process(&src, p, &mut |_| Ok(())).unwrap();
    assert_eq!(
        out,
        [5, 0, 0, 255, 2, 0, 0, 255, 4, 0, 0, 255, 255, 255, 255, 255]
    );
}

#[test]
fn no_transparent_red_fringe() {
    let mut engine = Pipeline::default();
    for filter in [Filter::Bilinear, Filter::Bicubic, Filter::Lanczos] {
        let mut p = plan(2, 1);
        p.target.width = 1;
        p.filter = filter;
        let out = engine
            .process(&[255, 0, 0, 0, 0, 0, 255, 255], p, &mut |_| Ok(()))
            .unwrap();
        assert_eq!(out[0], 0);
        assert!(out[2] >= 253 && out[3].abs_diff(128) <= 1);
    }
}
#[test]
fn round_trip_non_square_turns() {
    let mut engine = Pipeline::default();
    for w in 1..10 {
        for h in 1..9 {
            let original: Vec<u8> = (0..4 * w * h).map(|n| n as u8).collect();
            for turns in 0..4 {
                let mut p = plan(w, h);
                p.turns = turns;
                let size = p.validate().unwrap();
                let tmp = engine
                    .process(&original, p, &mut |_| Ok(()))
                    .unwrap()
                    .to_vec();
                let mut reverse = plan(size.width, size.height);
                reverse.turns = (4 - turns) % 4;
                assert_eq!(
                    engine.process(&tmp, reverse, &mut |_| Ok(())).unwrap(),
                    original
                );
            }
        }
    }
}

#[test]
fn invalid_crop_short_buffer_cancel_and_reuse() {
    let mut engine = Pipeline::default();
    let mut p = plan(3, 2);
    p.crop.x = u32::MAX;
    assert_eq!(p.validate(), Err(Error::Plan));
    p.crop.x = 0;
    assert_eq!(engine.process(&[], p, &mut |_| Ok(())), Err(Error::Buffer));
    assert_eq!(
        engine.process(&[0; 24], p, &mut |_| Err(Error::Cancelled)),
        Err(Error::Cancelled)
    );
    assert_eq!(
        engine.process(&[123; 24], p, &mut |_| Ok(())).unwrap(),
        [123; 24]
    );
}
