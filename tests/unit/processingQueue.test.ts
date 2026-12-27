import { it, expect } from "vitest";
import { capacity, ProcessingQueue } from "@/lib/processingQueue";
const desktop = { hardwareConcurrency: 8, deviceMemory: 8 };
const small = {
  bytes: 10000,
  pixels: 1000,
  interactive: false,
  exclusive: false,
};
it("bounds mobile and unknown devices", () => {
  expect(capacity({}).slots).toBe(1);
  expect(capacity({ ...desktop, userAgent: "Mobile" }).slots).toBe(1);
  expect(capacity(desktop).slots).toBe(2);
});
it("cancels queued tasks, prioritizes single requests and keeps heavy jobs exclusive", async () => {
  const pool = new ProcessingQueue(capacity(desktop));
  const cancelled = new AbortController();
  const signal = new AbortController().signal;
  const order: string[] = [];
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const first = pool.run({ ...small, exclusive: true }, signal, async () => {
    order.push("heavy");
    await gate;
  });
  const batch = pool.run(small, signal, async () => {
    order.push("batch");
  });
  const single = pool.run({ ...small, interactive: true }, signal, async () => {
    order.push("single");
  });
  const never = pool.run(small, cancelled.signal, async () => {
    order.push("cancelled");
  });
  cancelled.abort();
  await expect(never).rejects.toMatchObject({ name: "AbortError" });
  expect(order).toEqual(["heavy"]);
  finish();
  await Promise.all([first, batch, single]);
  expect(order).toEqual(["heavy", "single", "batch"]);
});
