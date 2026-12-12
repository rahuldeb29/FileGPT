/**
 * Generates end-to-end test fixtures into tests/fixtures (git-ignored).
 * Run directly with `npm run fixtures`; Playwright's global setup also calls it.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export const FIXTURE_DIR = path.resolve(__dirname, "../tests/fixtures");

const noise = (width: number, height: number) =>
  sharp({
    create: {
      width,
      height,
      channels: 3,
      background: "#808080",
      noise: { type: "gaussian", mean: 128, sigma: 40 },
    },
  });

/** Smooth RGBA gradient with a transparent band — exercises alpha handling. */
async function alphaPng(width: number, height: number): Promise<Buffer> {
  const raw = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      raw[i] = Math.round((x / width) * 255);
      raw[i + 1] = Math.round((y / height) * 255);
      raw[i + 2] = 160;
      raw[i + 3] = y > height * 0.4 && y < height * 0.6 ? 0 : 255;
    }
  }
  return sharp(raw, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

export async function makeFixtures(): Promise<void> {
  await mkdir(FIXTURE_DIR, { recursive: true });
  const png = await alphaPng(640, 480);
  const files: Record<string, Buffer> = {
    "photo.jpg": await noise(1600, 1067).jpeg({ quality: 90 }).toBuffer(),
    "alpha.png": png,
    "photo.webp": await noise(1200, 800).webp({ quality: 85 }).toBuffer(),
    "large.jpg": await noise(5000, 3500).jpeg({ quality: 95 }).toBuffer(),
    "spoofed.jpg": png,
    "corrupt.jpg": Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00,
    ]),
    "anim.gif": await sharp({
      create: { width: 10, height: 10, channels: 3, background: "#c2410c" },
    })
      .gif()
      .toBuffer(),
    "notes.txt": Buffer.from("Just some text, not an image.\n"),
  };
  await Promise.all(
    Object.entries(files).map(([name, buf]) =>
      writeFile(path.join(FIXTURE_DIR, name), buf),
    ),
  );
}

if (require.main === module) {
  makeFixtures()
    .then(() => console.log(`Fixtures written to ${FIXTURE_DIR}`))
    .catch((err: unknown) => {
      console.error(err);
      process.exit(1);
    });
}
