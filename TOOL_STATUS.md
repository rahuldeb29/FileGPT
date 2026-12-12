# Tool status

Updated 2026-12-12 against the code and the test suites. A tool is listed as available on the
site only when it is registered (`src/core/registry` for pixel tools, `src/core/docs/ops.ts` for
everything else) and its engine exists. Planned tools render as "Coming soon", have no page and
can't be run.

**69 registered browser tools** including three limited-fidelity local Office exporters.

## Additional tools and limits

| Tool | Browser support |
| --- | --- |
| Edit PDF | Click a supported horizontal run or an English OCR word. Isolated WinAnsi Type 1 runs support content replacement. Dashed regions use visual replacement. Original pixels or text can remain recoverable. This is not secure redaction. Font and background estimates can differ. No general reflow, rotated-run editing or embedded font reconstruction. Add text, highlights, rectangles, images or a signature. |
| Protect and Unlock PDF | Local qpdf WASM AES-256, owner settings and password verification. Permission enforcement varies by reader. |
| Crop Image | Drag, rotate and size JPEG, WebP and PNG crops. |
| Remove Background | U²-Net small in a reusable single-threaded WASM worker. JPEG, PNG and WebP downloads and failure recovery passed Chromium. Up to four images. Inspect fine details manually. |
| Assistant | Deterministic local plans with typo handling, compound actions, source-relative moves, swaps, alternating, duplication, insertion and range removal. Coordinated moves reserve distinct final positions using the initial selection. Use “then” for sequential references. Conflicting destinations require clarification. PDF and PPTX export order, follow-up, image target size, WebP conversion and undo passed Chromium. |
| OCR PDF | English and Spanish, upright image-only pages, searchable PDF and TXT. |
| PDF to Word | Editable horizontal text, simple aligned tables and direct JPEGs. Check the resulting layout. |
| Compress Video and Video Converter | MP4, WebM and MOV output. Maximum 100 MiB, 9 MP per frame and one hour in browser. |
| Audio Converter | MP3, WAV, AAC, FLAC, OGG and M4A via local FFmpeg. |

Legend:

- **U**: Vitest engine test on realistic fixtures (output signature, page/slide/sheet counts, content)
- **E**: Playwright journey in Chromium against the production build (real UI, real download, output inspected)
- **O**: opened in Microsoft Office 365 (PowerPoint, Word or Excel) without errors via `npm run verify:office`

## Fully implemented and tested

| Tool                        | Slug                | Inputs → output                | Tests | Notes                                                                                                                |
| --------------------------- | ------------------- | ------------------------------ | ----- | -------------------------------------------------------------------------------------------------------------------- |
| Convert to JPG / PNG / WebP | convert-to-*        | JPG, PNG, WebP → image         | U E   | jSquash MozJPEG, libwebp, OxiPNG in a worker                                                                         |
| Resize Image                | resize-image        | JPG, PNG, WebP                 | U E   | exact or aspect-locked                                                                                               |
| Compress Image              | compress-image      | JPG, PNG, WebP                 | U E   | quality slider or typed KB/MB target; live estimates from trial encodes; minimum quality, resolution, format         |
| Merge PDF                   | merge-pdf           | PDFs → PDF                     | U E   | page organizer: any page to any position across files; blank pages; pages copied, not rasterised                     |
| Split PDF                   | split-pdf           | PDF → PDFs                     | U E   | ranges, every N, each page; ZIP download                                                                             |
| Organize PDF                | organize-pdf        | 1–50 PDF → PDF                 | U E   | same organizer: reorder, rotate, duplicate, delete, blank A4/A3/Letter/custom, import, replace                       |
| Compress PDF                | compress-pdf        | PDF → PDF                      | U E   | lossless, High, Balanced, Maximum, custom image quality, target size; every preset size measured before running      |
| Compress PowerPoint         | compress-powerpoint | PPTX → PPTX                    | U E   | embedded photos re-encoded, PNG lossless, duplicates shared; slides stay editable                                    |
| Compress Word               | compress-word       | DOCX → DOCX                    | U     | same engine; text and formatting untouched                                                                           |
| Compress Excel              | compress-excel      | XLSX → XLSX                    | U     | same engine; values, formulas and all sheets kept                                                                    |
| PDF to JPG / PNG / WebP     | pdf-to-*            | PDF → images                   | E     | PDF.js on the page; 72/150/300 DPI; page selection                                                                   |
| PDF to Text                 | pdf-to-text         | PDF → TXT                      | E     | text layer only (no OCR)                                                                                             |
| Images to PDF               | jpg-to-pdf          | JPG, PNG, WebP, GIF, BMP → PDF | U E   | fit / A4 / Letter, orientation, margins                                                                              |
| Merge PowerPoint            | merge-powerpoint    | PPTX → PPTX                    | U E O | organizer with slide previews; any slide to any position; blank slides; masters, themes, media, notes kept; editable |
| Merge Word                  | merge-word          | 2–30 DOCX → DOCX               | U E O | keep each document's formatting (section breaks) or match the first                                                  |
| Merge Excel                 | merge-excel         | 2–30 XLSX → XLSX               | U E O | values, formulas, styles, merges, widths; duplicate sheet names renamed                                              |
| Create ZIP                  | create-zip          | any → ZIP                      | U E   |                                                                                                                      |
| Extract Archive             | extract-zip         | ZIP, TAR, TAR.GZ, GZ → files   | U E   | path-traversal and bomb protection                                                                                   |
| CSV to JSON                 | csv-to-json         | CSV, TSV → JSON                | U E   | typed values                                                                                                         |
| JSON to YAML                | json-to-yaml        | JSON → YAML                    | U E   |                                                                                                                      |

