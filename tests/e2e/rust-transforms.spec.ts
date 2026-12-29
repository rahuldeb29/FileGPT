import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { hash } from "../../src/worker/rust-image.json";

// Opaque asymmetric marks and a transparent corner make direction and
// crop origin observable. Transparent pixels have no hidden RGB.
async function fixture() {
  const data = Buffer.alloc(320 * 200 * 4);
  for (let y = 0; y < 200; y++) {
    for (let x = 0; x < 320; x++) {
      if (x < 95 && y < 80) continue;
      const offset = (y * 320 + x) * 4;
      data[offset] = x % 256;
      data[offset + 1] = y;
      data[offset + 2] = x + y > 210 ? 210 : 29;
      data[offset + 3] = 255;
    }
  }
  return sharp(data, { raw: { width: 320, height: 200, channels: 4 } })
    .png()
    .toBuffer();
}

for (const [command, action] of [
  ["Rotate this photo 90 degrees", "rotate"],
  ["Flip this image horizontally", "flop"],
  ["Flip this image vertically", "flip"],
  ["Crop this image to 160x100", "crop"],
  ["Rotate this photo 90 degrees", "fallback"],
] as const) {
  test("assistant pixel transform " + action, async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem("filegpt.imageTrial", "rust");
      localStorage.setItem("forge.mode", "Instant");
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (
        this: Worker,
        ...args: unknown[]
      ) {
        this.addEventListener("message", ({ data }) => {
          if (data?.transforms)
            Object.assign(window, { transforms: data.transforms });
        });
        return Reflect.apply(post, this, args);
      };
    });
    if (action === "fallback")
      await page.route("**/rust/image-" + hash + ".wasm", (r) => r.abort());
    await page.goto("/");
    await page.waitForSelector("html[data-drop-ready]", { state: "attached" });
    const input = await fixture();
    await page.getByTestId("file-input").setInputFiles({
      name: "corners.png",
      mimeType: "image/png",
      buffer: input,
    });
    await expect(page.getByTestId("file-dims")).toHaveText("320×200");
    const field = page.getByTestId("command");
    await field.fill(command);
    await field.press("Enter");
    await expect(page.getByTestId("job")).toHaveAttribute(
      "data-phase",
      "completed",
    );
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByTestId("assistant-download").click(),
    ]);
    const bytes = await readFile(await download.path());
    const target = sharp(input);
    if (action === "flip") target.flip();
    else if (action === "flop") target.flop();
    else if (action === "crop")
      target.extract({ left: 80, top: 50, width: 160, height: 100 });
    else target.rotate(90);
    const expected = await target.raw().toBuffer({ resolveWithObject: true });
    const result = await sharp(bytes)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect((await sharp(bytes).metadata()).format).toBe("png");
    expect(result.info.width).toBe(expected.info.width);
    expect(result.info.height).toBe(expected.info.height);
    expect(result.data.equals(expected.data)).toBe(true);
    expect(
      await page.evaluate(() => Reflect.get(window, "transforms")),
    ).toEqual(
      action === "fallback" ? { rust: 0, canvas: 1 } : { rust: 1, canvas: 0 },
    );
  });
}
