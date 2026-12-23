// PDF to Word fidelity benchmark. Converts representative PDFs, lets Microsoft
// Word lay out each DOCX and compares the result with the original PDF.
//   node --import tsx scripts/word-bench.ts <label> [case ...] [--flow]
// Results stay in .model-cache/word-bench/<label>. Windows with Word only.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { pdfWord } from "../src/engines/pdfWord";
import { makeCases, makeScans } from "./word-cases";
import { loadAsset, nodeReader } from "./word-reader";

const root = ".model-cache/word-bench";
async function main() {
  const [label, ...rest] = process.argv.slice(2);
  if (!label || !/^[\w-]+$/.test(label)) throw Error("Name this run.");
  const flow = rest.includes("--flow");
  const only = rest.filter((a) => !a.startsWith("--"));
  const files = (await makeCases(join(root, "cases"))).map((name) =>
    join(root, "cases", name + ".pdf"),
  );
  files.push("tests/fixtures-resume.pdf");
  // Scans are scored against the typed document they were made from.
  const originals = await makeScans(join(root, "cases"));
  files.push(...originals.keys());
  // Optional real LaTeX documents, kept out of the repository.
  if (existsSync(join(root, "download")))
    for (const f of readdirSync(join(root, "download")))
      if (f.endsWith(".pdf")) files.push(join(root, "download", f));
  const chosen = files.filter(
    (f) => !only.length || only.some((o) => f.includes(o)),
  );
  const out = join(root, label);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const api = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const list = [];
  for (const file of chosen) {
    const name = basename(file, ".pdf");
    const reference = resolve(originals.get(file) ?? file);
    const bytes = new Uint8Array(readFileSync(file));
    const doc = await api.getDocument({
      data: bytes.slice(),
      verbosity: 0,
      fontExtraProperties: true,
    }).promise;
    const notes: string[] = [];
    const reader = nodeReader(doc, "eng", AbortSignal.timeout(600000));
    const cpu = process.cpuUsage();
    try {
      const result = await pdfWord(
        { name: name + ".pdf", bytes },
        doc,
        Array.from({ length: doc.numPages }, (_, i) => i),
        () => {},
        new AbortController().signal,
        {
          notes,
          mode: flow ? "flow" : undefined,
          loadAsset,
          decodeImage: reader.decodeImage,
          scan: reader.scan,
        },
      );
      const used = process.cpuUsage(cpu);
      writeFileSync(join(out, name + ".docx"), result.bytes);
      list.push({
        name,
        file: reference,
        cpu: Math.round((used.user + used.system) / 1000),
        size: result.bytes.length,
        notes,
      });
    } catch (e) {
      console.log("FAILED", name, e instanceof Error ? e.message : e);
      list.push({ name, file: reference, notes: [String(e)] });
    }
    await reader.close();
    await doc.loadingTask.destroy();
  }
  writeFileSync(join(out, "list.json"), JSON.stringify(list, null, 1));
  const run = (command: string, args: string[]) =>
    execFileSync(command, args, {
      windowsHide: true,
      timeout: 1200000,
      stdio: "inherit",
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    });
  run("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    resolve("scripts/word-pdf.ps1"),
    "-Directory",
    resolve(out),
  ]);
  run(process.env.BENCH_PYTHON ?? "python", ["scripts/word-fidelity.py", out]);
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
