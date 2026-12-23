/**
 * A few helper workers for encoding pictures. Small pictures, single-core devices and browsers
 * without nested workers encode in place. The helpers end together with the worker that owns them.
 */
import type { ImageFormat } from "@/core/contracts/file";
import { encode, type EncodeOptions } from "./codecs";
import type { EncodeReply, EncodeRequest } from "./encode.worker";

const device = navigator as Navigator & { deviceMemory?: number };
/** Leaves a core for the page and one for this worker. */
export const ENCODERS =
  typeof Worker === "undefined" || (device.deviceMemory ?? 4) < 4
    ? 1
    : Math.max(1, Math.min(4, (device.hardwareConcurrency ?? 2) - 2));
/** Below this, sending the pixels away costs more than it saves. */
const WORTH_SENDING = 120_000;

interface Helper {
  worker: Worker;
  busy: boolean;
}
const helpers: Helper[] = [];
const waiting: (() => void)[] = [];
let broken = ENCODERS < 2;
let seq = 0;

function helper(): Helper | undefined {
  const free = helpers.find((h) => !h.busy);
  if (free || helpers.length >= ENCODERS) return free;
  const made = {
    worker: new Worker(new URL("./encode.worker.ts", import.meta.url), {
      type: "module",
    }),
    busy: false,
  };
  helpers.push(made);
  return made;
}

export async function encodeShared(
  image: ImageData,
  format: ImageFormat,
  options: EncodeOptions,
): Promise<ArrayBuffer> {
  if (broken || image.width * image.height < WORTH_SENDING)
    return encode(image, format, options);
  let free: Helper | undefined;
  try {
    while (!(free = helper()))
      await new Promise<void>((resolve) => waiting.push(resolve));
  } catch {
    broken = true;
    return encode(image, format, options);
  }
  const { worker } = free;
  free.busy = true;
  const id = ++seq;
  // A copy goes to the helper: the pixels are needed here if it fails.
  const data = image.data.slice().buffer;
  try {
    const bytes = await new Promise<ArrayBuffer | undefined>((resolve) => {
      worker.onmessage = (event: MessageEvent<EncodeReply>) => {
        if (event.data.id === id) resolve(event.data.bytes);
      };
      worker.onerror = () => {
        broken = true;
        resolve(undefined);
      };
      const request: EncodeRequest = {
        id,
        data,
        width: image.width,
        height: image.height,
        format,
        options,
      };
      worker.postMessage(request, [data]);
    });
    return bytes ?? (await encode(image, format, options));
  } finally {
    free.busy = false;
    waiting.shift()?.();
  }
}
