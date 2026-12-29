/**
 * Document worker: runs registry document operations (PDF, Office, archives, data, image
 * utilities) off the main thread. Image capabilities the engines need come from the browser
 * here: createImageBitmap + OffscreenCanvas for pixels, the jSquash MozJPEG encoder for JPEG.
 */
import { toJobError } from "@/core/contracts/job";
import { measureCompressLevel, runDocOp, type Platform } from "@/engines/run";
import type { DocWorkerRequest, DocWorkerResponse } from "@/lib/docProtocol";
import {
  extrapolateFromTiles,
  mosaicSquares,
  sampleCell,
  SAMPLE_SIDE,
} from "@/core/compress/estimate";
import { encode } from "./codecs";
import { sameBytes } from "@/engines/mediaBytes";
import { ENCODERS, encodeShared } from "./encodePool";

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
  try {
    return ctx.getImageData(0, 0, w, h);
  } finally {
    canvas.width = 0;
  }
}

import { browserQpdf } from "@/lib/browserSecurity";
// Different trials may produce fresh views of identical embedded media.
interface Entry {
  /** Worker-local, immutable bytes. Do not pin an entire PDF for a small view. */
  source: Uint8Array;
  format: string;
  bmp: ImageBitmap;
  results: Map<string, Uint8Array>;
  /** A part of the picture that stands for the whole. Null = the picture is small. */
  sample?: OffscreenCanvas | null;
  /** Sizes already predicted from that part, so a repeated request doesn't sample again. */
  sizes: Map<string, number>;
  cost: number;
}
const media: Entry[] = [];
/** Decoded pictures kept between attempts. Phones keep fewer than desktops. */
const BUDGET =
  ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 2) >= 4
    ? 192 * 1024 * 1024
    : 64 * 1024 * 1024;
type Raw = Parameters<Platform["recodeJpeg"]>[3];
/** The decoded picture, from memory when it was decoded before. Null = can't be decoded. */
async function decoded(
  bytes: Uint8Array,
  quality: number | null,
  raw: Raw,
): Promise<Entry | null> {
  const format = raw ? JSON.stringify(raw) : quality === null ? "png" : "jpeg";
  let entry = media.find((m) => m.format === format && sameBytes(m.source, bytes));
  if (!entry) {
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
      } else bmp = await bitmap(bytes, "image/" + format);
    } catch {
      return null;
    }
    entry = {
      source: bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice(),
      format,
      bmp,
      results: new Map(),
      sizes: new Map(),
      cost: bytes.length + 4 * bmp.width * bmp.height,
    };
  } else media.splice(media.indexOf(entry), 1);
  media.push(entry);
  return entry;
}
function sizeAt(bmp: ImageBitmap, maxDim: number | null) {
  const scale = maxDim
    ? Math.min(1, maxDim / Math.max(bmp.width, bmp.height))
    : 1;
  const width = Math.max(1, Math.round(bmp.width * scale));
  const height = Math.max(1, Math.round(bmp.height * scale));
  return { width, height };
}
function trimMedia() {
  let size = media.reduce((sum, m) => sum + m.cost, 0);
  // The picture in use stays, however large it is, or every attempt would decode it again.
  while (media.length > 1 && (size > BUDGET || media.length > 24)) {
    const old = media.shift()!;
    old.bmp.close();
    if (old.sample) old.sample.width = 0;
    size -= old.cost;
  }
}

// trimMedia deliberately preserves the active picture, even above budget.
// A small compressed source can still leave a very large decoded bitmap.
function overMediaBudget() {
  return media.reduce((n, entry) => n + entry.cost, 0) > BUDGET;
}

