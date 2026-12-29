import { hash } from "./rust-history.json";

type Kernel = {
  memory: WebAssembly.Memory;
  abi_version(): number;
  prepare(words: number): number;
  input_ptr(): number;
  replay(): number;
  output_ptr(): number;
  output_len(): number;
};

/** One short-lived instance per restore. No source file bytes cross the ABI. */
export function replayPacket(instance: WebAssembly.Instance, words: Uint32Array) {
  const api = instance.exports as unknown as Kernel;
  if (api.abi_version() !== 1 || api.prepare(words.length)) throw Error("Invalid history size");
  new Uint32Array(api.memory.buffer, api.input_ptr(), words.length).set(words);
  if (api.replay()) throw Error("Invalid history packet");
  return new Uint32Array(api.memory.buffer, api.output_ptr(), api.output_len());
}

export async function replayHistory(words: Uint32Array) {
  const reply = await fetch("/rust/history-" + hash + ".wasm");
  const { instance } = await WebAssembly.instantiateStreaming(reply);
  return replayPacket(instance, words);
}
