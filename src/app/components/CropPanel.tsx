import { useEffect, useRef, useState } from "react";
type Box = {
  left: number;
  top: number;
  width: number;
  height: number;
  rotate: number;
};
export function CropPanel({
  file,
  values,
  change,
}: {
  file: File;
  values: Record<string, unknown>;
  change: (box: Box) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{
    x: number;
    y: number;
    box: Box;
    resize: boolean;
  } | null>(null);
  const [ratio, setRatio] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [error, setError] = useState("");
  const rotate = Number(values.rotate ?? 0);
  useEffect(() => {
    let live = true;
    void createImageBitmap(file)
      .then((img) => {
        try {
          if (!live || !canvas.current) return;
          if (img.width * img.height > 40000000) throw Error();
          const w = rotate % 180 ? img.height : img.width,
            h = rotate % 180 ? img.width : img.height;
          const scale = Math.min(1, 1200 / Math.max(w, h));
          const el = canvas.current;
          el.width = Math.round(w * scale);
          el.height = Math.round(h * scale);
          const ctx = el.getContext("2d")!;
          ctx.translate(el.width / 2, el.height / 2);
          ctx.rotate((rotate * Math.PI) / 180);
          ctx.drawImage(
            img,
            (-img.width * scale) / 2,
            (-img.height * scale) / 2,
            img.width * scale,
            img.height * scale,
          );
          setSize({ w, h });
        } finally {
          img.close();
        }
      })
      .catch(() => {
        if (live) setError("Unable to preview. Use a still image up to 40 MP.");
      });
    return () => {
      live = false;
    };
  }, [file, rotate]);
  const { w, h } = size;
  const box: Box = {
    left: Number(values.left ?? 0),
    top: Number(values.top ?? 0),
    width: Number(values.width ?? w),
    height: Number(values.height ?? h),
    rotate,
  };
  function fit(b: Box, r = ratio) {
    let width = Math.max(1, Math.min(w, Math.round(b.width)));
    let height = Math.max(1, Math.min(h, Math.round(b.height)));
    if (r) {
      width = Math.max(1, Math.min(width, Math.floor(h * r)));
      height = Math.max(1, Math.round(width / r));
    }
    change({
      ...b,
      width,
      height,
      left: Math.max(0, Math.min(w - width, Math.round(b.left))),
      top: Math.max(0, Math.min(h - height, Math.round(b.top))),
    });
  }
  return (
    <div className="grid gap-3">
      {error && <p role="alert">{error}</p>}
      <div className="relative mx-auto max-w-full overflow-hidden">
        <canvas ref={canvas} className="block max-h-[55vh] max-w-full" />
        {w > 0 && (
          <div
            className="absolute cursor-move touch-none border-2 border-white"
            style={{
              left: (box.left / w) * 100 + "%",
              top: (box.top / h) * 100 + "%",
              width: (box.width / w) * 100 + "%",
              height: (box.height / h) * 100 + "%",
              boxShadow: "0 0 0 2000px #0007",
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = {
                x: e.clientX,
                y: e.clientY,
                box,
                resize: e.target !== e.currentTarget,
              };
            }}
            onLostPointerCapture={() => (drag.current = null)}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              const rect = canvas.current!.getBoundingClientRect();
              const x = ((e.clientX - d.x) * w) / rect.width,
                y = ((e.clientY - d.y) * h) / rect.height;
              fit(
                d.resize
                  ? {
                      ...d.box,
                      width: d.box.width + x,
                      height: d.box.height + y,
                    }
                  : { ...d.box, left: d.box.left + x, top: d.box.top + y },
              );
            }}
          >
            <span className="absolute right-0 bottom-0 size-7 cursor-nwse-resize rounded-tl-xl bg-ember" />
          </div>
        )}
      </div>
      {w > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select
            className="rounded-lg border border-line bg-surface p-2"
            aria-label="Aspect ratio"
            value={ratio}
            onChange={(e) => {
              const r = Number(e.target.value);
              setRatio(r);
              fit({ ...box, width: w, height: h }, r);
            }}
          >
            <option value={0}>Freeform</option>
            <option value={1}>Square</option>
            <option value={4 / 3}>4:3</option>
            <option value={16 / 9}>16:9</option>
            <option value={9 / 16}>9:16</option>
          </select>
          <button
            type="button"
            className="rounded-lg border border-line p-2"
            onClick={() => {
              setRatio(0);
              change({
                left: 0,
                top: 0,
                width: h,
                height: w,
                rotate: (rotate + 90) % 360,
              });
            }}
          >
            Rotate 90°
          </button>
          {(["left", "top", "width", "height"] as const).map((k) => (
            <label key={k}>
              {k}{" "}
              <input
                type="number"
                className="w-20 rounded-lg border border-line p-2"
                value={box[k]}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  fit({
                    ...box,
                    [k]: n,
                    ...(k === "height" && ratio ? { width: n * ratio } : {}),
                  });
                }}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
