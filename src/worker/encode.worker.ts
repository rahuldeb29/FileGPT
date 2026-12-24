/** Encodes one picture at a time for another worker, so documents with many pictures use more cores. */
import type { ImageFormat } from "@/core/contracts/file";
import { encode, type EncodeOptions } from "./codecs";

export interface EncodeRequest {
  id: number;
  data: ArrayBuffer;
  width: number;
  height: number;
  format: ImageFormat;
  options: EncodeOptions;
}
export type EncodeReply = { id: number; bytes?: ArrayBuffer };

const scope = self as unknown as {
  postMessage(message: EncodeReply, transfer?: Transferable[]): void;
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<EncodeRequest>) => void,
  ): void;
};
scope.addEventListener("message", ({ data: m }) => {
  encode(
    new ImageData(new Uint8ClampedArray(m.data), m.width, m.height),
    m.format,
    m.options,
  ).then(
    (bytes) => scope.postMessage({ id: m.id, bytes }, [bytes]),
    () => scope.postMessage({ id: m.id }),
  );
});
