/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";
function useURL(file: File) {
  const [url, set] = useState("");
  useEffect(() => {
    const u = URL.createObjectURL(file);
    const frame = requestAnimationFrame(() => set(u));
    return () => {
      cancelAnimationFrame(frame);
      URL.revokeObjectURL(u);
    };
  }, [file]);
  return url;
}
function Thumb({ file }: { file: File }) {
  const url = useURL(file);
  return url ? (
    <img className="size-14 object-contain" alt={file.name} src={url} />
  ) : null;
}
type Item = { id: string; file: File };
export function ImageStage({
  items,
  after,
  replace,
  disabled,
}: {
  items: readonly Item[];
  after?: string[];
  replace?: (id: string, file: File) => void;
  disabled?: boolean;
}) {
  const [index, setIndex] = useState(0),
    i = Math.min(index, items.length - 1),
    item = items[i];
  return (
    <div>
      <Stage
        key={item.id + (after?.[i] ?? "")}
        file={item.file}
        after={after?.[i]}
      />
      <div className="flex flex-wrap items-center gap-2 pt-3">
        {items.map((f, n) => (
          <button
            key={f.id}
            type="button"
            className={
              "rounded-lg border p-1 " +
              (n === i ? "border-ember" : "border-line")
            }
            onClick={() => setIndex(n)}
          >
            <Thumb file={f.file} />
          </button>
        ))}
        {replace && !disabled && (
          <label className="cursor-pointer rounded-lg border border-line p-2 text-sm">
            Change image
            <input
              type="file"
              className="sr-only"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) replace(item.id, f);
              }}
            />
          </label>
        )}
      </div>
    </div>
  );
}

import { CompareSlider } from "./CompareSlider";
function Stage({ file, after }: { file: File; after?: string }) {
  const url = useURL(file);
  return url ? (
    <CompareSlider
      before={url}
      after={after}
      start={after ? "After" : "Before"}
      beforeLabel="Original image"
      afterLabel="Cutout"
      info={Math.ceil(file.size / 1024) + " KB original"}
    />
  ) : null;
}
