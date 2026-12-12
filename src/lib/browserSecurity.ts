import type { Qpdf } from "@/engines/security";
export function browserQpdf(signal: AbortSignal): Qpdf {
  return (args, bytes) =>
    new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const worker = new Worker("/pdf-security.worker.js");
      const timer = setTimeout(() => finish(null), 120000);
      function abort() {
        finish(null);
      }
      function finish(data: Uint8Array | null) {
        worker.terminate();
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        if (data) resolve(data);
        else reject(Error("PDF security operation failed"));
      }
      signal.addEventListener("abort", abort, { once: true });
      worker.onmessage = (event: MessageEvent<Uint8Array | null>) =>
        finish(event.data);
      worker.onerror = () => finish(null);
      worker.postMessage({ args, bytes });
    });
}
