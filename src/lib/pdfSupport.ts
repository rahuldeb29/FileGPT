/**
 * Where PDF.js finds its own decoders, character maps and fonts. Without them it draws nothing for
 * fax, JBIG2 and JPEG 2000 pictures, which is how most office scanners store a page.
 * The folders are named as in the pdfjs-dist package, so `base` can be that package or the copy
 * that scripts/pdf-assets.mjs makes.
 */
export function pdfSupport(base: string) {
  return {
    wasmUrl: `${base}wasm/`,
    cMapUrl: `${base}cmaps/`,
    standardFontDataUrl: `${base}standard_fonts/`,
    iccUrl: `${base}iccs/`,
  };
}
