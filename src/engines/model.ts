import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
const url =
  "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx";
const sha = "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8";
const valid = (data: Uint8Array) =>
  data.length === 4574861 &&
  createHash("sha256").update(data).digest("hex") === sha;
export async function model() {
  const dir = join(process.cwd(), ".model-cache");
  const file = join(dir, "u2netp.onnx");
  const local = await readFile(file).catch(() => null);
  if (local && valid(local)) return new Uint8Array(local);
  const response = await fetch(url, {
    signal: AbortSignal.timeout(90000),
    cache: "no-store",
  });
  if (!response.ok || !response.body)
    throw Error("Model download unavailable.");
  const bytes = new Uint8Array(4574861);
  let offset = 0;
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes.set(value, offset);
    offset += value.length;
  }
  if (!valid(bytes)) throw Error("Model integrity check failed.");
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(file, bytes, { flag: "wx" });
  } catch {
    /* Read-only deployments can still serve verified weights. */
  }
  return bytes;
}
