import { hash } from "./rust-structure.json";
import { render } from "./codecs";

export interface Structure {
  memory: WebAssembly.Memory;
  abi_version(): number;
  prepare(w: number, h: number): number;
  input_ptr(): number;
  execute(op: number, limit: number, error: number): number;
  output_len(): number;
  output_ptr(): number;
  tiles_ptr(): number;
}

let compiled: Promise<WebAssembly.Module> | undefined;
async function load() {
  // Cache code only. An instance's linear memory is scoped to one job.
  const kernel = await (compiled ??= WebAssembly.compileStreaming(
    fetch("/rust/structure-" + hash + ".wasm", { credentials: "same-origin" }),
  ).catch((err) => {
    compiled = undefined;
    throw err;
  }));
  const api = new WebAssembly.Instance(kernel).exports as unknown as Structure;
  if (api.abi_version() !== 1) throw Error("Structure ABI mismatch");
  return api;
}

export function candidate(
  api: Structure,
  image: ImageData,
  format: "png" | "svg",
  limit: number,
) {
  if (api.prepare(image.width, image.height)) return;
  new Uint8Array(api.memory.buffer, api.input_ptr(), image.data.length).set(
    image.data,
  );
  if (api.execute(format === "png" ? 1 : 2, limit, 0) !== 1) return;
  return new Uint8Array(
    api.memory.buffer,
    api.output_ptr(),
    api.output_len(),
  ).slice();
}

export async function comparePng(
  image: ImageData,
  baseline: ArrayBuffer,
  profile?: Record<string, number | boolean | string>,
) {
  const pixels = image.width * image.height;
  const hardware = navigator as Navigator & { deviceMemory?: number };
  const constrained =
    (hardware.deviceMemory ?? 4) <= 2 || hardware.hardwareConcurrency <= 2;
  if (pixels > (constrained ? 524288 : 4194304) || baseline.byteLength <= 82)
    return baseline;
  const api = await load();
  const next = candidate(api, image, "png", baseline.byteLength);
  if (profile) {
    profile.standardPng = baseline.byteLength;
    profile.linear = Math.max(
      Number(profile.linear ?? 0),
      api.memory.buffer.byteLength,
    );
    profile.structure = next ? "checking" : "standard";
  }
  if (!next || next.byteLength >= baseline.byteLength) return baseline;
  const bitmap = await createImageBitmap(
    new Blob([next], { type: "image/png" }),
  );
  try {
    if (bitmap.width !== image.width || bitmap.height !== image.height)
      return baseline;
    const decoded = render(bitmap, image.width, image.height);
    const a = new Uint32Array(
      decoded.data.buffer,
      decoded.data.byteOffset,
      pixels,
    );
    const b = new Uint32Array(image.data.buffer, image.data.byteOffset, pixels);
    for (let i = 0; i < pixels; i++) if (a[i] !== b[i]) return baseline;
    if (profile) profile.structure = "indexed";
    return next.buffer;
  } finally {
    bitmap.close();
  }
}
