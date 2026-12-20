/**
 * Facts about a file that instructions refer to: page, slide and sheet counts, pixel size and
 * the dominant colour. All of them are read from the file itself.
 */
import { unzipSync } from "fflate";
import { dominantColor } from "@/core/color";
import type { UKind } from "@/core/docs/kinds";

const COUNTED: Partial<Record<UKind, [part: string, item: RegExp]>> = {
  pptx: ["ppt/presentation.xml", /<p:sldId\b/g],
  xlsx: ["xl/workbook.xml", /<(?:\w+:)?sheet\b/g],
};

/** Pages, slides or sheets. Undefined when the format has none or the file can't be read. */
export async function countPages(
  kind: UKind,
  bytes: Uint8Array,
): Promise<number | undefined> {
  if (kind === "pdf") {
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    return doc.getPageCount();
  }
  const rule = COUNTED[kind];
  if (!rule) return undefined;
  const [part, item] = rule;
  const xml = unzipSync(bytes, { filter: (f) => f.name === part })[part];
  if (!xml) return undefined;
  const text = new TextDecoder().decode(xml);
  return text.match(item)?.length || undefined;
}

/** Page sizes as shown, with the page's own rotation applied. */
export async function pageSizes(bytes: Uint8Array) {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return doc.getPages().map((page) => {
    const { width, height } = page.getCropBox();
    return page.getRotation().angle % 180
      ? { width: height, height: width }
      : { width, height };
  });
}

/** The colour most of the picture has, or undefined when no single colour stands out. */
export async function measureColor(file: Blob): Promise<string | undefined> {
  const size = 32;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file, {
      resizeWidth: size,
      resizeHeight: size,
      resizeQuality: "medium",
    });
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0, size, size);
    return dominantColor(ctx.getImageData(0, 0, size, size).data);
  } catch {
    return undefined;
  } finally {
    bitmap?.close();
  }
}
