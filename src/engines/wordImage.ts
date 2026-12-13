import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Factory } from "./wordScan";

// Analysis and conversion may use different PDF.js workers. Resolve the
// operator in the current reader rather than reusing a worker-local object ID.
export async function paintResource(
  doc: PDFDocumentProxy,
  i: number,
  op: number,
  create: Factory,
) {
  const page = await doc.getPage(i + 1);
  const key = (await page.getOperatorList()).argsArray[op]?.[0];
  const objects =
    typeof key === "string" && key.startsWith("g_")
      ? page.commonObjs
      : page.objs;
  type Raster = {
    bitmap?: ImageBitmap;
    data?: Uint8Array;
    width: number;
    height: number;
  };
  const img: Raster | undefined =
    typeof key !== "string"
      ? key
      : objects.has(key)
        ? objects.get(key)
        : await new Promise<Raster | undefined>((ok) => {
            const timer = setTimeout(() => ok(undefined), 2500);
            objects.get(key, (value: Raster) => {
              clearTimeout(timer);
              ok(value);
            });
          });
  if (
    !img ||
    !(img.width > 0 && img.height > 0) ||
    img.width * img.height > 9000000
  )
    return;
  const c = create(img.width, img.height),
    ctx = c.getContext("2d")!;
  if (img.bitmap) ctx.drawImage(img.bitmap, 0, 0);
  else if (img.data) {
    const pixels = ctx.createImageData(c.width, c.height);
    const stride = img.data.length / (c.width * c.height);
    if (stride !== 3 && stride !== 4) return;
    for (let n = 0, j = 0; n < pixels.data.length; n += 4, j += stride) {
      pixels.data[n] = img.data[j];
      pixels.data[n + 1] = img.data[j + 1];
      pixels.data[n + 2] = img.data[j + 2];
      pixels.data[n + 3] = stride === 4 ? img.data[j + 3] : 255;
    }
    ctx.putImageData(pixels, 0, 0);
  } else return;
  return c;
}
