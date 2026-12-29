import { WorkerClient, createProcessingWorker } from "./workerClient";

const MiB = 1024 * 1024;
export function capacity(device: {
  hardwareConcurrency?: number;
  deviceMemory?: number;
  userAgent?: string;
}) {
  const memory = device.deviceMemory ?? 0;
  const mobile = /Mobile|Android|iPhone|iPad/i.test(device.userAgent ?? "");
  return {
    slots:
      !mobile && (device.hardwareConcurrency ?? 0) >= 6 && memory >= 4 ? 2 : 1,
    budget: (memory >= 8 && !mobile ? 256 : 128) * MiB,
  };
}
export interface Cost {
  rust?: boolean;
  bytes: number;
  pixels?: number;
  exclusive: boolean;
  interactive: boolean;
}
interface Ticket {
  weight: number;
  rank: number;
  start(): void;
}

// Jobs acquire a slot before reading the file. Each workflow submits at most
// two tasks at a time. Never bypass a large job once it reaches the front.
export class ProcessingQueue {
  private waiting: Ticket[] = [];
  private active = 0;
  private used = 0;
  private sequence = 0;
  private idle = new Map<WorkerClient, ReturnType<typeof setTimeout>>();
  constructor(readonly limits: ReturnType<typeof capacity>) {}

  async run<T>(
    cost: Cost,
    signal: AbortSignal,
    work: (client: WorkerClient) => Promise<T>,
  ): Promise<T> {
    signal.throwIfAborted();
    const { budget } = this.limits;
    // Encoded input/output plus decoded, destination and validation pixels.
    const estimate =
      cost.bytes * 3 + (cost.pixels ?? 8_000_000) * (cost.rust ? 32 : 12);
    const weight =
      cost.exclusive || cost.bytes > 4 * MiB
        ? budget
        : Math.min(budget, estimate);
    await new Promise<void>((resolve, reject) => {
      const cancel = () => {
        this.waiting = this.waiting.filter((t) => t !== ticket);
        reject(signal.reason);
        this.pump();
      };
      const ticket: Ticket = {
        weight,
        rank: this.sequence++ - (cost.interactive ? 3 : 0),
        start: () => {
          signal.removeEventListener("abort", cancel);
          resolve();
        },
      };
      signal.addEventListener("abort", cancel, { once: true });
      this.waiting.push(ticket);
      this.waiting.sort((a, b) => a.rank - b.rank);
      this.pump();
    });
    const client =
      this.idle.keys().next().value ?? new WorkerClient(createProcessingWorker);
    clearTimeout(this.idle.get(client));
    this.idle.delete(client);
    try {
      signal.throwIfAborted();
      const result = await work(client);
      signal.throwIfAborted();
      if (!cost.exclusive && weight < budget) {
        this.idle.set(
          client,
          setTimeout(() => {
            this.idle.delete(client);
            client.dispose();
          }, 30000),
        );
      }
      return result;
    } finally {
      if (!this.idle.has(client)) client.dispose();
      this.used -= weight;
      this.active--;
      this.pump();
    }
  }
  private pump() {
    while (this.waiting.length && this.active < this.limits.slots) {
      const next = this.waiting[0]!;
      if (this.used + next.weight > this.limits.budget) return;
      this.waiting.shift();
      this.active++;
      this.used += next.weight;
      next.start();
    }
  }
}
export const processingQueue = new ProcessingQueue(
  capacity(typeof navigator === "undefined" ? {} : navigator),
);
