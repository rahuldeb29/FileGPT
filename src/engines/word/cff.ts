/**
 * Prepares a font program for the outline reader, which stops at the matrix that some fonts,
 * icon fonts above all, carry in their per-group settings. That matrix only repeats the usual
 * scale, so the entry is renamed to one the reader knows. Works on its own copy.
 */
export function readableFont(source: Uint8Array): Uint8Array {
  const bytes = source.slice();
  const view = new DataView(bytes.buffer);
  try {
    if (view.getUint32(0) !== 0x4f54544f) return bytes;
    let base = 0;
    for (let i = 0; i < view.getUint16(4); i++)
      if (view.getUint32(12 + i * 16) === 0x43464620)
        base = view.getUint32(20 + i * 16);
    if (!base) return bytes;
    /** Ranges of the entries of an index, and where the index ends. */
    const index = (at: number) => {
      const count = view.getUint16(at);
      if (!count) return { items: [] as [number, number][], end: at + 2 };
      const size = bytes[at + 2];
      const offset = (i: number) => {
        let n = 0;
        for (let k = 0; k < size; k++)
          n = n * 256 + bytes[at + 3 + i * size + k];
        return at + 2 + (count + 1) * size + n;
      };
      return {
        items: Array.from(
          { length: Math.min(count, 256) },
          (_, i): [number, number] => [offset(i), offset(i + 1)],
        ),
        end: offset(count),
      };
    };
    /** Visits each operator with its position and last whole-number operand. */
    const scan = (
      [from, to]: [number, number],
      visit: (operator: number, at: number, operand: number) => void,
    ) => {
      let operand = 0;
      for (let i = from; i < to;) {
        const b = bytes[i];
        if (b === 12) {
          visit(1200 + bytes[i + 1], i, operand);
          i += 2;
        } else if (b < 22) visit(b, i++, operand);
        else if (b === 28) {
          operand = view.getInt16(i + 1);
          i += 3;
        } else if (b === 29) {
          operand = view.getInt32(i + 1);
          i += 5;
        } else if (b === 30) {
          for (i++; (bytes[i] & 15) !== 15 && i < to;) i++;
          i++;
        } else if (b < 247) {
          operand = b - 139;
          i++;
        } else {
          operand =
            b < 251
              ? (b - 247) * 256 + bytes[i + 1] + 108
              : -(b - 251) * 256 - bytes[i + 1] - 108;
          i += 2;
        }
      }
    };
    const names = index(base + bytes[base + 2]);
    const top = index(names.end).items[0];
    let groups = 0;
    if (top)
      scan(top, (operator, _, operand) => {
        if (operator === 1236) groups = operand;
      });
    if (groups)
      for (const group of index(base + groups).items)
        scan(group, (operator, at) => {
          if (operator === 1207) bytes[at + 1] = 38;
        });
  } catch {
    // Not a layout this understands. The reader decides what to do with it.
  }
  return bytes;
}
