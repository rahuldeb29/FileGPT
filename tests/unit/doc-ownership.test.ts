import { afterEach, expect, it, vi } from "vitest";
import { runDocJob, measureLevels } from "@/lib/docClient";
import type { DocWorkerRequest, DocWorkerResponse } from "@/lib/docProtocol";

// Exercise the adapter with real structured-clone and transfer semantics.
const workers: Transport[] = [];
class Transport {
  message!: DocWorkerRequest;
  onmessage?: (e: { data: DocWorkerResponse }) => void;
  terminated = false;
  constructor() { workers.push(this); }
  postMessage(message: DocWorkerRequest, transfer: Transferable[] = []) {
    this.message = structuredClone(message, { transfer });
  }
  terminate() { this.terminated = true; }
}
afterEach(() => {
  workers.length = 0;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("retains the entire source backing buffer across estimates, retries and cancellation", async () => {
  vi.stubGlobal("Worker",Transport);
  const storage = Buffer.allocUnsafeSlow(10).fill(37);
  const input = {kind:"pdf" as const,name:"item.pdf",bytes:storage.subarray(2,8)};
  const job = measureLevels("pdf",input,[],()=>{});
  const worker = workers[0]!;
  expect(storage.byteLength).toBe(10);
  expect(worker.message).toMatchObject({type:"estimate"});
  worker.onmessage?.({data:{type:"estimated",id:worker.message.id,retire:true}});
  await job.promise;
  expect(worker.terminated).toBe(true);
  for (const op of ["pdf-compress","pdf-compress","pdf-rotate"]) {
    const run = runDocJob(op,[input],{},()=>{});
    const owner = workers.at(-1)!;
    if (owner.message.type !== "run") throw Error("missing run");
    const copy = owner.message.inputs[0]!.bytes;
    expect([...copy]).toEqual(Array(6).fill(37));
    copy.fill(0);
    run.cancel();
    await expect(run.promise).rejects.toMatchObject({error:{code:"CANCELLED"}});
    expect(owner.terminated).toBe(true);
    expect([...storage]).toEqual(Array(10).fill(37));
  }
});

it("releases workers after a send failure or stalled estimate", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("Worker", Transport);
  const input = {kind:"pdf" as const, name:"a.pdf",bytes:new Uint8Array(10)};
  const job = runDocJob("pdf-compress",[input],{bad:()=>{}},()=>{});
  await expect(job.promise).rejects.toMatchObject({error:{code:"WORKER_UNAVAILABLE"}});
  expect(workers[0]!.terminated).toBe(true);
  const estimate = measureLevels("pdf",input,[],()=>{});
  vi.advanceTimersByTime(600000);
  await expect(estimate.promise).rejects.toMatchObject({error:{code:"TIMEOUT"}});
  expect(workers[1]!.terminated).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
