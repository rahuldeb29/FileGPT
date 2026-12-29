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
import { zipSync, strToU8 } from "fflate";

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
  zip_open(): number;
  zip_name_ptr(index: number): number;
  zip_name_len(index: number): number;
  zip_utf8(index: number): number;
  zip_extract(index: number): number;
};

function openZip(input: Uint8Array) {
  expect(api.prepare(input.length)).toBe(0);
  new Uint8Array(api.memory.buffer, api.input_ptr(), input.length).set(input);
  return api.zip_open();
}

it("checks empty, stored, UTF-8 and deflated entries and invalidates old ZIP views", () => {
  const text = strToU8("δοκιμή 你好\n".repeat(2048));
  const zip = zipSync({"empty":new Uint8Array(), "café.txt":text, "stored":[text,{level:0}]});
  expect(openZip(zip)).toBe(3);
  expect(api.zip_extract(0)).toBe(0);
  expect(api.output_len()).toBe(0);
  expect(api.zip_utf8(1)).toBe(1);
  expect(new TextDecoder().decode(new Uint8Array(api.memory.buffer,api.zip_name_ptr(1),api.zip_name_len(1)))).toBe("café.txt");
  for (const i of [1,2]) {
    expect(api.zip_extract(i)).toBe(0);
    expect(Buffer.from(api.memory.buffer,api.output_ptr(),api.output_len()).equals(text)).toBe(true);
  }
  expect(api.zip_extract(3)).not.toBe(0);
  expect(api.output_ptr()).toBe(0);
  expect(openZip(zip.subarray(0,zip.length-1))).toBeLessThan(0);
  expect(api.zip_extract(1)).not.toBe(0);
  expect(api.output_len()).toBe(0);
});

it("borrows stored entries from the checked input and invalidates the lease on prepare", () => {
  const bytes = new Uint8Array(2 * 1024 * 1024).fill(73);
  const zip = zipSync({ a: [bytes, { level: 0 }] });
  expect(api.prepare(zip.length)).toBe(0);
  const base = api.input_ptr();
  new Uint8Array(api.memory.buffer, base, zip.length).set(zip);
  const linear = api.memory.buffer.byteLength;
  expect(api.zip_open()).toBe(1);
  expect(api.zip_extract(0)).toBe(0);
  expect(api.output_ptr()).toBe(base + 31);
  expect(api.output_len()).toBe(bytes.length);
  expect(api.memory.buffer.byteLength).toBe(linear);
  const owned = new Uint8Array(api.memory.buffer, api.output_ptr(), bytes.length).slice();
  expect(api.prepare(zip.length)).toBe(0);
  expect(api.output_ptr()).toBe(0);
  expect(api.output_len()).toBe(0);
  expect(Buffer.from(owned).equals(bytes)).toBe(true);
});

it("rejects a damaged ZIP payload even if both headers agree", () => {
  const zip = zipSync({a:[strToU8("checked bytes"),{level:0}]});
  zip[31] ^= 1;
  expect(openZip(zip)).toBe(1);
  expect(api.zip_extract(0)).toBe(6);
  expect(api.output_ptr()).toBe(0);
  expect(api.output_len()).toBe(0);
});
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
