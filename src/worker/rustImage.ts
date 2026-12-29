import { hash } from "./rust-image.json";

type Kernel = {
  memory: WebAssembly.Memory;
  abi_version(): number;
  preflight(w: number, h: number, dw: number, dh: number): number;
  prepare(
    w: number,
    h: number,
    x: number,
    y: number,
    cw: number,
    ch: number,
    dw: number,
    dh: number,
    filter: number,
    flags: number,
    matte: number,
  ): number;
  input_ptr(): number;
  execute(): number;
  output_ptr(): number;
  retained_bytes(): number;
};

const MiB = 1024 * 1024;
let cached: Promise<Kernel> | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
// A codec can await its own lazy module while holding a view into this heap.
// Never prepare or grow that heap until the caller releases the view.
const leased = new WeakSet<Kernel>();

async function load(): Promise<Kernel> {
  const response = await fetch("/rust/image-" + hash + ".wasm", {
    credentials: "same-origin",
  });
  if (!response.ok) throw Error("Image module unavailable");
  const { instance } = await WebAssembly.instantiateStreaming(response);
  const api = instance.exports as unknown as Kernel;
  if (api.abi_version() !== 1) throw Error("Image ABI mismatch");
  return api;
}

type Crop = { left: number; top: number; width: number; height: number };
type Flip = "none" | "horizontal" | "vertical";

// Crop selections refer to the rotated preview. Map the rectangle back
// through the turns and optional flip before sending source coordinates.
export function sourceRegion(
  w: number,
  h: number,
  rotate: number,
  flip: Flip,
  crop?: Crop,
) {
  const turns = rotate / 90;
  if (!Number.isInteger(turns) || turns < 0 || turns > 3)
    throw RangeError("Expected 0, 90, 180 or 270 degrees.");
  let width = turns % 2 ? h : w;
  let height = turns % 2 ? w : h;
  let rect = crop ?? { left: 0, top: 0, width, height };
  for (let i = 0; i < turns; i++) {
    rect = {
      left: rect.top,
      top: width - rect.left - rect.width,
      width: rect.height,
      height: rect.width,
    };
    [width, height] = [height, width];
  }
  const left = flip === "horizontal" ? w - rect.left - rect.width : rect.left;
  const top = flip === "vertical" ? h - rect.top - rect.height : rect.top;
  // A vertical flip is a horizontal mirror followed by a half turn.
  const flags =
    ((turns + (flip === "vertical" ? 2 : 0)) % 4) | (flip === "none" ? 0 : 4);
  return { ...rect, left, top, flags };
}

export function transformRust(
  source: ImageBitmap,
  rotate: number,
  flip: Flip,
  crop?: Crop,
) {
  const area = sourceRegion(source.width, source.height, rotate, flip, crop);
  return processPixels(source, area, area.width, area.height, undefined);
}

export function resizeRust(
  source: ImageBitmap,
  width: number,
  height: number,
  background?: string,
) {
  const area = sourceRegion(source.width, source.height, 0, "none");
  return processPixels(source, area, width, height, background);
}

// Bound the Canvas surface and each temporary readback to ~1 MiB. Integer
// source coordinates avoid resampling at strip boundaries. A crop never
// needs to send the rest of the decoded bitmap across the WASM boundary.
function readPixels(source: ImageBitmap, area: Crop, input: Uint8Array) {
  const { width, height, left, top } = area;
  const rows = Math.min(height, Math.floor(262144 / width));
  const canvas = new OffscreenCanvas(width, rows);
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw Error("Canvas unavailable");
    ctx.globalCompositeOperation = "copy";
    for (let y = 0; y < height; y += rows) {
      const h = Math.min(rows, height - y);
      ctx.drawImage(source, left, top + y, width, h, 0, 0, width, h);
      input.set(ctx.getImageData(0, 0, width, h).data, 4 * y * width);
    }
  } finally {
    canvas.width = 0;
  }
}

async function processPixels(
  source: ImageBitmap,
  area: Crop & { flags: number },
  width: number,
  height: number,
  background: string | undefined,
) {
  const w = area.width,
    h = area.height;
  if (
    typeof WebAssembly === "undefined" ||
    ![area.left, area.top, w, h, width, height].every(Number.isSafeInteger) ||
    area.left < 0 ||
    area.top < 0 ||
    w <= 0 ||
    h <= 0 ||
    area.left + w > source.width ||
    area.top + h > source.height ||
    Math.max(w, h, width, height) > 16384 ||
    Math.max(w, width) * Math.max(h, height) > 8_000_000
  )
    return;
  const cold = !cached;
  const start = performance.now();
  try {
    const api = await (cached ??= load());
    if (leased.has(api)) return;
    const loaded = performance.now();
    if (api.preflight(w, h, width, height)) return;
    const matte = background
      ? Number.parseInt(background.slice(1), 16)
      : 0x1000000;
    if (
      api.prepare(
        w,
        h,
        0,
        0,
        area.width,
        area.height,
        width,
        height,
        3,
        area.flags,
        matte,
      )
    ) {
      cached = undefined;
      return;
    }
    const copiedIn = 4 * w * h;
    readPixels(
      source,
      area,
      new Uint8Array(api.memory.buffer, api.input_ptr(), copiedIn),
    );
    const before = performance.now();
    if (api.execute()) throw Error("Image processing failed");
    const after = performance.now();
    // Reacquire after convolution, which can grow the heap.
    const data = new Uint8ClampedArray(
      api.memory.buffer,
      api.output_ptr(),
      width * height * 4,
    );
    const image =
      area.flags & 1
        ? new ImageData(data, height, width)
        : new ImageData(data, width, height);
    const linear = api.memory.buffer.byteLength;
    // Dropping a large instance for each frame caused several WASM heaps
    // to coexist until GC. Allow short bursts, then release the reference.
    clearTimeout(expiry);
    const recycle = linear > 64 * MiB;
    if (recycle) cached = undefined;
    else if (linear > 16 * MiB)
      expiry = setTimeout(() => {
        cached = undefined;
      }, 2000);
    leased.add(api);
    let active = true;
    return {
      image,
      release() {
        if (active) leased.delete(api);
        active = false;
      },
      metrics: {
        cold,
        loadMs: loaded - start,
        computeMs: after - before,
        copiedIn,
        copiedOut: 0,
        linear,
        scratch: api.retained_bytes(),
        cachedLinear: recycle ? 0 : linear,
      },
    };
  } catch {
    clearTimeout(expiry);
    // No input ownership was transferred to the module. The original bitmap
    // is still valid for the standard high-quality Canvas path.
    cached = undefined;
    return;
  }
}
