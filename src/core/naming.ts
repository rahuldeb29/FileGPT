import type { ImageFormat } from "./contracts/file";
import type { OperationId } from "./contracts/operation";
import { FORMATS } from "./detect/signatures";

const UNSAFE = /[<>:"/\\|?*\u0000-\u001f]/g;

export function baseName(name: string): string {
  const file = name.split(/[\\/]/).pop() ?? name;
  const dot = file.lastIndexOf(".");
  const stem = dot > 0 ? file.slice(0, dot) : file;
  const clean = stem.replace(UNSAFE, "_").trim();
  return clean.length > 0 ? clean.slice(0, 120) : "image";
}

export function extensionFor(format: ImageFormat): string {
  return FORMATS[format].extensions[0]!;
}

/** Output file name: photo.jpg → photo.webp, photo-800x600.jpg, photo-compressed.jpg */
export function outputFileName(
  inputName: string,
  operation: OperationId,
  format: ImageFormat,
  size: { width: number; height: number },
): string {
  const stem = baseName(inputName);
  const ext = extensionFor(format);
  switch (operation) {
    case "resize":
      return `${stem}-${size.width}x${size.height}.${ext}`;
    case "compress-target":
      return `${stem}-compressed.${ext}`;
    default:
      return `${stem}.${ext}`;
  }
}
