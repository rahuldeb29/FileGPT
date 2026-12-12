/**
 * Page-side client for the image estimate worker. One worker per open file; `load` decodes
 * once, then `curve` and `probe` reuse the decoded image. Superseded requests resolve to
 * null (the worker skips them), so callers simply ignore nulls.
 */
import type { ImageFormat } from "@/core/contracts/file";
import type {
  CurveResult,
  EncodeSettings,
  EstimateRequest,
  EstimateResponse,
  ProbeResult,
} from "./estimateProtocol";

type Waiter = { resolve(v: unknown): void; reject(e: Error): void };

export class ImageEstimator {
  private worker: Worker | null = null;
  private seq = 0;
  private readonly waiting = new Map<number, Waiter>();
  private key = "";

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(
      new URL("../worker/estimate.worker.ts", import.meta.url),
      { type: "module" },
    );
    w.onmessage = (e: MessageEvent<EstimateResponse>) => {
      const m = e.data;
      const waiter = this.waiting.get(m.id);
      if (!waiter) return;
      this.waiting.delete(m.id);
      if (m.type === "error") waiter.reject(new Error(m.message));
      else if (m.type === "skipped") waiter.resolve(null);
      else waiter.resolve(m);
    };
    w.onerror = (e) => {
      e.preventDefault();
      for (const w of this.waiting.values())
        w.reject(new Error("The estimate worker stopped."));
      this.waiting.clear();
      this.worker?.terminate();
      this.worker = null;
    };
    this.worker = w;
    return w;
  }

  private send<T>(msg: EstimateRequest, transfer: Transferable[] = []) {
    const w = this.ensure();
    return new Promise<T | null>((resolve, reject) => {
      this.waiting.set(msg.id, {
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      w.postMessage(msg, transfer);
    });
  }

  async load(file: Blob, key: string, format: ImageFormat) {
    this.key = key;
    const bytes = await file.arrayBuffer();
    return this.send<{ width: number; height: number; hasAlpha: boolean }>(
      { type: "load", id: ++this.seq, key, bytes, format },
      [bytes],
    );
  }

  curve(settings: EncodeSettings) {
    return this.send<CurveResult>({
      type: "curve",
      id: ++this.seq,
      key: this.key,
      settings,
    });
  }

  probe(settings: EncodeSettings) {
    return this.send<ProbeResult>({
      type: "probe",
      id: ++this.seq,
      key: this.key,
      settings,
    });
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    for (const w of this.waiting.values()) w.resolve(null);
    this.waiting.clear();
  }
}