/** Measured size of an empty JPEG from the same encoder: headers and tables. */
const JPEG_OVERHEAD = 620;
/** Squares from all over the picture, side by side. Null = small enough to use whole. */
function sampleOf(entry: Entry, budget: number): OffscreenCanvas | null {
  if (entry.sample !== undefined) return entry.sample;
  const { bmp } = entry;
  const plan = mosaicSquares(bmp.width, bmp.height, budget, SAMPLE_SIDE);
  if (!plan) return (entry.sample = null);
  const side = SAMPLE_SIDE;
  const canvas = new OffscreenCanvas(plan.width, plan.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  for (const { from, to } of plan.squares)
    ctx.drawImage(bmp, ...from, side, side, ...to, side, side);
  entry.cost += 4 * plan.width * plan.height;
  return (entry.sample = canvas);
}
/** The sample at another scale, with every square still on whole codec blocks. */
function sampleAt(sample: OffscreenCanvas, scale: number): ImageData {
  const cell = sampleCell(scale);
  if (!cell || cell.from === SAMPLE_SIDE)
    return pixels(
      sample,
      Math.max(1, Math.round(sample.width * scale)),
      Math.max(1, Math.round(sample.height * scale)),
      "#ffffff",
    );
  const { from, to } = cell;
  const across = sample.width / SAMPLE_SIDE,
    down = sample.height / SAMPLE_SIDE,
    inset = Math.floor((SAMPLE_SIDE - from) / 2);
  const trimmed = new OffscreenCanvas(across * from, down * from);
  const ctx = trimmed.getContext("2d", { willReadFrequently: true })!;
  for (let j = 0; j < down; j++)
    for (let i = 0; i < across; i++)
      ctx.drawImage(
        sample,
        i * SAMPLE_SIDE + inset,
        j * SAMPLE_SIDE + inset,
        from,
        from,
        i * from,
        j * from,
        from,
        from,
      );
  try {
    return pixels(trimmed, across * to, down * to, "#ffffff");
  } finally {
    trimmed.width = 0;
  }
}
async function sampleJpeg(
  bytes: Uint8Array,
  quality: number,
  maxDim: number | null,
  raw: Raw,
  budget: number,
): Promise<number | null> {
  const entry = await decoded(bytes, quality, raw);
  if (!entry) return null;
  const { bmp } = entry;
  const { width, height } = sizeAt(bmp, maxDim);
  // Every level looks at the same squares, so their sizes can be compared.
  const sample = sampleOf(entry, budget);
  if (!sample)
    return (await recode(bytes, quality, maxDim, raw, true))!.bytes.length;
  const key = [width, height, quality, budget].join("/");
  const seen = entry.sizes.get(key);
  if (seen !== undefined) return seen;
  const part = sampleAt(sample, width / bmp.width);
  const encoded = await encodeShared(part, "jpeg", {
    quality,
    sequential: true,
  });
  trimMedia();
  const size = extrapolateFromTiles(
    encoded.byteLength,
    part.width * part.height,
    width * height,
    JPEG_OVERHEAD,
  );
  entry.sizes.set(key, size);
  return size;
}

async function recode(
  bytes: Uint8Array,
  quality: number | null,
  maxDim: number | null,
  raw?: Raw,
  sequential = false,
) {
  const entry = await decoded(bytes, quality, raw);
  if (!entry) return null;
  const { bmp } = entry;
  const { width, height } = sizeAt(bmp, maxDim);
  const key = [width, height, quality, sequential].join("/");
  try {
    let output = entry.results.get(key);
    if (!output) {
      const data = pixels(
        bmp,
        width,
        height,
        quality === null ? undefined : "#ffffff",
      );
      output = new Uint8Array(
        await encodeShared(data, quality === null ? "png" : "jpeg", {
          quality: quality ?? undefined,
          optimise: true,
          sequential,
        }),
      );
      entry.results.set(key, output);
      entry.cost += output.length;
    }
    return { bytes: output, width, height };
  } finally {
    trimMedia();
  }
}
const platform: Platform = {
  retainOfficeOutput: true,
  parallel: ENCODERS,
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
  recodeJpeg: recode,
  sampleJpeg,
  async readPixels(bytes) {
    const entry = await decoded(bytes, 100, undefined);
    if (!entry) return null;
    const { width, height } = entry.bmp;
    const { data } = pixels(entry.bmp, width, height, "#ffffff");
    trimMedia();
    return { width, height, channels: 4, data };
  },
  optimisePng: (bytes, maxDim) => recode(bytes, null, maxDim),
  transformImage: imageTransform(),
};

function imageTransform(counts?: {
  rust: number;
  canvas: number;
}): Platform["transformImage"] {
  return async (bytes, kind, rotate, flip, crop) => {
    const bmp = await bitmap(bytes, MIME[kind]);
    let data: ImageData;
    let release: (() => void) | undefined;
    try {
      const quarter = rotate === 90 || rotate === 270;
      const w = quarter ? bmp.height : bmp.width;
      const h = quarter ? bmp.width : bmp.height;
      if (
        crop &&
        (crop.left + crop.width > w ||
          crop.top + crop.height > h ||
          crop.width * crop.height > 40000000)
      ) {
        throw Error("Crop must fit within the image.");
      }
      const rust = counts
        ? await import("./rustImage")
            .then((m) => m.transformRust(bmp, rotate, flip, crop))
            .catch(() => undefined)
        : undefined;
      if (counts) counts[rust ? "rust" : "canvas"]++;
      if (rust) {
        data = rust.image;
        release = rust.release;
      } else {
        const canvas = new OffscreenCanvas(crop?.width ?? w, crop?.height ?? h);
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        ctx.translate(w / 2 - (crop?.left ?? 0), h / 2 - (crop?.top ?? 0));
        ctx.rotate((rotate * Math.PI) / 180);
        ctx.scale(flip === "horizontal" ? -1 : 1, flip === "vertical" ? -1 : 1);
        ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
        data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      }
    } finally {
      bmp.close();
    }
    try {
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
    } finally {
      release?.();
    }
  };
}

const compression = () => import("./rustCompression").catch(() => undefined);
const officeTrial: Platform = {
  ...platform,
  openOfficeZip: async (bytes) => (await compression())?.inflateZip(bytes, "package"),
};

let lastInput: Uint8Array | undefined;
function reuse<T extends { bytes: Uint8Array }>(input: T): T {
  if (!lastInput || !sameBytes(lastInput, input.bytes)) lastInput = input.bytes;
  return { ...input, bytes: lastInput };
}
scope.addEventListener("message", (event) => {
  const msg = event.data;
  if (msg?.type === "estimate") {
    void (async () => {
      // Real trial runs, one per level, reported as each finishes.
      for (let index = 0; index < msg.levels.length; index++) {
        const r = await measureCompressLevel(
          msg.kind,
          reuse(msg.input),
          msg.levels[index]!,
          msg.zipTrial ? officeTrial : platform,
        );
        scope.postMessage({ type: "level", id: msg.id, index, ...r });
      }
      scope.postMessage({ type: "estimated", id: msg.id, retire: overMediaBudget() });
    })().catch((err: unknown) =>
      scope.postMessage({ type: "error", id: msg.id, error: toJobError(err) }),
    );
    return;
  }
  if (msg?.type !== "run") return;
  const { id } = msg;
  const transforms =
    msg.imageTrial && (msg.op === "image-crop" || msg.op === "image-rotate")
      ? { rust: 0, canvas: 0 }
      : undefined;
  let runtime = platform;
  if (transforms) {
    runtime = { ...platform, transformImage: imageTransform(transforms) };
  } else if ((msg.gzipTrial || msg.zipTrial) && msg.op === "archive-extract") {
    runtime = {
      ...platform,
      inflateGzip: async (bytes) => (await compression())?.inflateGzip(bytes),
      inflateZip: async (bytes) => (await compression())?.inflateZip(bytes),
    };
  } else if (msg.zipTrial && /^(pptx|docx|xlsx)-compress$/.test(msg.op)) {
    runtime = officeTrial;
  }
  runDocOp(
    msg.op,
    /^(pdf|docx|xlsx|pptx)-compress$/.test(msg.op)
      ? msg.inputs.map(reuse)
      : msg.inputs,
    msg.params,
    runtime,
    (fraction, message) =>
      scope.postMessage({ type: "progress", id, fraction, message }),
  )
    .then((result) =>
      scope.postMessage(
        { type: "result", id, result, retire: overMediaBudget(), ...(transforms ? { transforms } : {}) },
        result.outputs.map((o) => o.bytes.buffer as ArrayBuffer),
      ),
    )
    .catch((err: unknown) =>
      scope.postMessage({ type: "error", id, error: toJobError(err) }),
    );
});
