/**
 * Processing worker entry point. All decoding, resampling and encoding happens here,
 * off the main thread. Speaks the versioned protocol in core/contracts/protocol.ts.
 */
import { toJobError } from "@/core/contracts/job";
import {
  PROTOCOL_VERSION,
  isWorkerRequest,
  type WorkerResponseMessage,
} from "@/core/contracts/protocol";
import { runJob } from "./runJob";

interface WorkerScope {
  postMessage(message: WorkerResponseMessage, transfer?: Transferable[]): void;
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<unknown>) => void,
  ): void;
}

const scope = self as unknown as WorkerScope;

scope.addEventListener("message", (event) => {
  const msg = event.data;
  if (!isWorkerRequest(msg)) return;
  const { id, job } = msg;

  runJob(job, (progress) =>
    scope.postMessage({ v: PROTOCOL_VERSION, type: "progress", id, progress }),
  )
    .then((result) =>
      scope.postMessage({ v: PROTOCOL_VERSION, type: "result", id, result }, [
        result.bytes,
      ]),
    )
    .catch((err: unknown) =>
      scope.postMessage({
        v: PROTOCOL_VERSION,
        type: "error",
        id,
        error: toJobError(err),
      }),
    );
});
