# Supported formats

Files are identified by **content**, not by name: magic bytes, the structure inside ZIP
containers (`[Content_Types].xml` plus `word/`, `ppt/` or `xl/`), and the shape of text
(`src/core/docs/kinds.ts`, `src/core/detect/signatures.ts`). A workbook renamed `.zip` is still
a workbook. The extension only breaks ties between text formats and between legacy Office files,
which share one container format.

| Format                        | Detected                  | Read by                                                    | Written by                                                                                                  |
| ----------------------------- | ------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **JPEG**                      | ✓                         | image tools, Images to PDF, metadata, rotate               | Convert, Resize, Compress, PDF to JPG, Rotate                                                               |
| **PNG**                       | ✓                         | same as JPEG                                               | Convert, Resize, Compress, PDF to PNG, Rotate                                                               |
| **WebP**                      | ✓                         | same as JPEG                                               | Convert, Resize, Compress, PDF to WebP, Rotate                                                              |
| GIF, BMP                      | ✓                         | Images to PDF (GIF: first frame)                           | –                                                                                                           |
| AVIF, HEIC, TIFF, SVG         | ✓                         | – (detected, then explained as unsupported)                | –                                                                                                           |
| **PDF**                       | ✓                         | every PDF tool (pdf-lib; PDF.js for rendering and text)    | Merge, Split, Organize, Extract, Delete, Rotate, Compress, Page numbers, Watermark, Metadata, Images to PDF |
| **DOCX**                      | ✓                         | Word tools                                                 | Merge Word, Text to Word, Compress, Clean, Find & Replace                                                   |
| **PPTX**                      | ✓                         | PowerPoint tools                                           | Merge PowerPoint, Compress, Clean                                                                           |
| **XLSX**                      | ✓                         | Excel tools (ExcelJS)                                      | Merge, Consolidate, Organize, Compress, Clean, CSV/JSON to Excel                                            |
| DOC, PPT, XLS (97–2003)       | ✓ (OLE2 container)        | –                                                          | –                                                                                                           |
| **ZIP**                       | ✓                         | Extract, Merge ZIP                                         | Create ZIP, Merge ZIP, "Download all"                                                                       |
| **TAR, GZIP, TAR.GZ**         | ✓                         | Extract                                                    | –                                                                                                           |
| 7z, RAR                       | ✓                         | –                                                          | –                                                                                                           |
| **CSV, TSV**                  | ✓ (delimiter consistency) | data and Excel tools (Papa Parse)                          | data tools, Excel to CSV                                                                                    |
| **JSON**                      | ✓ (parses)                | data and Excel tools                                       | data tools, Excel to JSON, extraction results                                                               |
| **XML**                       | ✓                         | XML to JSON (fast-xml-parser; entity declarations refused) | JSON to XML                                                                                                 |
| **YAML**                      | ✓                         | YAML to JSON (alias limit 100)                             | JSON to YAML                                                                                                |
| **TXT, Markdown**             | ✓                         | Text to Word, JSON Formatter                               | Word/PowerPoint/PDF to Text                                                                                 |
| HTML                          | ✓                         | –                                                          | –                                                                                                           |
| MP4, MOV, WebM, MKV, AVI      | ✓ (ftyp, EBML, RIFF)      | – (video tools planned)                                    | –                                                                                                           |
| MP3, WAV, Ogg, FLAC, M4A, AAC | ✓                         | – (audio tools planned)                                    | –                                                                                                           |

Bold = at least one working tool reads it.

## Compression

| Format         | Quality mode                        | Target size                       | How                                                                                                  |
| -------------- | ----------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------- |
| JPEG, WebP     | ✓ 1–100 %                           | ✓ quality search, then resolution | MozJPEG / libwebp; minimum quality and resolution respected; EXIF removed                            |
| PNG            | lossless only (resolution)          | ✓ by resolution                   | OxiPNG; no palette reduction yet                                                                     |
| PDF            | ✓ embedded photo quality + size cap | ✓ ladder search                   | re-encodes RGB/grey JPEG images; never rasterises pages                                              |
| PPTX/DOCX/XLSX | ✓ embedded photo quality + size cap | ✓ ladder search                   | JPEG re-encode, PNG lossless/resized, duplicate media stored once, deflate 9; content stays editable |
| ZIP            | Create ZIP level 0–9                | –                                 | fflate                                                                                               |
| Video, audio   | –                                   | –                                 | no encoder bundled (FFmpeg.wasm not included); Compress Video stays "Coming soon"                    |
| AVIF           | –                                   | –                                 | no AVIF encoder bundled                                                                              |

## Limits

| Limit                          | Value                                                                      | Where                                        |
| ------------------------------ | -------------------------------------------------------------------------- | -------------------------------------------- |
| Image input                    | 50 MB, 40 megapixels, 16,384 px per side                                   | `src/core/limits.ts`                         |
| Document, archive or data file | 500 MB per file, 1 GB per operation                                        | `src/core/limits.ts`                         |
| Archive extraction             | 5,000 entries, 1 GB uncompressed, ratio ≤ 250:1, no `..` or absolute paths | `ARCHIVE_LIMITS` in `src/engines/archive.ts` |
| Office packages                | the same ZIP bounds are checked before any part is read                    | `readPkg` in `src/engines/ooxml.ts`          |
| Rendered PDF page              | 40 megapixels (larger pages are scaled down)                               | `src/lib/pdfRender.ts`                       |
| Processing time                | 10 minutes per document job, then stopped                                  | `src/lib/docClient.ts`                       |

## Safety

- No file leaves the device. Engines run in a Web Worker or, for PDF.js rendering, on the page.
- XML is parsed without entity expansion; documents declaring entities are refused.
- External relationships in Office files (`TargetMode="External"`) are copied as text and never fetched.
- Macros are never executed. Macro-enabled packages (`.docm`, `.pptm`, `.xlsm`, detected by their VBA project part) are treated as plain ZIP files, so no Office tool processes or re-emits them.
- PowerPoint previews in the organizer are built from the slide XML in a worker: DOCTYPE refused, no entity expansion, external targets never fetched, embedded media shown only as local blob URLs (PNG, JPEG, GIF, BMP, WebP); scripts, OLE objects and macros are never run.
- Every output is validated before it can be downloaded: its signature matches its extension, PDFs re-open, Office packages have every relationship target and content type, and JSON parses.
