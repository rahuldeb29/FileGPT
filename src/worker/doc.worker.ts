/**
 * Document worker: runs registry document operations (PDF, Office, archives, data, image
 * utilities) off the main thread. Image capabilities the engines need come from the browser
 * here: createImageBitmap + OffscreenCanvas for pixels, the jSquash MozJPEG encoder for JPEG.
 */
import { toJobError } from "@/core/contracts/job";
import { measureCompressLevel, runDocOp, type Platform } from "@/engines/run";
import type { DocWorkerRequest, DocWorkerResponse } from "@/lib/docProtocol";
import { encode } from "./codecs";

interface Scope {
  postMessage(message: DocWorkerResponse, transfer?: Transferable[]): void;
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<DocWorkerRequest>) => void,
  ): void;
}
const scope = self as unknown as Scope;

const MIME = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} as const;

async function bitmap(bytes: Uint8Array, mime: string): Promise<ImageBitmap> {
  return createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
}

function pixels(
  source: CanvasImageSource,
  w: number,
  h: number,
  background?: string,
): ImageData {
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(source, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

import { browserQpdf } from "@/lib/browserSecurity";
const platform: Platform = {
  qpdf: browserQpdf(new AbortController().signal),
  async toPng(bytes, mime) {
    const bmp = await bitmap(bytes, mime);
    const canvas = new OffscreenCanvas(bmp.width, bmp.height);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0);
    bmp.close();
    return new Uint8Array(
      await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer(),
    );
  },
  async recodeJpeg(bytes, quality, maxDim, raw) {
    let bmp: ImageBitmap;
    try {
      if (raw) {
        const data = new ImageData(raw.width, raw.height);
        for (
          let i = 0, j = 0;
          i < data.data.length;
          i += 4, j += raw.channels
        ) {
          data.data[i] = bytes[j];
          data.data[i + 1] = bytes[j + (raw.channels === 3 ? 1 : 0)];
          data.data[i + 2] = bytes[j + raw.channels - 1];
          data.data[i + 3] = 255;
        }
        bmp = await createImageBitmap(data);
      } else bmp = await bitmap(bytes, "image/jpeg");
    } catch {
      return null; // a JPEG variant the browser can't decode: leave that image as it is
    }
    const scale = maxDim
      ? Math.min(1, maxDim / Math.max(bmp.width, bmp.height))
      : 1;
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const data = pixels(bmp, w, h, "#ffffff");
    bmp.close();
    return {
      bytes: new Uint8Array(await encode(data, "jpeg", { quality })),
      width: w,
      height: h,
    };
  },
  async optimisePng(bytes, maxDim) {
    let bmp: ImageBitmap;
    try {
      bmp = await bitmap(bytes, "image/png");
    } catch {
      return null;
    }
    const scale = maxDim
      ? Math.min(1, maxDim / Math.max(bmp.width, bmp.height))
      : 1;
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const data = pixels(bmp, w, h); // no background: transparency is kept
    bmp.close();
    return {
      bytes: new Uint8Array(await encode(data, "png", { optimise: true })),
      width: w,
      height: h,
    };
  },
  async transformImage(bytes, kind, rotate, flip, crop) {
    const bmp = await bitmap(bytes, MIME[kind]);
    const quarter = rotate === 90 || rotate === 270;
    const w = quarter ? bmp.height : bmp.width;
    const h = quarter ? bmp.width : bmp.height;
    if (
      crop &&
      (crop.left + crop.width > w ||
        crop.top + crop.height > h ||
        crop.width * crop.height > 40000000)
    ) {
      bmp.close();
      throw Error("Crop must fit within the image.");
    }
    const canvas = new OffscreenCanvas(crop?.width ?? w, crop?.height ?? h);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.translate(w / 2 - (crop?.left ?? 0), h / 2 - (crop?.top ?? 0));
    ctx.rotate((rotate * Math.PI) / 180);
    ctx.scale(flip === "horizontal" ? -1 : 1, flip === "vertical" ? -1 : 1);
    ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    bmp.close();
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const out = await encode(
      data,
      kind,
      kind === "png"
        ? { optimise: true }
        : kind === "webp"
          ? { quality: 90 }
          : { quality: 92 },
    );
    return new Uint8Array(out);
  },
};

scope.addEventListener("message", (event) => {
  const msg = event.data;
  if (msg?.type === "estimate") {
    void (async () => {
      // Real trial runs, one per level, reported as each finishes.
      for (let index = 0; index < msg.levels.length; index++) {
        const r = await measureCompressLevel(
          msg.kind,
          msg.input,
          msg.levels[index]!,
          platform,
        );
        scope.postMessage({ type: "level", id: msg.id, index, ...r });
      }
      scope.postMessage({ type: "estimated", id: msg.id });
    })().catch((err: unknown) =>
      scope.postMessage({ type: "error", id: msg.id, error: toJobError(err) }),
    );
    return;
  }
  if (msg?.type !== "run") return;
  const { id } = msg;
  runDocOp(msg.op, msg.inputs, msg.params, platform, (fraction, message) =>
    scope.postMessage({ type: "progress", id, fraction, message }),
  )
    .then((result) =>
      scope.postMessage(
        { type: "result", id, result },
        result.outputs.map((o) => o.bytes.buffer as ArrayBuffer),
      ),
    )
    .catch((err: unknown) =>
      scope.postMessage({ type: "error", id, error: toJobError(err) }),
    );
});
