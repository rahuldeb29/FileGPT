// Imported directly by the Node adapter and compiled for a standalone module worker.
// This module intentionally has no runtime imports.
import type { MediaSettings } from "../core/docs/media";
export interface FFCore {
  FS: {
    writeFile(name: string, data: Uint8Array): void;
    readFile(name: string): Uint8Array;
    unlink(name: string): void;
  };
  exec(...args: string[]): number;
  ffprobe(...args: string[]): number;
  reset(): void;
  setTimeout(ms: number): void;
  setProgress(fn: (event: { progress: number }) => void): void;
}
export async function transcode(
  create: () => Promise<FFCore>,
  bytes: Uint8Array,
  p: MediaSettings,
  progress: (n: number) => void,
) {
  if (bytes.length > 100 * 1024 * 1024) throw Error("Limit input to 100 MiB.");
  const source = "input.bin",
    dest = "result." + p.format;

  let hasAudio = false;
  function clean(core: FFCore, ...paths: string[]) {
    for (const path of paths) {
      try {
        core.FS.unlink(path);
      } catch {
        // A failed probe or encode may never have created the file.
      }
    }
  }
  async function probe(file: string, input: Uint8Array) {
    const core = await create();
    try {
      core.FS.writeFile(file, input);

      if (
        core.ffprobe(
          "-v",
          "error",
          "-protocol_whitelist",
          "file",
          "-show_entries",
          "format=duration:stream=width,height,codec_type",
          "-of",
          "json",
          "-o",
          "info",
          file,
        ) > 0
      )
        throw Error("Cannot inspect this media.");
      const meta = JSON.parse(
        new TextDecoder().decode(core.FS.readFile("info")),
      ) as {
        format: { duration: string };
        streams: { width?: number; height?: number; codec_type: string }[];
      };
      const duration = Number(meta.format.duration);
      if (!(duration > 0 && duration <= 3600))
        throw Error("Use media up to one hour with a known duration.");
      const stream = meta.streams.find(
        (s) => s.codec_type === ("channels" in p ? "audio" : "video"),
      );
      if (file === source)
        hasAudio = meta.streams.some((s) => s.codec_type === "audio");
      if (!stream) throw Error("The selected stream is absent.");
      if ((stream.width ?? 0) * (stream.height ?? 0) > 9000000)
        throw Error("Video exceeds 9 megapixels per frame.");
      return duration;
    } finally {
      clean(core, file, "info");
    }
  }
  const duration = await probe(source, bytes);
  const base = [
    "-v",
    "error",
    "-xerror",
    "-protocol_whitelist",
    "file",
    "-threads",
    "1",
    "-i",
    source,
    "-map_metadata",
    "-1",
    "-sn",
    "-dn",
  ];
  const audio = "channels" in p;
  const budget = (p.targetKB ?? 0) * 1024;
  if (audio && budget && ["flac", "wav"].includes(p.format))
    throw Error("Choose MP3, AAC, M4A or OGG for a maximum size.");
  const args: string[] = [];
  if ("channels" in p) {
    const codec = {
      mp3: "libmp3lame",
      wav: "pcm_s16le",
      aac: "aac",
      flac: "flac",
      ogg: "libvorbis",
      m4a: "aac",
    }[p.format];
    args.push(
      "-map",
      "0:a:0",
      "-vn",
      "-ar",
      p.sampleRate,
      "-ac",
      p.channels,
      "-c:a",
      codec,
    );
    if (!budget && !["flac", "wav"].includes(p.format))
      args.push("-b:a", p.bitrate + "k");
  } else {
    const web = p.format === "webm";
    const h = p.resolution === "source" ? "ih" : p.resolution;
    const filter = "scale=-2:trunc(min(ih\\," + h + ")/2)*2";
    args.push(
      "-map",
      "0:v:0",
      "-map",
      "0:a:0?",
      "-vf",
      filter,
      "-pix_fmt",
      "yuv420p",
      "-c:v",
      web ? "libvpx" : "libx264",
      "-threads",
      "1",
      "-c:a",
      web ? "libopus" : "aac",
      "-b:a",
      "96k",
    );
    args.push(
      ...(web
        ? ["-deadline", "realtime", "-cpu-used", "6"]
        : ["-preset", "veryfast"]),
    );

    if (!budget && !p.bitrate)
      args.push(
        "-crf",
        String(
          { high: 19, balanced: 25, small: 31 }[p.quality] + (web ? 6 : 0),
        ),
        ...(web ? ["-b:v", "0"] : []),
      );
  }
  const allowance = audio || !hasAudio ? 0 : 96;
  const maxRate = audio ? 256 : 20000;
  let rate = budget
    ? Math.min(
        maxRate,
        Math.floor((budget * 8 * 0.95) / duration / 1000) - allowance,
      )
    : audio
      ? 0
      : (p.bitrate ?? 0);
  let smallest = Infinity;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (budget && rate < 32) break;
    const core = await create();
    let data: Uint8Array;
    try {
      core.FS.writeFile(source, bytes);
      core.reset();
      core.setTimeout(300000);
      core.setProgress(({ progress: f }) => {
        if (Number.isFinite(f))
          progress(
            Math.min(0.99, (attempt + Math.max(0, f)) / (budget ? 3 : 1)),
          );
      });
      if (
        core.exec(
          ...base,
          ...args,
          ...(rate ? [audio ? "-b:a" : "-b:v", rate + "k"] : []),
          "-fs",
          "125829120",
          dest,
        ) !== 0
      )
        throw Error(
          "Unable to encode this codec or media. Try another format.",
        );
      data = core.FS.readFile(dest);
    } finally {
      clean(core, source, dest);
    }
    if (!data.length || data.length >= 125000000)
      throw Error("Output is too large.");
    if (!budget || data.length <= budget) {
      const actual = await probe(dest, data);
      if (Math.abs(actual - duration) > Math.max(0.35, duration * 0.02))
        throw Error("The output duration changed unexpectedly.");
      return data;
    }
    smallest = Math.min(smallest, data.length);
    rate = Math.floor(((rate * budget) / data.length) * 0.85);
  }
  throw Error(
    (Number.isFinite(smallest)
      ? "Smallest trial was " + smallest.toLocaleString() + " bytes. "
      : "Target too small for this duration. ") +
      (audio
        ? "Raise the maximum or try mono audio."
        : "Raise the maximum or lower the resolution."),
  );
}
