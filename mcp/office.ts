import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, readFile, writeFile, rm, stat } from "node:fs/promises";
import { z } from "zod";
import { checkPackage, readPkg } from "@/engines/ooxml";
import { validateOutputs, type RunInput } from "@/engines/run";
import { stem } from "@/engines/types";
import { PDFDocument } from "pdf-lib";
export const printSettings = z.strictObject({
  sheet: z.number().int().min(1).max(1000).default(1),
  range: z
    .string()
    .regex(/^[A-Z]{1,3}[1-9]\d{0,6}:[A-Z]{1,3}[1-9]\d{0,6}$/)
    .optional(),
  orientation: z.enum(["portrait", "landscape"]).default("portrait"),
  paper: z.enum(["A4", "Letter"]).default("A4"),
  scale: z.number().int().min(10).max(400).optional(),
});
export async function officePdf(input: RunInput, raw: unknown) {
  if (
    process.platform !== "win32" ||
    !["docx", "pptx", "xlsx"].includes(input.kind)
  )
    throw Error("UNSUPPORTED_FORMAT");
  const settings = printSettings.parse(raw);
  const pkg = readPkg(input.bytes, input.name);
  if (checkPackage(pkg).length) throw Error("INVALID_PACKAGE");
  for (const [part, data] of pkg) {
    if (
      /vba|embeddings|activeX|externalLinks|connections\.xml|\.bin$|\.xlsm|\.docm|\.pptm/i.test(
        part,
      )
    )
      throw Error("UNSAFE_PACKAGE");
    if (!/\.(rels|xml)$/i.test(part)) continue;
    const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    if (
      /<!DOCTYPE|<!ENTITY|TargetMode\s*=\s*["']External|DDEAUTO|INCLUDETEXT|INCLUDEPICTURE|WEBSERVICE\s*\(|<w:altChunk|<externalReference/i.test(
        text,
      )
    )
      throw Error("UNSAFE_PACKAGE");
  }
  const dir = await mkdtemp(join(tmpdir(), "ff-office-"));
  try {
    await writeFile(join(dir, "input." + input.kind), input.bytes, {
      flag: "wx",
    });
    const args = [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      join(__dirname, "../scripts/export-office.ps1"),
      "-Directory",
      dir,
      "-Kind",
      input.kind,
      "-Sheet",
      String(settings.sheet),
      "-Orientation",
      settings.orientation === "portrait" ? "1" : "2",
      "-Paper",
      settings.paper === "A4" ? "9" : "1",
      "-Scale",
      String(settings.scale ?? 0),
    ];
    if (settings.range) args.push("-Range", settings.range);
    await promisify(execFile)(
      join(
        process.env.SystemRoot ?? "C:/Windows",
        "System32/WindowsPowerShell/v1.0/powershell.exe",
      ),
      args,
      { timeout: 220000, windowsHide: true, maxBuffer: 65536 },
    );
    const file = join(dir, "result.pdf");
    if ((await stat(file)).size > 50000000) throw Error("LIMIT");
    const output = {
      name: stem(input.name) + ".pdf",
      bytes: new Uint8Array(await readFile(file)),
      mime: "application/pdf",
    };
    await validateOutputs("office-export", { outputs: [output], notes: [] });
    if (
      input.kind === "pptx" &&
      (await PDFDocument.load(output.bytes)).getPageCount() !==
        [...pkg.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
          .length
    )
      throw Error("VALIDATION_FAILED");
    return output;
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
