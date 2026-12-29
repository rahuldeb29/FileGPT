//! Ordered page/slide replay. A trusted header comes from newly opened
//! documents. Stored data supplies ordinal references, never source bytes.
use std::collections::{BTreeMap, BTreeSet};

#[cfg(target_arch = "wasm32")]
mod wasm;

const MAX_WORDS: usize = 131072;
const MAX_ITEMS: usize = 8192;
const MAX_CELLS: usize = 100000;
type Item = [u32; 8]; // id, source (0 for blank), index, rotation, blank width and height

struct Reader<'a>(&'a [u32]);
impl Reader<'_> {
    fn word(&mut self) -> Option<u32> {
        let (&word, rest) = self.0.split_first()?;
        self.0 = rest;
        Some(word)
    }
    fn size(&mut self, max: usize) -> Option<usize> {
        let n = self.word()? as usize;
        (n <= max).then_some(n)
    }
    fn item(&mut self, sources: &[u32], slides: bool) -> Option<Item> {
        let (record, rest) = self.0.split_at_checked(8)?;
        self.0 = rest;
        let item: Item = record.try_into().ok()?;
        let [id, source, index, rotation, w0, w1, h0, h1] = item;
        if id == 0 || !matches!(rotation, 0 | 90 | 180 | 270) || (slides && rotation != 0) {
            return None;
        }
        if source == 0 {
            if index != 0 {
                return None;
            }
            for (lo, hi) in [(w0, w1), (h0, h1)] {
                let n = f64::from_bits((u64::from(hi) << 32) | u64::from(lo));
                let max = if slides { 100_000_000.0 } else { 14400.0 };
                if !(1.0..=max).contains(&n) {
                    return None;
                }
            }
        } else if index >= *sources.get(source as usize - 1)? || w0 | w1 | h0 | h1 != 0 {
            return None;
        }
        Some(item)
    }
}

#[derive(Clone, Default)]
struct State {
    order: Vec<u32>,
    items: BTreeMap<u32, Item>,
}

impl State {
    fn step(
        &mut self,
        input: &mut Reader<'_>,
        sources: &[u32],
        slides: bool,
        first: bool,
    ) -> Option<()> {
        let op = input.word()?;
        if op == 0 {
            self.order.clear();
            self.items.clear();
            for _ in 0..input.size(MAX_ITEMS)? {
                let item = input.item(sources, slides)?;
                self.order.push(item[0]);
                self.items.insert(item[0], item);
            }
            return Some(());
        }
        if first {
            return None;
        }
        if op != 1 {
            let start = input.size(self.order.len())?;
            let end = input.size(self.order.len())?;
            let range = self.order.get_mut(start..end)?;
            match op {
                2 if range.len() >= 2 => range.swap(0, range.len() - 1),
                3 => range.reverse(),
                4 => {
                    let mid = input.size(end.checked_sub(1)?)?;
                    if mid <= start {
                        return None;
                    }
                    range.rotate_left(mid - start);
                }
                5 => {
                    let n = input.size(MAX_ITEMS)?;
                    if self.order.len() - (end - start) + n > MAX_ITEMS {
                        return None;
                    }
                    let (ids, rest) = input.0.split_at_checked(n)?;
                    self.order.splice(start..end, ids.iter().copied());
                    input.0 = rest;
                }
                _ => return None,
            }
        }
        for _ in 0..input.size(MAX_ITEMS)? {
            self.items.remove(&input.word()?)?;
        }
        let mut written = BTreeSet::new();
        for _ in 0..input.size(MAX_ITEMS)? {
            let item = input.item(sources, slides)?;
            if !written.insert(item[0]) {
                return None;
            }
            self.items.insert(item[0], item);
        }
        Some(())
    }
}

/// Input words are little-endian. Output is the current state followed by
/// previous and next states in travel order. Invalid packets yield no output.
pub fn replay_words(input: &[u32]) -> Option<Vec<u32>> {
    if input.len() > MAX_WORDS {
        return None;
    }
    let mut r = Reader(input);
    let slides = r.size(1)? == 1;
    let count = r.size(32)?;
    let (sources, rest) = r.0.split_at_checked(count)?;
    if sources.is_empty() || sources.iter().any(|n| *n == 0 || *n as usize > MAX_ITEMS) {
        return None;
    }
    r.0 = rest;
    if r.word()? != 1 {
        return None;
    }
    let past = r.size(200)?;
    let future = r.size(200 - past)?;
    let mut out = vec![past as u32, future as u32];
    let mut budget = MAX_CELLS;
    let mut state = State::default();
    let mut present = None;
    for step in 0..=past + future {
        if step == past + 1 {
            state = present.take()?;
        }
        state.step(&mut r, sources, slides, step == 0)?;
        budget = budget.checked_sub(state.order.len())?;
        let mut seen = BTreeSet::new();
        if state.order.len() != state.items.len() {
            return None;
        }
        out.push(state.order.len() as u32);
        for id in &state.order {
            if !seen.insert(*id) {
                return None;
            }
            out.extend_from_slice(state.items.get(id)?);
        }
        if step == 0 && future > 0 {
            present = Some(state.clone());
        }
    }
    r.0.is_empty().then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn packet() -> Vec<u32> {
        vec![
            0, 1, 3, 1, 1, 1, 0, 2, 1, 1, 0, 0, 0, 0, 0, 0, 2, 1, 1, 0, 0, 0, 0, 0, 3, 0, 2, 0, 0,
            5, 0, 1, 0, 1, 1, 0,
        ]
    }
    #[test]
    fn restores_both_directions_from_present() {
        let output = replay_words(&packet()).unwrap();
        assert_eq!((output[3], output[20], output[37]), (1, 2, 2));
        assert_eq!(output.len(), 45);
    }
    #[test]
    fn rejects_truncation_duplicate_ids_source_overruns_and_bad_ranges() {
        let data = packet();
        for len in 0..data.len() {
            assert!(replay_words(&data[..len]).is_none());
        }
        for (i, v) in [
            (16, 1),
            (9, 2),
            (10, 3),
            (11, 1),
            (24, 6),
            (25, 3),
            (5, 200),
            (1, 0),
        ] {
            let mut bad = data.clone();
            bad[i] = v;
            assert!(replay_words(&bad).is_none());
        }
        let mut surplus = data;
        surplus.push(1);
        assert!(replay_words(&surplus).is_none());
    }
    #[test]
    fn rejects_bad_blanks_and_slide_rotation() {
        let mut bad = packet();
        bad[9] = 0;
        assert!(replay_words(&bad).is_none());
        bad[13] = 0x3ff00000;
        bad[15] = 0x3ff00000;
        assert!(replay_words(&bad).is_some());
        bad[13] = 0x7ff80000;
        assert!(replay_words(&bad).is_none());
        let mut slides = packet();
        slides[0] = 1;
        slides[11] = 90;
        assert!(replay_words(&slides).is_none());
    }
}
