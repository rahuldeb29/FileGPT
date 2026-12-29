use filegpt_mask::{alpha, normalize, PIXELS};

#[test]
fn planar_channels_and_matte_rounding() {
    let mut planes = vec![0.0; 3 * PIXELS];
    let mut bytes = [0, 255, 128, 31].repeat(PIXELS);
    normalize(&bytes, &mut planes).unwrap();
    assert_eq!(planes[0], (-0.485_f64 / 0.229) as f32);
    assert_eq!(planes[PIXELS], ((1.0_f64 - 0.456) / 0.224) as f32);
    assert_eq!(
        planes[2 * PIXELS],
        ((128.0_f64 / 255.0 - 0.406) / 0.225) as f32
    );
    let scores = [0.0, 0.25, 0.5, 1.0].repeat(PIXELS / 4);
    alpha(&scores, 1.5, &mut bytes[..PIXELS]).unwrap();
    assert_eq!(&bytes[..4], &[0, 32, 128, 255]);
}
