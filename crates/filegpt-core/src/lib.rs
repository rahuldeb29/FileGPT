#![forbid(unsafe_code)]

#[repr(u32)]
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Error {
    Dimensions = 1,
    Budget,
    Buffer,
    Plan,
    Cancelled,
    Processing,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Size {
    pub width: u32,
    pub height: u32,
}

impl Size {
    pub fn rgba_len(self) -> Result<usize, Error> {
        if self.width == 0 || self.height == 0 || self.width.max(self.height) > 16384 {
            return Err(Error::Dimensions);
        }
        let pixels = self.width.checked_mul(self.height).ok_or(Error::Budget)?;
        if pixels > 8_000_000 {
            return Err(Error::Budget);
        }
        Ok(pixels as usize * 4)
    }
}

// Native callers may stop between stages. A browser worker can also be terminated
// during a synchronous convolution.
pub type Checkpoint<'a> = &'a mut dyn FnMut(u8) -> Result<(), Error>;

#[test]
fn bounds() {
    for width in [0, 16385, u32::MAX] {
        assert_eq!(Size { width, height: 1 }.rgba_len(), Err(Error::Dimensions));
    }
    assert_eq!(
        Size {
            width: 4000,
            height: 2000
        }
        .rgba_len(),
        Ok(32_000_000)
    );
    assert_eq!(
        Size {
            width: 4000,
            height: 2001
        }
        .rgba_len(),
        Err(Error::Budget)
    );
}
