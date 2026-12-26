import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parsePages } from "@/core/docs/pages";
import { validateOutputs, type RunInput } from "@/engines/run";
import { stem, type EngineOutput } from "@/engines/types";
import { pdfTables } from "@/engines/pdfTables";
import { pdfWord } from "@/engines/pdfWord";
import { pdfSupport } from "@/lib/pdfSupport";
/** PDF.js's own files, read from disk. Its reader needs a newer Node than this server does. */
export function pdfFiles() {
  const base = join(process.cwd(), "node_modules/pdfjs-dist") + "/";
  const places = pdfSupport(base);
  return {
    ...places,
    BinaryDataFactory: class {
      async fetch(file: { kind: keyof typeof places; filename: string }) {
        return new Uint8Array(
          await readFile(places[file.kind] + file.filename),
        );
      }
    },
  };
}
export async function readPdf(
  input: RunInput,
  id: string,
  pages: string,
  mode?: string,
) {
  if (input.kind !== "pdf") throw Error("UNSUPPORTED_FORMAT");
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdf.getDocument({
    data: input.bytes.slice(),
    verbosity: 0,
    // Word conversion measures and draws with the PDF's own fonts.
    fontExtraProperties: id === "pdf-to-word",
    ...pdfFiles(),
  });
  try {
    const doc = await task.promise;
    const indices = parsePages(pages, doc.numPages);
    let file: EngineOutput;
    if (id === "pdf-to-word")
      file = await pdfWord(
        input,
        doc,
        indices,
        () => {},
        new AbortController().signal,
        {
          mode,
          // The launcher starts in the project folder, where the bundled fonts live.
          loadAsset: async (path) =>
            new Uint8Array(await readFile(join(process.cwd(), "public", path))),
        },
      );
    else if (id === "pdf-to-excel")
      file = (
        await pdfTables(
          input,
          doc,
          indices,
          () => {},
          new AbortController().signal,
        )
      ).file;
    else {
      const lines = [];
      for (const i of indices) {
        const page = await doc.getPage(i + 1);
        const text = await page.getTextContent();
        lines.push(
          text.items
            .map((t) => ("str" in t ? t.str + (t.hasEOL ? "\n" : "") : ""))
            .join(""),
        );
        page.cleanup();
      }
      file = {
        name: stem(input.name) + ".txt",
        bytes: new TextEncoder().encode(lines.join("\n\n")),
        mime: "text/plain",
      };
    }
    await validateOutputs(id, { outputs: [file], notes: [] });
    return file;
  } finally {
    await task.destroy();
  }
}
