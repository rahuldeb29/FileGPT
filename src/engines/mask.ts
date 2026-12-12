import type * as ORT from "onnxruntime-web";
export async function segmenter(ort: typeof ORT, model: Uint8Array) {
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(model, {
    executionProviders: ["wasm"],
  });
  const inputInfo = session.inputMetadata[0];
  const maskInfo = session.outputMetadata[0];
  if (
    !inputInfo?.isTensor ||
    inputInfo.name !== "input.1" ||
    inputInfo.type !== "float32" ||
    inputInfo.shape.join() !== "1,3,320,320" ||
    !maskInfo?.isTensor ||
    maskInfo.name !== "1959" ||
    maskInfo.type !== "float32" ||
    maskInfo.shape.join() !== "1,1,320,320"
  ) {
    await session.release();
    throw Error("Unexpected U²-Net model signature.");
  }
  const size = 320 * 320;
  return {
    release: () => session.release(),
    async mask(rgba: Uint8Array | Uint8ClampedArray, edge: number) {
      const input = new Float32Array(size * 3);
      for (let c = 0; c < 3; c++) {
        const mean = [0.485, 0.456, 0.406][c],
          std = [0.229, 0.224, 0.225][c];
        for (let i = 0; i < size; i++)
          input[i + c * size] = (rgba[i * 4 + c] / 255 - mean) / std;
      }
      const tensor = new ort.Tensor("float32", input, [1, 3, 320, 320]);
      const output = await session
        .run({ [inputInfo.name]: tensor }, [maskInfo.name])
        .finally(() => tensor.dispose());
      const raw = output[session.outputNames[0]].data as Float32Array;
      let low = 1,
        high = 0;
      for (const v of raw) {
        low = Math.min(low, v);
        high = Math.max(high, v);
      }
      if (!(high - low > 0.01)) {
        output[maskInfo.name].dispose();
        throw Error("No distinct foreground found.");
      }
      const alpha = Uint8Array.from(raw, (v) =>
        Math.round(
          255 *
            Math.min(
              1,
              Math.max(0, ((v - low) / (high - low) - 0.5) * edge + 0.5),
            ),
        ),
      );
      for (const value of Object.values(output)) value.dispose();
      return alpha;
    },
  };
}
