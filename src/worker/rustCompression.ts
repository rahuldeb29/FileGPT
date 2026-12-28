import { JobFailure, jobError } from "@/core/contracts/job";
import { hash } from "./rust-compression.json";
type Kernel = {
  memory: WebAssembly.Memory;
  abi_version(): number;
  prepare(length: number): number;
  input_ptr(): number;
  execute(format: number, encode: number, level: number): number;
  output_ptr(): number;
  output_len(): number;
};

export async function inflateGzip(bytes: Uint8Array) {
  // The archive worker is disposed after one job. Reuse the existing engine
  // only when this module cannot be loaded, never after a decoder rejection.
  if (typeof WebAssembly === "undefined") return;
  if (bytes.length > 16 * 1024 * 1024)
    throw new JobFailure(
      jobError(
        "LIMIT_EXCEEDED",
        "The experimental GZIP reader accepts up to 16 MiB of compressed data.",
      ),
    );
  let api: Kernel;
  try {
    const response = await fetch("/rust/compression-" + hash + ".wasm");
    if (!response.ok) return;
    api = (await WebAssembly.instantiateStreaming(response)).instance
      .exports as unknown as Kernel;
    if (api.abi_version() !== 1) return;
  } catch {
    return;
  }
  const limit = () =>
    new JobFailure(
      jobError(
        "UNSAFE_ARCHIVE",
        "The GZIP reader stopped at its memory or expansion limit (32 MiB maximum, 250× above 10 MiB).",
      ),
    );
  if (api.prepare(bytes.length)) throw limit();
  new Uint8Array(api.memory.buffer, api.input_ptr(), bytes.length).set(bytes);
  const status = api.execute(2, 0, 0);
  if (status === 2) throw limit();
  if (status !== 0)
    throw new JobFailure(
      jobError(
        "CORRUPT_FILE",
        "GZIP decompression or checksum validation failed.",
      ),
    );
  return new Uint8Array(
    api.memory.buffer,
    api.output_ptr(),
    api.output_len(),
  ).slice();
}
