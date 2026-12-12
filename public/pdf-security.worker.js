/* global importScripts, Module */
importScripts("/qpdf/qpdf.js");
self.onmessage = async ({ data: { args, bytes } }) => {
  try {
    const engine = await Module({
      locateFile: () => "/qpdf/qpdf.wasm",
      noInitialRun: true,
      print: () => {},
      printErr: () => {},
    });
    engine.FS.writeFile("/in.pdf", bytes);
    if (engine.callMain(args) !== 0) throw Error();
    const output = engine.FS.readFile("/out.pdf");
    self.postMessage(output, [output.buffer]);
  } catch {
    self.postMessage(null);
  }
};
