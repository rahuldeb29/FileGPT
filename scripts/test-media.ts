import { media } from "../mcp/media";
import { audioSettings, videoSettings } from "@/core/docs/media";
import { fixture } from "../tests/unit/engines-helpers";
import { sniffUniversal } from "@/core/docs/kinds";
import assert from "node:assert/strict";
async function test() {
  for (const format of [
    "mp4",
    "mov",
    "webm",
    "mp3",
    "wav",
    "aac",
    "flac",
    "m4a",
    "ogg",
  ]) {
    const video = ["mp4", "mov", "webm"].includes(format);
    const input = fixture(video ? "forge-video.mp4" : "forge-audio.wav");
    const params = video
      ? videoSettings.parse({
          format,
          targetKB: format === "mp4" ? 55 : undefined,
        })
      : audioSettings.parse({ format });
    const bytes = await media(input.bytes, params);
    assert.equal(sniffUniversal(bytes, "result." + format), format);
    if (format === "mp4") assert.ok(bytes.length <= 55 * 1024);
    console.log(format, bytes.length);
  }
}
void test();
