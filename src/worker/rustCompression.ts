import { JobFailure, jobError } from "@/core/contracts/job";
import { isTar } from "@/engines/archive";
import type { OfficePackage } from "@/engines/officeCompress";
import { strFromU8 } from "fflate";
import { hash } from "./rust-compression.json";
type Kernel = {
  memory: WebAssembly.Memory;
  abi_version(): number;
  prepare(length: number): number;
  input_ptr(): number;
  execute(format: number, encode: number, level: number): number;
  output_ptr(): number;
  output_len(): number;
  zip_open(): number;
  zip_name_ptr(index: number): number;
  zip_name_len(index: number): number;
  zip_utf8(index: number): number;
  zip_extract(index: number): number;
  office_start(): number;
  office_reset(): void;
  office_prepare(length: number): number;
  office_apply(index: number, remove: number): number;
  office_write(): number;
};

async function loadKernel() {
  if (typeof WebAssembly === "undefined") return;
  try {
    const response = await fetch("/rust/compression-" + hash + ".wasm");
    if (!response.ok) return;
    const api = (await WebAssembly.instantiateStreaming(response)).instance
      .exports as unknown as Kernel;
    return api.abi_version() === 1 ? api : undefined;
  } catch {
    return;
  }
}

export async function inflateGzip(bytes: Uint8Array) {
  if (bytes.length > 16 * 1024 * 1024)
    throw new JobFailure(
      jobError(
        "LIMIT_EXCEEDED",
        "The experimental GZIP reader accepts up to 16 MiB of compressed data.",
      ),
    );
  const api = await loadKernel();
  if (!api) return;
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
  const result = new Uint8Array(
    api.memory.buffer,
    api.output_ptr(),
    api.output_len(),
  );
  // This private instance is never called again. TAR parsing copies only
  // the safe files into transferable buffers. Plain GZIP needs its own copy.
  return isTar(result) ? result : result.slice();
}

export function inflateZip(
  bytes: Uint8Array,
  ownership?: "download",
): Promise<Record<string, Uint8Array> | undefined>;
export function inflateZip(
  bytes: Uint8Array,
  ownership: "package",
): Promise<OfficePackage | undefined>;
export async function inflateZip(
  bytes: Uint8Array,
  ownership: "download" | "package" = "download",
) {
  if (bytes.length > 16 * 1024 * 1024) return;
  const api = await loadKernel();
  if (!api) return;
  return ownership === "package"
    ? readOfficePackage(api, bytes)
    : readZipEntries(api, bytes, ownership);
}

const failure = (status: number) =>
  new JobFailure(
    status === 2
      ? jobError(
          "UNSAFE_ARCHIVE",
          "The ZIP exceeds the entry count, memory or expansion limit.",
        )
      : jobError(
          "CORRUPT_FILE",
          "ZIP header, data or checksum validation failed. Encrypted ZIPs are unsupported.",
        ),
  );

/** One private kernel per immutable source. No pass can observe another
 * pass's edits, even when the image codecs complete out of order. */
export function readOfficePackage(
  api: Kernel,
  bytes: Uint8Array,
): OfficePackage | undefined {
  const editable = new Map<string, number>();
  const visible = readZipEntries(api, bytes, "package", editable);
  if (!visible) return;
  const parts = new Map(Object.entries(visible));
  return {
    parts,
    write(next) {
      try {
        for (const name of next.keys()) {
          if (!editable.has(name)) throw failure(4);
        }
        for (const [name, index] of editable) {
          const replacement = next.get(name);
          if (replacement === parts.get(name)) continue;
          if (replacement) {
            const ptr = api.office_prepare(replacement.length);
            if (!ptr) throw failure(2);
            new Uint8Array(api.memory.buffer, ptr, replacement.length).set(
              replacement,
            );
          }
          const status = api.office_apply(index, replacement ? 0 : 1);
          if (status) throw failure(status);
        }
        const status = api.office_write();
        if (status) throw failure(status);
        return new Uint8Array(
          api.memory.buffer,
          api.output_ptr(),
          api.output_len(),
        ).slice();
      } finally {
        api.office_reset();
      }
    },
  };
}

// This call is synchronous. Never publish views into a live WASM allocation.
export function readZipEntries(
  api: Kernel,
  bytes: Uint8Array,
  ownership: "download" | "package",
  editable?: Map<string, number>,
) {
  const prepared = api.prepare(bytes.length);
  if (prepared) throw failure(prepared);
  const base = api.input_ptr();
  new Uint8Array(api.memory.buffer, base, bytes.length).set(bytes);
  const count = api.zip_open();
  // Only preflight can decline an out-of-scope ZIP64 or large archive.
  if (count === -4) return;
  if (count < 0) throw failure(-count);
  if (editable && api.office_start()) throw failure(4);
  const entries: Record<string, Uint8Array> = Object.create(null);
  const checked = new Set<string>();
  for (let i = 0; i < count; i++) {
    const name = strFromU8(
      new Uint8Array(
        api.memory.buffer,
        api.zip_name_ptr(i),
        api.zip_name_len(i),
      ),
      !api.zip_utf8(i),
    );
    if (checked.has(name))
      throw new JobFailure(
        jobError("CORRUPT_FILE", "Multiple ZIP entries use the same path."),
      );
    checked.add(name);
    const status = api.zip_extract(i);
    if (status) throw failure(status);
    if (editable) {
      if (
        name !== "[Content_Types].xml" &&
        !name.endsWith(".rels") &&
        !/^(?:word|ppt|xl)\/media\//.test(name)
      )
        continue;
      editable.set(name, i);
    }
    // A stored entry points inside the validated input. Office already
    // retains that immutable source for retries. Downloads must be owned.
    const ptr = api.output_ptr(),
      length = api.output_len();
    const offset = ptr - base;
    entries[name] =
      ownership === "package" && offset >= 0 && offset + length <= bytes.length
        ? bytes.subarray(offset, offset + length)
        : new Uint8Array(api.memory.buffer, ptr, length).slice();
  }
  return entries;
}
