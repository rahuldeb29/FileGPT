import { z } from "zod";
export const videoSettings = z.strictObject({
  format: z.enum(["mp4", "webm", "mov"]).default("mp4"),
  quality: z.enum(["high", "balanced", "small"]).default("balanced"),
  resolution: z.enum(["source", "1080", "720", "480", "360"]).default("720"),
  bitrate: z.number().int().min(64).max(20000).optional(),
  targetKB: z.number().int().min(10).max(100000).optional(),
});
export const audioSettings = z.strictObject({
  format: z.enum(["mp3", "wav", "aac", "flac", "ogg", "m4a"]).default("mp3"),
  sampleRate: z.enum(["44100", "48000", "22050"]).default("44100"),
  targetKB: z.number().int().min(10).max(100000).optional(),
  channels: z.enum(["1", "2"]).default("2"),
  bitrate: z.enum(["64", "96", "128", "192", "256"]).default("128"),
});
export type MediaSettings =
  z.output<typeof videoSettings> | z.output<typeof audioSettings>;
