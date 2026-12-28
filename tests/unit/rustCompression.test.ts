import { readFileSync } from "node:fs";
import {
  gzipSync,
  gunzipSync,
  deflateRawSync,
  inflateRawSync,
  deflateSync,
  inflateSync,
} from "node:zlib";
import { expect, it } from "vitest";
import { hash } from "@/worker/rust-compression.json";

const { exports: kernel } = new WebAssembly.Instance(
  new WebAssembly.Module(
    readFileSync("public/rust/compression-" + hash + ".wasm"),
  ),
);
const api = kernel as unknown as {
  memory: WebAssembly.Memory;
  prepare(size: number): number;
  input_ptr(): number;
  execute(format: number, encode: number, level: number): number;
  output_ptr(): number;
  output_len(): number;
};
function processBytes(input: Uint8Array, format: number, encode: number) {
  expect(api.prepare(input.length)).toBe(0);
  new Uint8Array(api.memory.buffer, api.input_ptr(), input.length).set(input);
  const status = api.execute(format, encode, 6);
  if (status !== 0) {
    expect(api.output_ptr()).toBe(0);
    expect(api.output_len()).toBe(0);
    return status;
  }
  return Buffer.from(
    new Uint8Array(api.memory.buffer, api.output_ptr(), api.output_len()),
  );
}

it("matches Node's raw Deflate, zlib and GZIP readers and writers", () => {
  const input = Buffer.from("δοκιμή abc 你好\n".repeat(500));
  for (const [format, [compress, decompress]] of [
    [deflateRawSync, inflateRawSync],
    [deflateSync, inflateSync],
    [gzipSync, gunzipSync],
  ].entries()) {
    expect(processBytes(compress(input), format, 0)).toEqual(input);
    expect(decompress(processBytes(input, format, 1) as Buffer)).toEqual(input);
  }
});

it("rejects corrupted CRC, forged size, malformed header and expansion beyond budget", () => {
  const valid = gzipSync("hello");
  for (const offset of [0, valid.length - 8, valid.length - 4]) {
    const bad = valid.slice().map((v, i) => (i === offset ? v ^ 1 : v));
    expect(processBytes(bad, 2, 0)).toBe(6);
  }
  expect(processBytes(gzipSync(Buffer.alloc(11 * 1024 * 1024)), 2, 0)).toBe(2);
  expect(api.prepare(0xffffffff)).toBe(2);
  expect(api.execute(2, 0, 6)).toBe(4);
  expect(api.output_len()).toBe(0);
});
