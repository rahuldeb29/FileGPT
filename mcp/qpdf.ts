import createModule from "@neslinesli93/qpdf-wasm";
import type { Qpdf } from "@/engines/security";
export const qpdf: Qpdf = async (args, bytes) => {
  const options = {
    locateFile: () => require.resolve("@neslinesli93/qpdf-wasm/dist/qpdf.wasm"),
    noInitialRun: true,
    print: () => {},
    printErr: () => {},
  };
  const engine = await createModule(options);
  (
    engine.FS as typeof engine.FS & {
      writeFile(path: string, data: Uint8Array): void;
    }
  ).writeFile("/in.pdf", bytes);
  if (engine.callMain(args) !== 0) throw Error("QPDF_FAILED");
  return engine.FS.readFile("/out.pdf");
};
