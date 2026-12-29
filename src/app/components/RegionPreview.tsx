"use client";

import { useEffect, useRef } from "react";
import { previewTiles, type ImageSize } from "@/lib/previewTiles";

type Region = NonNullable<ReturnType<typeof previewTiles>>;

// Keep a single, contiguous surface for adjacent tiles. This also lets the
// browser sample both sides of a tile boundary at fractional zoom levels.
export function RegionPreview({
  url, label, testId, size, zoom, pan, onError,
}: {
  url: string;
  label: string;
  testId: string;
  size: ImageSize;
  zoom: number;
  pan: number[];
  onError: () => void;
}) {
  const surface = useRef<HTMLCanvasElement>(null);
  const update = useRef<(zoom: number, x: number, y: number) => void>(undefined);
  const [panX, panY] = pan;
  useEffect(() => {
    const canvas = surface.current!;
    const host = canvas.parentElement!;
    const controller = new AbortController();
    let view: Region | undefined, painted: Region | undefined;
    let factor = 1, x = 0, y = 0, frame = 0, busy = false;
    let source: Blob | undefined;
    function position(region: Region, target: Region) {
      canvas.style.left = target.left + region.x * target.scale + "px";
      canvas.style.top = target.top + region.y * target.scale + "px";
      canvas.style.width = region.w * target.scale + "px";
      canvas.style.height = region.h * target.scale + "px";
    }
    async function draw() {
      if (busy || !source) return;
      busy = true;
      try {
        // createImageBitmap cannot be interrupted. Drop obsolete results and
        // pick up only the newest view when the one outstanding crop finishes.
        while (view && !controller.signal.aborted && view.key !== painted?.key) {
          const target = view;
          const {x, y, w, h, resizeWidth, resizeHeight} = target;
          const bitmap = await createImageBitmap(source, x, y, w, h, {
            resizeWidth, resizeHeight, resizeQuality: "high",
          });
          try {
            if (controller.signal.aborted || view?.key !== target.key) continue;
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
            position(target, view);
            canvas.dataset.region = target.key;
            painted = target;
          } finally {
            bitmap.close();
          }
        }
      } catch {
        if (!controller.signal.aborted) onError();
      } finally {
        busy = false;
      }
    }
    function measure() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        view = previewTiles(size, { width: host.clientWidth, height: host.clientHeight },
          factor, x, y, devicePixelRatio);
        canvas.hidden = !view;
        if (painted && view) position(painted, view);
        void draw();
      });
    }
    update.current = (zoom, panX, panY) => {
      factor = zoom;
      x = panX;
      y = panY;
      measure();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    window.addEventListener("resize", measure);
    // The caller supplies only local object URLs. Retain compressed bytes
    // while zoomed, never a second full-resolution canvas.
    void fetch(url, { signal: controller.signal })
      .then((response) => response.blob())
      .then((blob) => {
        if (controller.signal.aborted) return;
        source = blob;
        void draw();
      })
      .catch(() => {
        if (!controller.signal.aborted) onError();
      });
    return () => {
      controller.abort();
      observer.disconnect();
      window.removeEventListener("resize", measure);
      cancelAnimationFrame(frame);
      update.current = undefined;
      canvas.width = canvas.height = 0;
    };
  }, [url, size, onError]);
  useEffect(() => { update.current?.(zoom, panX, panY); }, [zoom, panX, panY, url, size, onError]);
  return <canvas className="pointer-events-none absolute" role="img" aria-label={label} data-testid={testId} ref={surface} />;
}