## Implemented, engine-tested (no browser journey yet)

| Tool                                                                                   | Slug                                                                      | Tests | Notes                                                      |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----- | ---------------------------------------------------------- |
| Extract Pages, Delete Pages, Rotate PDF                                                | extract-pdf-pages, delete-pdf-pages, rotate-pdf                           | U     |                                                            |
| Add Page Numbers, Watermark PDF                                                        | add-page-numbers, watermark-pdf                                           | U     | Helvetica only (WinAnsi characters)                        |
| PDF Metadata Remover                                                                   | pdf-metadata                                                              | U     | Info dictionary and XMP removed                            |
| Remove Metadata (images)                                                               | remove-metadata                                                           | U     | lossless: pixels byte-identical; keeps ICC and orientation |
| Rotate & Flip Image                                                                    | rotate-image                                                              | U     | re-encodes the image                                       |
| Word to Text, Text to Word                                                             | word-to-text, text-to-word                                                | U O   |                                                            |
| Extract Images from Word, Clean Word, Find & Replace in Word                           | word-extract-images, word-remove-metadata, word-find-replace              | U O   | find/replace matches within a run only                     |
| PowerPoint to Text, Extract Media, Clean PowerPoint                                    | powerpoint-to-text, powerpoint-extract-images, powerpoint-remove-metadata | U     |                                                            |
| Consolidate Sheets, Excel to CSV/JSON, CSV/JSON to Excel, Organize Sheets, Clean Excel |                                                                           | U O   |                                                            |
| Merge ZIP Files                                                                        | merge-zip                                                                 | U     |                                                            |
| TSV↔CSV, JSON↔CSV, JSON↔XML, YAML to JSON, JSON Formatter, Clean CSV                   |                                                                           | U     | XML with entity declarations refused                       |

## Partial (works, with stated limits)

