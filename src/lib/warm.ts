/**
 * Fetches the page view and starts PDF.js as soon as a PDF is on its way, so the first page is
 * ready sooner. Nothing is fetched for other files, or before a PDF is dragged in or added.
 */
let started = false;
export function warmPages(): void {
  void import("@/app/components/PdfCanvas").catch(() => {});
  void import("@/lib/pdfRender").then((m) => m.warmPdf()).catch(() => {});
}
/** Browsers name the types of files being dragged, but not the files themselves. */
export function warmForDrag(items?: DataTransferItemList): void {
  if (started || !items) return;
  if (Array.from(items).some((i) => i.type === "application/pdf")) {
    started = true;
    warmPages();
  }
}
