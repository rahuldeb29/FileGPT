/**
 * One ordinary request per registered operation. The capability matrix in docs/CAPABILITIES.md is
 * generated from this list, and a unit test compiles every phrase, so a tool is only described as
 * understood when its phrase really reaches it.
 */
import type { UKind } from "@/core/docs/kinds";

export interface Example {
  readonly say: string;
  readonly files: readonly UKind[];
}
export const EXAMPLES: Readonly<Record<string, Example>> = {
  "pdf-compose": { say: "Insert the photo as page 2", files: ["pdf", "jpeg"] },
  "docx-to-pdf": { say: "Turn this into a PDF", files: ["docx"] },
  "pptx-to-pdf": { say: "Save the slides as a PDF", files: ["pptx"] },
  "xlsx-to-pdf": { say: "Convert this spreadsheet to PDF", files: ["xlsx"] },
  "pdf-merge": { say: "Combine these PDFs", files: ["pdf", "pdf"] },
  "pdf-split": { say: "Split this PDF into single pages", files: ["pdf"] },
  "pdf-organize": { say: "Move page 3 to the front", files: ["pdf"] },
  "pdf-extract-pages": { say: "Extract pages 2 to 4", files: ["pdf"] },
  "pdf-rotate": { say: "Rotate page 2 clockwise", files: ["pdf"] },
  "pdf-compress": { say: "Make this PDF smaller than 1 MB", files: ["pdf"] },
  "pdf-to-jpg": { say: "Turn the pages into JPGs", files: ["pdf"] },
  "pdf-to-png": { say: "Convert this PDF to PNG", files: ["pdf"] },
  "pdf-to-webp": { say: "Convert this PDF to WebP", files: ["pdf"] },
  "audio-convert": { say: "Convert this to MP3", files: ["wav"] },
  "video-compress": { say: "Make this video smaller", files: ["mp4"] },
  "video-convert": { say: "Convert the video to WebM", files: ["mp4"] },
  "pdf-ocr": { say: "Make this scan searchable", files: ["pdf"] },
  "pdf-to-word": { say: "Convert this PDF to Word", files: ["pdf"] },
  "pdf-to-text": { say: "Extract the text from this PDF", files: ["pdf"] },
  "pdf-page-numbers": { say: "Add page numbers", files: ["pdf"] },
  "pdf-watermark": {
    say: "Add a watermark that says DRAFT",
    files: ["pdf"],
  },
  "pdf-remove-metadata": {
    say: "Remove the metadata from this PDF",
    files: ["pdf"],
  },
  "images-to-pdf": {
    say: "Put these photos in one PDF",
    files: ["jpeg", "png"],
  },
  "image-remove-metadata": {
    say: "Remove the location data from this photo",
    files: ["jpeg"],
  },
  "image-rotate": { say: "Rotate this photo 90 degrees", files: ["jpeg"] },
  "docx-merge": { say: "Merge these documents", files: ["docx", "docx"] },
  "docx-to-text": { say: "Convert this to plain text", files: ["docx"] },
  "txt-to-docx": { say: "Turn this into a Word document", files: ["txt"] },
  "docx-extract-images": {
    say: "Extract the images from this document",
    files: ["docx"],
  },
  "docx-clean": { say: "Remove the comments", files: ["docx"] },
  "docx-find-replace": {
    say: 'Replace "Acme" with "Globex"',
    files: ["docx"],
  },
  "pptx-image": { say: "Put the logo on slide 2", files: ["pptx", "png"] },
  "pptx-merge": { say: "Combine these presentations", files: ["pptx", "pptx"] },
  "pptx-to-text": { say: "Extract the text from the slides", files: ["pptx"] },
  "pptx-extract-images": {
    say: "Extract the images from the presentation",
    files: ["pptx"],
  },
  "pptx-clean": {
    say: "Remove the metadata from this presentation",
    files: ["pptx"],
  },
  "pptx-compress": { say: "Compress this presentation", files: ["pptx"] },
  "docx-compress": { say: "Make this document smaller", files: ["docx"] },
  "xlsx-compress": { say: "Compress this spreadsheet", files: ["xlsx"] },
  "xlsx-merge": { say: "Merge these workbooks", files: ["xlsx", "xlsx"] },
  "xlsx-consolidate": {
    say: "Combine all sheets into one sheet",
    files: ["xlsx"],
  },
  "xlsx-to-csv": { say: "Convert this to CSV", files: ["xlsx"] },
  "xlsx-to-json": { say: "Convert this to JSON", files: ["xlsx"] },
  "csv-to-xlsx": { say: "Open this as an Excel file", files: ["csv"] },
  "json-to-xlsx": { say: "Convert this to Excel", files: ["json"] },
  "xlsx-clean": {
    say: "Remove the metadata from this workbook",
    files: ["xlsx"],
  },
  "zip-create": { say: "Zip everything", files: ["pdf", "jpeg"] },
  "archive-extract": { say: "Unzip this", files: ["zip"] },
  "zip-merge": { say: "Merge these ZIP files", files: ["zip", "zip"] },
  "csv-to-json": { say: "Convert this to JSON", files: ["csv"] },
  "json-to-csv": { say: "Convert this to CSV", files: ["json"] },
  "tsv-to-csv": { say: "Convert this to CSV", files: ["tsv"] },
  "csv-to-tsv": { say: "Convert this to TSV", files: ["csv"] },
  "json-to-xml": { say: "Convert this to XML", files: ["json"] },
  "xml-to-json": { say: "Convert this to JSON", files: ["xml"] },
  "yaml-to-json": { say: "Convert this to JSON", files: ["yaml"] },
  "json-to-yaml": { say: "Convert this to YAML", files: ["json"] },
  "json-format": { say: "Format this JSON", files: ["json"] },
  "pdf-to-excel": {
    say: "Extract the tables from this PDF",
    files: ["pdf"],
  },
  "xlsx-remove-rows": {
    say: "Delete the empty rows from this spreadsheet",
    files: ["xlsx"],
  },
  "csv-clean": { say: "Remove duplicate rows", files: ["csv"] },
  "image-background": { say: "Remove the background", files: ["png"] },
  "convert-jpeg": { say: "Convert this to JPG", files: ["png"] },
  "convert-png": { say: "Convert this to PNG", files: ["jpeg"] },
  "convert-webp": { say: "Save this as WebP", files: ["jpeg"] },
  resize: { say: "Resize this to 800 px wide", files: ["jpeg"] },
  "compress-target": {
    say: "Get this picture under 200 KB",
    files: ["jpeg"],
  },
};

/** Tools a typed request doesn't start, and what happens instead. */
export const BY_HAND: Readonly<Record<string, string>> = {
  "pdf-delete-pages": "“Delete page 3” runs through Organize PDF",
  "xlsx-organize": "Sheets are ordered and renamed in the tool",
  "pdf-edit": "Text is edited on the page itself",
  "image-crop": "The crop is drawn on the picture",
  "pdf-protect": "The password is typed in the tool, never in a request",
  "pdf-unlock": "The password is typed in the tool, never in a request",
};
