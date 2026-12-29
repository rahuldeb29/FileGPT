use filegpt_core::{Error, Size};
use filegpt_image::{Crop, Filter, Pipeline, Plan};

fn frame(width: u32, height: u32) -> Crop {
    Crop {
        x: 0,
        y: 0,
        size: Size { width, height },
    }
}

#[test]
fn crop_after_filter_matches_two_passes_for_every_orientation() {
    let crop = frame(25, 19);
    let mut region = frame(9, 6);
    region.x = 3;
    region.y = 4;
    let mut engine = Pipeline::default();
    let input: Vec<u8> = (0..25 * 19 * 4).map(|n| (n * 37) as u8).collect();
    for target in [crop.size, frame(15, 11).size] {
        let resize = Plan {
            source: crop.size,
            crop,
            target,
            filter: Filter::Lanczos,
            mirror: false,
            turns: 0,
            matte: None,
        };
        let scaled = engine
            .process(&input, resize, &mut |_| Ok(()))
            .unwrap()
            .to_vec();
        for turns in 0..4 {
            for mirror in [false, true] {
                let fused = Plan {
                    turns,
                    mirror,
                    matte: mirror.then_some([180, 70, 120]),
                    ..resize
                };
                let transform = Plan {
                    source: target,
                    crop: region,
                    target: region.size,
                    ..fused
                };
                let expected = engine
                    .process(&scaled, transform, &mut |_| Ok(()))
                    .unwrap()
                    .to_vec();
                let mut disposable = input.clone();
                let actual = engine
                    .process_owned_region(&mut disposable, fused, Some(region), &mut |_| Ok(()))
                    .unwrap();
                assert_eq!(actual, expected);
            }
        }
        let invalid = Crop {
            x: u32::MAX,
            ..region
        };
        let mut disposable = input.clone();
        assert_eq!(
            engine.process_owned_region(&mut disposable, resize, Some(invalid), &mut |_| Ok(())),
            Err(Error::Plan),
        );
        assert_eq!(disposable, input);
    }
}
