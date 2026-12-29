import type * as ORT from "onnxruntime-web";
const size = 320 * 320;
type Pixels = Uint8Array | Uint8ClampedArray;

export function normalize(rgba: Pixels) {
  const input = new Float32Array(size * 3);
  for (let c = 0; c < 3; c++) {
    const mean = [0.485, 0.456, 0.406][c],
      std = [0.229, 0.224, 0.225][c];
    for (let i = 0; i < size; i++)
      input[i + c * size] = (rgba[i * 4 + c] / 255 - mean) / std;
  }
  return input;
}

export function matte(raw: Float32Array, edge: number) {
  const alpha = new Uint8Array(raw.length);
  writeMatte(raw, edge, alpha, 1);
  return alpha;
}

// The standalone API returns owned alpha. Canvas can use the original RGBA
// frame directly, including in browsers where the Rust module is unavailable.
function writeMatte(raw: Float32Array, edge: number, dst: Pixels, stride: 1 | 4) {
  let low = 1,
    high = 0;
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i]!;
    low = Math.min(low, v);
    high = Math.max(high, v);
  }
  if (!(high - low > 0.01)) throw Error("No distinct foreground found.");
  for (let i = 0, j = stride - 1; i < raw.length; i++, j += stride) {
    const v = raw[i]!;
    dst[j] = Math.round(
      255 *
        Math.min(1, Math.max(0, ((v - low) / (high - low) - 0.5) * edge + 0.5)),
    );
  }
}

export function paintMatte(
  frame: ImageData,
  raw: Float32Array,
  edge: number,
  ctx: OffscreenCanvasRenderingContext2D,
) {
  if (frame.data.length !== raw.length * 4) throw Error("Invalid mask output");
  writeMatte(raw, edge, frame.data, 4);
  ctx.putImageData(frame, 0, 0);
}

// The cutout worker serializes frames. Borrow the tensor only until the
// inference call settles. Paint synchronously before the next frame.
export function maskWorkspace(instance: WebAssembly.Instance) {
  const api = instance.exports as unknown as {
    memory: WebAssembly.Memory;
    abi_version(): number;
    rgba_ptr(): number;
    tensor_ptr(): number;
    prepare_rgb(): number;
    matte(edge: number): number;
    matte_rgba(edge: number): number;
  };
  if (api.abi_version() !== 1) throw Error("Mask ABI mismatch");
  const rgba = api.rgba_ptr(),
    tensor = api.tensor_ptr();
  // The Rust vectors are fixed. A memory.grow can still detach JS views.
  const bytes = () => new Uint8Array(api.memory.buffer, rgba, size * 4);
  const planes = () => new Float32Array(api.memory.buffer, tensor, size * 3);
  function scores(raw: Float32Array) {
    if (raw.length !== size) throw Error("Invalid mask output");
    planes().set(raw);
  }
  return {
    normalize(pixels: Pixels) {
      if (pixels.length !== size * 4) throw Error("Invalid mask input");
      bytes().set(pixels);
      if (api.prepare_rgb()) throw Error("Invalid mask input");
      return planes();
    },
    matte(raw: Float32Array, edge: number) {
      scores(raw);
      if (api.matte(edge)) throw Error("No distinct foreground found.");
      return bytes().slice(0, size);
    },
    paint(
      raw: Float32Array,
      edge: number,
      ctx: OffscreenCanvasRenderingContext2D,
    ) {
      scores(raw);
      if (api.matte_rgba(edge)) throw Error("No distinct foreground found.");
      const frame = new Uint8ClampedArray(api.memory.buffer, rgba, size * 4);
      ctx.putImageData(new ImageData(frame, 320, 320), 0, 0);
    },
  };
}

export async function segmenter(ort: typeof ORT, model: Uint8Array) {
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(model, {
    executionProviders: ["wasm"],
  });
  const inputInfo = session.inputMetadata[0];
  const maskInfo = session.outputMetadata[0];
  if (
    !inputInfo?.isTensor ||
    inputInfo.name !== "input.1" ||
    inputInfo.type !== "float32" ||
    inputInfo.shape.join() !== "1,3,320,320" ||
    !maskInfo?.isTensor ||
    maskInfo.name !== "1959" ||
    maskInfo.type !== "float32" ||
    maskInfo.shape.join() !== "1,1,320,320"
  ) {
    await session.release();
    throw Error("Unexpected U²-Net model signature.");
  }
  let active = false;
  async function infer<T>(
    prepare: () => Float32Array,
    finish: (raw: Float32Array) => T,
    onInference?: (start: number, end: number) => void,
  ) {
    if (active) throw Error("Segmentation is already running.");
    active = true;
    try {
      const input = prepare();
      const tensor = new ort.Tensor("float32", input, [1, 3, 320, 320]);
      const start = performance.now();
      const output = await session
        .run({ [inputInfo.name]: tensor }, [maskInfo.name])
        .finally(() => tensor.dispose());
      try {
        onInference?.(start, performance.now());
        return finish(output[maskInfo.name].data as Float32Array);
      } finally {
        for (const value of Object.values(output)) value.dispose();
      }
    } finally {
      active = false;
    }
  }
  return {
    release: () => session.release(),
    mask(rgba: Pixels, edge: number) {
      return infer(
        () => normalize(rgba),
        (raw) => matte(raw, edge),
      );
    },
    paint(
      frame: ImageData,
      edge: number,
      ctx: OffscreenCanvasRenderingContext2D,
      workspace?: ReturnType<typeof maskWorkspace>,
      onInference?: (start: number, end: number) => void,
    ) {
      return infer(
        () => (workspace?.normalize ?? normalize)(frame.data),
        (raw) => {
          if (workspace) return workspace.paint(raw, edge, ctx);
          paintMatte(frame, raw, edge, ctx);
        },
        onInference,
      );
    },
  };
}