| Tool             | What's missing                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compress PDF     | Only JPEG (DCT) images in RGB or grey are re-encoded. CMYK, JPEG 2000, Flate-encoded images and fonts are not touched. Images with soft masks are re-encoded but not downscaled. Pages are never rasterised.                                                                                                                                                                                |
| Merge Word       | Footnotes, endnotes and comments of the 2nd and later documents are dropped (their references are removed so the file stays valid); the first document's theme and settings win; headers/footers of later documents are kept only in "keep formatting" mode via section breaks.                                                                                                             |
| Merge PowerPoint | Organizer previews are simplified drawings (charts, SmartArt, OLE, EMF/WMF, video and effects appear as labelled placeholders); the exported slides are the originals. Slides from a deck with a different slide size are not rescaled (a warning says so). Embedded OLE objects and charts are copied as parts but untested (Office COM on this machine could not create a chart fixture). |
| Merge PDF        | Bookmarks (outlines), working form fields, signatures and attachments are not carried over; the organizer and the result notes warn when a source has them. Rotation is PDF-only (slides can't be rotated).                                                                                                                                                                                 |
| Extract Archive  | 7z and RAR are detected but not extracted.                                                                                                                                                                                                                                                                                                                                                  |
| Images to PDF    | GIF uses the first frame only; BMP and GIF are converted to PNG first.                                                                                                                                                                                                                                                                                                                      |


## Office to PDF

Browser workers and compatible Node workflows share the local exporters. Chromium downloads were reopened and checked for page counts and expected text. Check the resulting PDF before sharing. Standard Western fonts and simplified layout can change pagination or omit unsupported drawing objects.

- Word to PDF supports DOCX paragraphs, basic tables, images and a single page style. Sections, lists, fields and floating content may differ.
- PowerPoint to PDF renders one page per slide using supported text, images, backgrounds and geometry. Check themes, custom paths, rotated objects, charts and SmartArt. Hidden slides are included.
- Excel to PDF uses cached values and basic table formatting. Select a sheet by name or leave it blank for visible sheets. Check hidden rows and columns, print area, margins, header rows, orientation and fit settings. Formulas are not recalculated.

The optional Windows Office adapter is a separate local command for trusted files. No Office files are sent to an external service.

Run `npm run office:pdf -- "C:/path/to/trusted-file.xlsx"` on Windows with desktop Microsoft Office installed and the corresponding app closed. Only supported DOCX, XLSX and PPTX are accepted. The adapter rejects external links and active content. It prints one selected worksheet (first by default). The native test reopened a one-page spreadsheet PDF and a four-page presentation PDF. Page counts do not establish visual fidelity. Word timed out and kept the staged input locked.

## Preview and Assistant limits

The comparison viewer uses the real before and after images, trial encodes or rendered PDF pages. The synchronized page view compares text strings for the current page. A match does not guarantee preservation of every font, link or layout. Media comparisons switch playback at the current time when both files are playable. Browser codec support varies.

The editor can add a fillable text field. A Chromium download was reopened to check the field value and a Unicode font mapping after editing Greek text. Local fallback fonts cover selected Latin, Greek and Cyrillic glyphs. Missing glyphs can still block export. Correcting OCR words adds searchable replacement text but does not clean an existing invisible text layer. Review the final page, especially tables, scans and colored backgrounds.

The Assistant suites passed 219 checks including 203 in the compound command fixture suite. The 31 + 23 slide browser test read the downloaded PPTX relationships and compared all labels. The original items at 48 and 5 ended at 41 and 17. Additional downloads verified Office to PDF, a two-step WebP resize to 1080px, and PDF compression below 200 KB.

PDF and PowerPoint tools reuse the organizer renderers. Word shows extracted text, Excel shows up to 100 rows and 25 columns per sheet, and archive previews list up to 300 entries with snippets for supported text files. Audio waveform decoding is optional for files up to 12 MB. Preview errors are independent of processing.

Assistant plans use local registries and workers. Browser tests covered original B04 moved to second, exact PDF/PPTX exports, range removal, undo, image compression and conversion, image width, DOCX and XLSX merges, ZIP after metadata removal, and PDF merge then compression. Complex references are limited to supported grammar. Recent sessions retain files and command history in memory, not unexported page rearrangements. Only saved workflow text persists across reloads.

## MCP

Official SDK stdio and authenticated HTTP tests passed. Inspector generated an eight-page merged PDF. The isolated ChatGPT widget produced a PNG in Chromium. No live client invocation or public integration approval was verified.

See [MCP setup](docs/MCP.md) for the native registry, transport restrictions and ChatGPT prototype.
Use discover to obtain the current operation IDs and schemas.
