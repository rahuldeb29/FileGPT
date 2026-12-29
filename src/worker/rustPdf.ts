import { hash } from "./rust-pdf.json";

type Kernel = {
  memory: WebAssembly.Memory;
  abi_version(): number;
  prepare(length: number): number;
  input_ptr(): number;
  encode(width: number, height: number, flate: number): number;
  output_ptr(): number;
  output_len(): number;
};

export function scanEncoder(instance: WebAssembly.Instance) {
  const api = instance.exports as unknown as Kernel;
  if (api.abi_version() !== 1) throw Error("Incompatible PDF scan module");
  return (bytes: Uint8Array, width: number, height: number, flate: boolean) => {
    if (api.prepare(bytes.length)) return;
    new Uint8Array(api.memory.buffer, api.input_ptr(), bytes.length).set(bytes);
    if (api.encode(width, height, Number(flate))) return;
    // Encoding can grow linear memory. Copy the selected stream before the
    // next image and never expose worker scratch to pdf-lib or a download.
    const result = new Uint8Array(api.memory.buffer, api.output_ptr(), api.output_len());
    const bits = result[0], high = result[1];
    if (bits === 0) {
      if (result.length < 11 || result.length + 128 >= bytes.length) return;
      const header = new DataView(result.buffer, result.byteOffset, 9);
      const tone = header.getUint32(1, true), ink = header.getUint32(5, true);
      if (!tone || !ink || tone + ink > Math.ceil(width / 32) * height) return;
      return { kind: "mixed" as const, tone, ink, data: result.slice(9) };
    }
    const start = 2 + (high + 1) * 3;
    if (![1, 2, 4, 8].includes(bits) || high >= 2 ** bits || start >= result.length) return;
    let lookup = "";
    for (let i = 2; i < start; i++) lookup += result[i].toString(16).padStart(2, "0");
    return { kind: "indexed" as const, bits, high, lookup, data: result.slice(start) };
  };
}

export async function loadPdfScan() {
  // One instance per active PDF. No retained module memory or user bytes
  // after the structural pass, including when the worker is reused.
  if (typeof WebAssembly === "undefined" || typeof location === "undefined") return;
  try {
    const reply = await fetch("/rust/pdf-" + hash + ".wasm");
    if (reply.ok) return scanEncoder((await WebAssembly.instantiateStreaming(reply)).instance);
  } catch {
    // Optional lossless candidate unavailable. Keep the source stream.
  }
}
