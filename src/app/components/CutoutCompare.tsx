import { useEffect, useState } from "react";
import { CompareSlider } from "./CompareSlider";
export function CutoutCompare({ file, after }: { file: File; after: string }) {
  const [before, setBefore] = useState("");
  const [zoom, setZoom] = useState(100);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const frame = requestAnimationFrame(() => setBefore(url));
    return () => {
      cancelAnimationFrame(frame);
      URL.revokeObjectURL(url);
    };
  }, [file]);
  return (
    <div>
      <label>
        Zoom {zoom}%{" "}
        <input
          className="align-middle"
          type="range"
          min="100"
          max="300"
          value={zoom}
          onChange={(e) => setZoom(+e.target.value)}
        />
      </label>
      <div className="max-h-[70vh] overflow-auto">
        <div style={{ width: zoom + "%" }}>
          {before && (
            <CompareSlider
              before={before}
              after={after}
              beforeLabel="Original image"
              afterLabel="Cutout"
            />
          )}
        </div>
      </div>
    </div>
  );
}
