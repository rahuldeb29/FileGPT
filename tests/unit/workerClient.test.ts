import { afterEach, describe, expect, it, vi } from "vitest";
import type { JobRequest, JobResult } from "@/core/contracts/job";
import type {
  WorkerRequestMessage,
  WorkerResponseMessage,
} from "@/core/contracts/protocol";
import { JobRejected, WorkerClient, type WorkerLike } from "@/lib/workerClient";

class FakeWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  sent: { msg: WorkerRequestMessage; transfer: Transferable[] }[] = [];
  terminated = false;
  postMessage(msg: WorkerRequestMessage, transfer: Transferable[]) {
    this.sent.push({ msg, transfer });
  }
  terminate() {
    this.terminated = true;
  }
  reply(m: WorkerResponseMessage) {
    this.onmessage?.({ data: m } as MessageEvent);
  }
  crash() {
    this.onerror?.({ preventDefault() {} } as ErrorEvent);
  }
}

const job = (): JobRequest => ({
  operation: "convert-webp",
  params: {},
  input: { bytes: new ArrayBuffer(8), name: "a.png", format: "png" },
});

const result = { filename: "a.webp" } as unknown as JobResult;

function setup() {
  const workers: FakeWorker[] = [];
  const client = new WorkerClient(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  });
  return { client, workers };
}

afterEach(() => vi.useRealTimers());

describe("WorkerClient", () => {
  it("retires an oversized WASM worker only after all outstanding jobs settle", async () => {
    const { client, workers } = setup();
    const a = client.run(job()),
      b = client.run(job());
    const w = workers[0]!;
    const big = {
      ...result,
      stats: { ...result.stats, profile: { linear: 17 * 1024 * 1024 } },
    };
    w.reply({ v: 1, type: "result", id: w.sent[0]!.msg.id, result: big });
    await expect(a).resolves.toBe(big);
    expect(w.terminated).toBe(false);
    w.reply({ v: 1, type: "result", id: w.sent[1]!.msg.id, result });
    await expect(b).resolves.toBe(result);
    expect(w.terminated).toBe(true);
    const c = client.run(job());
    const fresh = workers[1]!;
    fresh.reply({ v: 1, type: "result", id: fresh.sent[0]!.msg.id, result });
    await expect(c).resolves.toBe(result);
    expect(fresh.terminated).toBe(false);
  });
  it("does not let a completed command cancel a reused worker", async () => {
    const { client, workers } = setup();
    const ac = new AbortController();
    const first = client.run(job(), { signal: ac.signal });
    const worker = workers[0]!;
    worker.reply({ v: 1, type: "result", id: worker.sent[0]!.msg.id, result });
    await first;
    const next = client.run(job());
    ac.abort();
    expect(worker.terminated).toBe(false);
    worker.reply({ v: 1, type: "result", id: worker.sent[1]!.msg.id, result });
    await expect(next).resolves.toBe(result);
  });
  it("posts a versioned run message and transfers the input buffer", async () => {
    const { client, workers } = setup();
    const j = job();
    const p = client.run(j);
    const w = workers[0]!;
    expect(w.sent[0]!.msg).toMatchObject({ v: 1, type: "run", job: j });
    expect(w.sent[0]!.transfer).toEqual([j.input.bytes]);
    w.reply({ v: 1, type: "result", id: w.sent[0]!.msg.id, result });
    await expect(p).resolves.toBe(result);
    expect(client.busy).toBe(false);
  });

  it("forwards progress and ignores foreign or malformed messages", async () => {
    const { client, workers } = setup();
    const onProgress = vi.fn();
    const p = client.run(job(), { onProgress });
    const w = workers[0]!;
    const id = w.sent[0]!.msg.id;
    w.reply({
      v: 1,
      type: "progress",
      id,
      progress: { stage: "encoding", fraction: 0.5 },
    });
    w.reply({
      v: 1,
      type: "progress",
      id: "other",
      progress: { stage: "encoding", fraction: 0.9 },
    });
    w.onmessage?.({ data: { garbage: true } } as MessageEvent);
    w.reply({ v: 1, type: "result", id, result });
    await p;
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(onProgress).toHaveBeenCalledWith({
      stage: "encoding",
      fraction: 0.5,
    });
  });

  it("rejects with the worker's typed error", async () => {
    const { client, workers } = setup();
    const p = client.run(job());
    const w = workers[0]!;
    w.reply({
      v: 1,
      type: "error",
      id: w.sent[0]!.msg.id,
      error: { code: "TARGET_UNREACHABLE", message: "nope" },
    });
    await expect(p).rejects.toMatchObject({
      error: { code: "TARGET_UNREACHABLE" },
    });
    expect(w.terminated).toBe(true);
  });

  it("cancel terminates the worker and the next run spawns a fresh one", async () => {
    const { client, workers } = setup();
    const p = client.run(job());
    client.cancel();
    await expect(p).rejects.toBeInstanceOf(JobRejected);
    await expect(p).rejects.toMatchObject({ error: { code: "CANCELLED" } });
    expect(workers[0]!.terminated).toBe(true);
    const p2 = client.run(job());
    expect(workers).toHaveLength(2);
    workers[1]!.reply({
      v: 1,
      type: "result",
      id: workers[1]!.sent[0]!.msg.id,
      result,
    });
    await expect(p2).resolves.toBe(result);
  });

  it("supports AbortSignal", async () => {
    const { client } = setup();
    const ac = new AbortController();
    const p = client.run(job(), { signal: ac.signal });
    ac.abort();
    await expect(p).rejects.toMatchObject({ error: { code: "CANCELLED" } });
    await expect(
      client.run(job(), { signal: ac.signal }),
    ).rejects.toMatchObject({ error: { code: "CANCELLED" } });
  });

  it("times out", async () => {
    vi.useFakeTimers();
    const { client, workers } = setup();
    const p = client.run(job(), { timeoutMs: 1000 });
    const assertion = expect(p).rejects.toMatchObject({
      error: { code: "TIMEOUT" },
    });
    vi.advanceTimersByTime(1001);
    await assertion;
    expect(workers[0]!.terminated).toBe(true);
  });

  it("reports a crashed worker", async () => {
    const { client, workers } = setup();
    const p = client.run(job());
    workers[0]!.crash();
    await expect(p).rejects.toMatchObject({
      error: { code: "WORKER_CRASHED" },
    });
  });

  it("reports when workers are unavailable", async () => {
    const client = new WorkerClient(() => {
      throw new Error("no workers");
    });
    await expect(client.run(job())).rejects.toMatchObject({
      error: { code: "WORKER_UNAVAILABLE" },
    });
  });

  it("dispose rejects pending work", async () => {
    const { client } = setup();
    const p = client.run(job());
    client.dispose();
    await expect(p).rejects.toMatchObject({ error: { code: "CANCELLED" } });
  });
});
