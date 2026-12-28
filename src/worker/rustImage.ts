import { hash } from "./rust-image.json";
import { render } from "./codecs";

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

// One worker owns one instance. The lease begins AFTER the last await.
// No caller can interleave a prepare or detach a view during this block.
export async function resizeRust(
  source: ImageBitmap,
  width: number,
  height: number,
  background?: string,
) {
  const w = source.width,
    h = source.height;
  if (
    typeof WebAssembly === "undefined" ||
    Math.max(w, h, width, height) > 16384 ||
    Math.max(w, width) * Math.max(h, height) > 8_000_000
  )
    return;
  const cold = !cached;
  const start = performance.now();
  try {
    const api = await (cached ??= load());
    const loaded = performance.now();
    if (api.preflight(w, h, width, height)) return;
    const matte = background
      ? Number.parseInt(background.slice(1), 16)
      : 0x1000000;
    const input = render(source, w, h);
    if (api.prepare(w, h, 0, 0, w, h, width, height, 3, 0, matte)) return;
    new Uint8Array(api.memory.buffer, api.input_ptr(), input.data.length).set(
      input.data,
    );
    const before = performance.now();
    if (api.execute()) throw Error("Image processing failed");
    const after = performance.now();
    // Convolution may have grown memory. Encoders run asynchronously and
    // need their own stable view after the lease ends.
    const data = new Uint8ClampedArray(
      api.memory.buffer,
      api.output_ptr(),
      width * height * 4,
    ).slice();
    const image = new ImageData(data, width, height);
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
    return {
      image,
      metrics: {
        cold,
        loadMs: loaded - start,
        computeMs: after - before,
        copiedIn: input.data.byteLength,
        copiedOut: data.byteLength,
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
