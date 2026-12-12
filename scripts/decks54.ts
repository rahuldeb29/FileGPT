import { mergePptx, slideParts } from "../src/engines/office";
import { readPkg, writePkg } from "../src/engines/ooxml";
import { readFile, writeFile } from "node:fs/promises";
async function makeDecks() {
  for (const [letter, n] of [
    ["A", 31],
    ["B", 23],
  ] as const) {
    const name = "tests/fixtures/docs/deck-12" + letter.toLowerCase() + ".pptx";
    const result = await mergePptx(
      [{ name, bytes: await readFile(name) }],
      Array.from({ length: n }, (_, i) => ({ file: 0, slide: i % 12 })),
    );
    const pkg = readPkg(result.outputs[0].bytes, name);
    slideParts(pkg).forEach((part, i) =>
      pkg.set(
        part,
        new TextEncoder().encode(
          new TextDecoder()
            .decode(pkg.get(part))
            .replace(
              /(?<=Slide )[AB]\d\d/g,
              letter + String(i + 1).padStart(2, "0"),
            ),
        ),
      ),
    );
    await writeFile("tests/fixtures/docs/deck-" + n + ".pptx", writePkg(pkg));
  }
}

void makeDecks();
