import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Request } from "./worker";
import type { RunInput } from "@/engines/run";
import { fileName } from "./access";

type Result = { code?: string; outputs?: RunInput[]; inspection?: unknown };
type Status = {
  id: string;
  state: string;
  code?: string;
  inspection?: unknown;
  files?: { path: string; size: number }[];
};
const jobs = new Map<string, { status: Status; cancel?: () => void }>();
export function lookup(id: string, cancel = false) {
  const job = jobs.get(id);
  if (cancel) job?.cancel?.();
  return job?.status ?? { id, state: "failed", code: "UNKNOWN_JOB" };
}
export function start(
  request: Request,
  background: boolean,
  signal: AbortSignal,
) {
  if (
    [...jobs.values()].filter((j) => j.status.state === "running").length >= 2
  )
    return { state: "failed", code: "BUSY" };
  if (jobs.size >= 100)
    for (const [key, j] of jobs)
      if (j.status.state !== "running") {
        jobs.delete(key);
        break;
      }
  const id = randomUUID();
  const status: Status = { id, state: "running" };
  const child = fork(join(__dirname, "worker.ts"), [], {
    cwd: join(__dirname, ".."),
    execArgv: ["--max-old-space-size=384", "--import", "tsx"],
    serialization: "advanced",
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  const done = new Promise<Status>((resolve) => {
    let finished = false;
    const timer = setTimeout(() => stop("TIMEOUT"), 120000);
    function cancel() {
      stop("CANCELLED");
    }
    function stop(code: string) {
      void finish({ code });
    }
    async function finish(result: Result) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      child.kill();
      const folder = "FileForge-" + id;
      const dir = join(request.root, folder);
      let created = false;
      try {
        if (result.code) {
          status.code = result.code;
          status.state = result.code === "CANCELLED" ? "cancelled" : "failed";
        } else {
          if (result.outputs) {
            await mkdir(dir, { mode: 0o700 });
            created = true;
            const files = [];
            for (const [i, o] of result.outputs.entries()) {
              const name = fileName.parse(
                i + 1 + "-" + o.name.replace(/[^a-zA-Z0-9_. -]/g, "_"),
              );
              await writeFile(join(dir, name), o.bytes, {
                flag: "wx",
                mode: 0o600,
              });
              files.push({ path: folder + "/" + name, size: o.bytes.length });
            }
            status.files = files;
          } else status.inspection = result.inspection;
          status.state = "completed";
        }
      } catch {
        if (created)
          await rm(dir, { recursive: true, force: true }).catch(() => {});
        status.state = "failed";
        status.code = "OUTPUT_FAILED";
      }
      jobs.set(id, { status });
      resolve(status);
    }
    jobs.set(id, { status, cancel });
    if (!background) signal.addEventListener("abort", cancel, { once: true });
    child.once("message", (result: Result) => void finish(result));
    child.once("error", () => stop("WORKER_FAILED"));
    child.once("exit", () => stop("WORKER_FAILED"));
    child.send(request);
  });
  return background ? { ...status } : done;
}
process.once("exit", () => {
  for (const j of jobs.values()) j.cancel?.();
});
