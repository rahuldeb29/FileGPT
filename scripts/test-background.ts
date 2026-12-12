import { cutout } from "../mcp/background";
import sharp from "sharp";
import assert from "node:assert/strict";
async function test() {
  const svg =
    '<svg width="600" height="500" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="500" fill="#eee"/><rect x="190" y="135" width="210" height="275" fill="#183765" rx="48"/><rect x="235" y="55" width="120" height="100" fill="#292829" rx="16"/><circle cx="295" cy="278" r="60" fill="#ff642f"/></svg>';
  const inputs = await Promise.all(
    (["jpeg", "png", "webp"] as const).map(async (kind) => ({
      kind,
      name: "bottle." + kind,
      bytes: await sharp(Buffer.from(svg)).toFormat(kind).toBuffer(),
    })),
  );
  const outputs = await cutout(inputs, {
    edge: "1",
    resolution: "0",
    background: "transparent",
  });
  for (const out of outputs) {
    const img = sharp(out.bytes);
    const data = await img.ensureAlpha().raw().toBuffer();
    assert.equal(data.length, 600 * 500 * 4);
    assert.ok(data[3] < 30 && data[(250 * 600 + 300) * 4 + 3] > 220);
    console.log(out.name, "transparent corners, opaque subject");
  }
}
void test();
