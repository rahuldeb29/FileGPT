import { useMemo, useEffect, useRef, useState } from "react";
import { formatBytes } from "@/core/limits";
export function MediaPreview({
  file,
  video,
  rate,
}: {
  file: File;
  video: boolean;
  rate: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [seconds, setSeconds] = useState(0);
  const wave = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (video || !wave.current || file.size > 12000000) return;
    const canvas = wave.current,
      ctx = canvas.getContext("2d");
    if (!ctx || typeof OfflineAudioContext === "undefined") return;
    let live = true;
    const audio = new OfflineAudioContext(1, 1, 8000);
    void file
      .arrayBuffer()
      .then((b) => audio.decodeAudioData(b))
      .then((buffer) => {
        if (!live) return;
        const data = buffer.getChannelData(0);
        ctx.clearRect(0, 0, 800, 100);
        ctx.fillStyle = "#e65a18";
        for (let x = 0; x < 800; x += 2) {
          let peak = 0;
          for (
            let i = Math.floor((x * data.length) / 800);
            i < ((x + 2) * data.length) / 800;
            i++
          )
            peak = Math.max(peak, Math.abs(data[i]));
          ctx.fillRect(x, 50 - peak * 50, 1, Math.max(1, peak * 100));
        }
        canvas.hidden = false;
      })
      .catch(() => {});
    return () => {
      live = false;
      canvas.hidden = true;
    };
  }, [file, video]);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const media = host.current?.querySelector(
      "video,audio",
    ) as HTMLMediaElement | null;
    if (media) media.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file, video]);
  return (
    <div ref={host}>
      {video ? (
        <video
          controls
          preload="metadata"
          onLoadedMetadata={(e) => setSeconds(e.currentTarget.duration)}
          className="mx-auto max-h-80 w-full"
        />
      ) : (
        <>
          <canvas
            ref={wave}
            hidden
            width={800}
            height={100}
            className="w-full"
            aria-label="Audio waveform"
          />
          <audio
            onLoadedMetadata={(e) => setSeconds(e.currentTarget.duration)}
            controls
            preload="metadata"
            className="w-full"
          />
        </>
      )}
      {Number.isFinite(seconds) && seconds > 0 && (
        <p className="mt-2 text-xs text-muted">{seconds.toFixed(1)} seconds</p>
      )}
      {Number.isFinite(seconds) && seconds > 0 && rate > 0 && (
        <p className="mt-2 text-sm text-muted">
          Estimated {formatBytes((rate + (video ? 96 : 0)) * 125 * seconds)} at
          the selected bitrate{video ? " with a 96 kbps audio allowance" : ""}.
          Container overhead varies.
        </p>
      )}
    </div>
  );
}

export function MediaPair({
  original,
  result,
  video,
}: {
  original: File;
  result: { bytes: Uint8Array; name: string; mime: string };
  video: boolean;
}) {
  const host = useRef<HTMLDivElement>(null),
    [side, set] = useState(0);
  const file = useMemo(
    () =>
      new File([result.bytes.slice().buffer], result.name, {
        type: result.mime,
      }),
    [result],
  );
  const tracks = () =>
    Array.from(
      host.current?.querySelectorAll<HTMLMediaElement>("audio,video") ?? [],
    );
  function switchTrack(i: number) {
    const media = tracks(),
      from = media[side],
      to = media[i];
    if (!from || !to || from === to) return;
    const playing = !from.paused;
    from.pause();
    to.currentTime = Math.min(
      to.duration || from.currentTime,
      from.currentTime,
    );
    if (playing) void to.play().catch(() => {});
    set(i);
  }
  return (
    <div
      ref={host}
      className="grid gap-3 md:grid-cols-2"
      onPlayCapture={(e) => {
        const media = tracks();
        media.forEach((m, i) => {
          if (m !== e.target) m.pause();
          else set(i);
        });
      }}
    >
      {[original, file].map((f, i) => (
        <section key={i} className="min-w-0">
          <button
            type="button"
            className="mb-2 rounded-lg border border-line px-3 py-2 text-sm aria-pressed:border-ember"
            aria-pressed={side === i}
            onClick={() => switchTrack(i)}
          >
            {i ? "Result" : "Original"} · {formatBytes(f.size)}
          </button>
          <MediaPreview file={f} video={video} rate={0} />
        </section>
      ))}
      <p className="text-xs text-muted md:col-span-2">
        Select Original or Result to switch at the same playback time.
      </p>
    </div>
  );
}
