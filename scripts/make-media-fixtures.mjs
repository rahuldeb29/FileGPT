import { execFileSync } from "node:child_process";
import { mkdirSync, existsSync } from "node:fs";
const dir = "tests/fixtures/docs";
mkdirSync(dir, { recursive: true });
const tone = ["-f", "lavfi", "-i", "sine=frequency=440"];
for (const [name, args] of [
  [
    "video.mp4",
    [
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=320x180:rate=15",
      ...tone,
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
    ],
  ],
  ["audio.wav", tone],
]) {
  const path = dir + "/forge-" + name;
  if (!existsSync(path))
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-n",
      ...args,
      "-t",
      "2",
      path,
    ]);
}
