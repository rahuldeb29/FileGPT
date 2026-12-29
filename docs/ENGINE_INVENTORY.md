# Processing engines at ef819f3

This is the Phase 4 starting inventory on `intelligent-workspace`. The two registries in
[`operations.ts`](../src/core/registry/operations.ts) and [`ops.ts`](../src/core/docs/ops.ts)
define 73 operations. [Capabilities](CAPABILITIES.md) gives settings, formats, cardinality
and MCP exposure. [Export audit](REGISTRY_EXPORTS.md) records 71 first downloads.
The other two commands directed the user to a manual tool. A download checks less than
a full fidelity test. The [Graphify graph](../graphify-out/graph.json) identified
`runJob`, `runDocJob`, `runDocOp` and the encode pool. This table follows the actual
dispatchers, including page and dedicated worker routes.

## Reading the inventory

Each operation appears once in the tables. The letters describe the recommended
direction. A means a strong Rust candidate, B a specific component worth testing,
C keep the browser primitive, D retain a specialist implementation, E prefer a native
desktop engine for the stated workload. Complexity is the estimated effort to
reach parity, including validation. These judgments do not authorize changing a default.

Application code is TypeScript. Named JS packages run as JavaScript unless marked WASM.
The route column specifies both browser requirements and the buffer contract below.
The numbers are representative **input → first output bytes**. Inputs come from local
fixture lengths and the substitutions in [audit-exports.ts](../scripts/audit-exports.ts)
and [registry-matrix.ts](../tests/language/registry-matrix.ts). Outputs come from the
saved export audit. The fixtures have no historical hash manifest, so avoid using
these pairs to estimate savings. For generated sources, a question mark means the
original byte count was unavailable. Timing and memory samples below use their own
fixtures. An absent measurement means unknown for that operation, including cold
startup, latency, allocations, copies inside libraries, payload attribution and peak or
retained memory. Zero cannot be inferred.

### Images

| Operations | Route and implementation | Example bytes | Decision and limiting factor |
|---|---|---:|---|
| `convert-jpeg`, `convert-png`, `convert-webp` | I, worker/codecs, native decode, Canvas, jSquash MozJPEG, PNG, OxiPNG and libwebp WASM | PNG 109911 → 8144 JPEG, JPEG 1129385 → 4435634 PNG or 861174 WebP | D high. Keep deterministic codec options, alpha flattening and lossless modes. Native format support varies. OxiPNG already uses Rust. |
| `resize` | I, worker/runners, stepwise high-quality Canvas downscaling and same encoders | 1129385 → 138206 | A high. Compare resampling and fused transforms at equal quality including the cost of source pixel readback. Keep native EXIF-aware decode (C). |
| `compress-target` | I, core/compress/targetSize, sampled estimates, current-scale pixels and repeated codec calls | 1129385 → 202735 | B medium. Measure encoding separately from search. Fast JPEG may use native Canvas. Enforce the final byte check. |
| `image-crop`, `image-rotate` | W, doc.worker transformImage, Canvas crop, rotation, flip and jSquash | 1129385 → 984019 or 1501961 | A medium for combined pixel work. Coordinates are relative to the rotated image. Re-encoding JPEG and WebP is lossy. |
| `image-remove-metadata` | W, imagemeta, byte segments and new output, no decode | 1129385 → 1129385 | B low. Preserve JPEG orientation and ICC data. The full boundary copy could cost more than scanning markers. |
| `image-background` | S, mask, U²-Net small and ONNX Runtime Web WASM, Canvas PNG | 109911 → 13060 | D high for inference, B medium for normalization and alpha. Four images maximum. Inspect fine edges. |

### PDF and document layout

| Operations | Route and implementation | Example bytes | Decision and limiting factor |
|---|---|---:|---|
| `pdf-merge`, `pdf-split`, `pdf-organize`, `pdf-extract-pages`, `pdf-delete-pages`, `pdf-rotate` | W, pdf and pdfStructure, pdf-lib, page objects, separate serialized files | merge 4070 → 3251, split 2345 → 979 | B high. Page tree updates must preserve references, forms, links, fonts and signatures. Assistant deletion uses the organizer. |
| `pdf-page-numbers`, `pdf-watermark`, `pdf-remove-metadata`, `images-to-pdf` | W, pdf-lib, standard fonts and image embedding, bitmap conversion where needed | numbers 2345 → 3433, pictures 1239296 → 1234524 | B high. Preserve native text and geometry. GIF uses its first frame. |
| `pdf-compress` | K, pdf, pdfStructure, pdfImages, pdfPlacement, scanLayers, jbig2, pdf-lib, qpdf WASM and image codecs | 4780160 → 1042104 | B high for stream, duplicate and scan analysis. Whole document saves and decoded rasters dominate memory. Complex image resources may be skipped. Explicit raster mode also uses the page. |
| `pdf-compose` | P, lib/compose, pdf-lib snapshots, Canvas layers and PDF.js checks | 1131730 → 501132 | B high. Insert-as-page and overlay differ. Encoded layers share a 16 MiB command cache, but each committed snapshot still serializes. |
| `pdf-to-jpg`, `pdf-to-png`, `pdf-to-webp`, `pdf-to-text` | P, pdfRender, PDF.js, Canvas blob or UTF-8 text | 2345 → 28676, 70086, 13038 or 554 | D high for rendering, C for native encoding when supported. Page pixels depend on DPI. Text extraction cannot recover scanned text alone. |
| `pdf-edit` | P, pdfEdit, pdfPaint, pdfRuns, pdf-lib, fontkit, PDF.js | 2345 → manual | D high. Only supported runs and fonts are editable. This does not provide redaction. |
| `pdf-protect`, `pdf-unlock` | P plus dedicated qpdf WASM worker and virtual files | 2345 → 5208, generated ? → 4032 | D high. Keep password handling and independent reopen checks. |
| `pdf-ocr` | P, ocr, editOcr, Tesseract.js WASM, pdf-lib and invisible text layer | generated ? → 13410 | D high for recognition, B medium for deskew and thresholds. Skips native and mixed pages. Limit 40 pages per job. |
| `pdf-to-word`, `pdf-to-excel` | P, pdfAnalysis, pdfWord, word/* geometry and OOXML writer, optional OCR for Word, pdfTables and ExcelJS | 2345 → 3021, generated ? → 6578 | B high for glyph grouping, coordinates and table detection. Keep original extraction and editable output. Excel needs text. Resume line breaks are fragile. |

### Office

| Operations | Route and implementation | Example bytes | Decision and limiting factor |
|---|---|---:|---|
| `docx-merge`, `docx-to-text`, `txt-to-docx`, `docx-extract-images`, `docx-clean`, `docx-find-replace` | W, office and ooxml, fflate, XML strings and relationship maps | merge 103502 → 76108, text 52036 → 116 | B high. Preserve styles, relationships and unknown package parts. Text replacement depends on run boundaries. |
| `pptx-image`, `pptx-merge`, `pptx-to-text`, `pptx-extract-images`, `pptx-clean` | W, same package engine with slide selection and media references | merge 2070411 → 2054722, insertion 815945 → 719361 | B high. Preserve master, theme, slide order, notes and media references. Merge reads packages to count slides before copying. |
| `xlsx-clean`, `xlsx-remove-rows` | W, office and sheetRows, targeted ooxml changes | 7319 → 7243 or 7434 | B high. Row removal must update ranges, chart and formula references. |
| `xlsx-merge`, `xlsx-consolidate`, `xlsx-to-csv`, `xlsx-to-json`, `csv-to-xlsx`, `json-to-xlsx`, `xlsx-organize` | W, sheet, ExcelJS and Papa Parse, full workbook model | merge 13827 → 8014, CSV import 155 → 6729, organize manual | B high for tabular work. Merging omits macros, charts, images and pivots. Some exports resolve formulas to cached values. |
| `pptx-compress`, `docx-compress`, `xlsx-compress` | K, officeCompress, fflate and image codecs | 706034 → 185713, 52036 → 45739, repacked ? → 7419 | B high. Expanded package and serialized candidates coexist. Preserve editable XML and media links. |
| `docx-to-pdf`, `pptx-to-pdf`, `xlsx-to-pdf` | W, printOffice, ooxml, pptxPreview, ExcelJS and pdf-lib | 52036 → 105420, 706034 → 657063, 7319 → 1980 | E high for Office-equivalent pagination. Retain limited browser export, capped at 500 pages. Prior LibreOffice WASM probes failed, see [decisions](DECISIONS.md). |

### Archives, data and media

| Operations | Route and implementation | Example bytes | Decision and limiting factor |
|---|---|---:|---|
| `zip-create`, `zip-merge`, `archive-extract` | W, archive, synchronous fflate ZIP and gzip, local TAR reader | 1131730 → 1131717, 5760 → 5762, 2880 → 5 | A high. ZIP preflight checks 5000 entries, 1 GiB declared expansion and ratio over 250 for entries above 10 MiB. Validate actual expansion while inflating. Gzip ISIZE alone cannot enforce this. TAR copies regular files and skips links. |
| `csv-to-json`, `json-to-csv`, `tsv-to-csv`, `csv-to-tsv`, `csv-clean` | W, data, Papa Parse, UTF-8 strings, row arrays, optional deduplication | 155 → 392, 233 → 86, 25 → 28, 155 → 158 or 128 | A medium. Stream rows where possible. Preserve quotes, delimiters, headers, typing and duplicate policy. |
| `json-to-xml`, `xml-to-json`, `yaml-to-json`, `json-to-yaml`, `json-format` | W, data, native JSON, fast-xml-parser and yaml | 233 → 329, 157 → 251, 77 → 136, 233 → 135 or 234 | B high for large inputs. Parsed trees, flattened objects and strings coexist. Keep XML entity rejection, YAML alias limits and key ordering. |
| `audio-convert`, `video-compress`, `video-convert` | M, transcode and FFmpeg core WASM, FFprobe, virtual files | 176478 → 33062, 62417 → 61751 or 81755 | D high. Retain codec coverage, verify retries against target bytes. 100 MiB inputs, 9 MP frames and one-hour limit. E for workloads beyond browser budgets. |

## Browser routes, allocations and ownership

The source paths below describe logical copies visible in the code. Transfer detaches
a buffer. It does not eliminate decoder, Blob, library heap or WASM copies. Exact
allocation counts, memory high-water marks per worker and OS reclamation are unmeasured.
The [assistant](../src/lib/assistant.ts) keeps the original File and scopes read sharing
to a stage. Outputs and retained undo versions can coexist. The image limits are 50 MiB,
40 million pixels and 16384 per side. General document checks allow 500 MiB each and
1 GiB combined. These limits are independent of browser memory availability.

| Route | Browser prerequisites and copy sites |
|---|---|
| I | Module worker, createImageBitmap, OffscreenCanvas 2D and WASM for jSquash. A fresh input read transfers through [workerClient](../src/lib/workerClient.ts). The worker creates a Blob, bitmap, intermediate canvases for large reductions, final canvas and RGBA readback (4 × output pixels). Encoders may copy into linear memory. OxiPNG output has an explicit slice. Output transfers back after validation decode. Eligible small workers expire after 30 seconds. |
| W | [docClient](../src/lib/docClient.ts) structured-clones the input bytes once per ordinary document job. [doc.worker](../src/worker/doc.worker.ts) transfers output buffers. Work needs a module worker, plus Canvas and WASM for image paths. OOXML inflates into a map of pieces, XML strings and a new ZIP. ExcelJS additionally slices the input before workbook load. PDF mutations hold parsed objects and serialization buffers. Most jobs terminate their worker on completion. |
| K | Same document runtime with one explicit input slice then transfer, byte comparison against the previous input and 30-second idle reuse after success. Media cache budget is 64 or 192 MiB by device hint. The PDF raster session separately allows 128 MiB. Office schedules up to 12000000 picture bytes concurrently. Nested encode helpers copy RGBA before transfer to permit retry. None of these local budgets bounds total resident memory. |
| P | DOM and PDF.js for page paths. [pdfRender](../src/lib/pdfRender.ts) slices input before PDF.js worker transfer. Canvas rendering holds page pixels plus encoded output. Geometry paths may also retain a pdf-lib object graph. qpdf structured-clones bytes, writes its filesystem and transfers the result. OCR additionally uses Tesseract workers and trained data. |
| S | Module worker, Canvas and one-thread ONNX WASM. [cutoutClient](../src/lib/cutoutClient.ts) clones inputs. Worker reuses a session. Normalization allocates 320 × 320 × 3 floats (1228800 bytes), before mask, full-resolution canvas and PNG. Output transfers back. No WebGPU requirement. |
| M | Module worker and WASM. [mediaClient](../src/lib/mediaClient.ts) clones input, queues locally and uses Web Locks where available. Each probe or encode can write another in-memory file. [Worker](../public/convert-media.worker.js) reuses the compiled module, creates new instances and transfers the result. Idle expiry is 60 seconds. |

Chromium is the browser with export evidence in this baseline. Compatibility in Edge,
Firefox, WebKit and physical mobile browsers is unmeasured here. No path requires
cross-origin isolation for the chosen single-threaded codecs. The separate
[MCP service](MCP.md) uses Node worker processes and a sharp platform for images.
Its memory and performance are independent of browser execution.

## Existing measurement ledger

These are historical controls from the Windows Ryzen 7 3700U profile, not new Phase 4
measurements. First use includes lazy initialization. Repeat values are subsequent runs.
The three-sample median includes first use. There is insufficient evidence for p95.

| Chromium 159 assistant workload | Input → output bytes | First / repeats, ms | Median ms |
|---|---:|---:|---:|
| PNG to WebP | 1010350 → 239240 | 1592 / 947, 468 | 947 |
| Synthetic JPEG under 5 MiB | 9229021 → 5179486 | 24552 / 28498, 29212 | 28498 |
| Convert 20 JPEGs | 2308733 → 2298170 | 3175 / 2045, 2072 | 2072 |
| Resize 50 JPEGs | 5771493 → 2248492 | 10576 / 7377, 4602 | 7377 |
| Background removal | 600 × 500 → 23961 | 6638 / 3981, 3466 | 3981 |
| WAV to MP3 | 176478 → 33062 | 3560 / 287, 285 | 287 |

[Performance](PERFORMANCE.md) and [media fixtures](PROFILE_MEDIA.md) include command
handling through export availability. The former resize median was 6255 ms. Contention
and a wide range make the cause uncertain. The workspace insert-and-compress journey
measured 6365 ms first and 2148 ms repeat, 38 and 34 MiB sampled page JS heap peaks
and 24 MiB afterward, excluding workers, GPU and other native memory. The earlier
[isolated Chromium worker runs](../COMPRESSION_BENCHMARKS.md) recorded cold/warm
PNG optimization at 8651/6830 ms (6682427 → 1784250 bytes), PPTX compression at
3668/524 ms (706034 → 173435), DOCX compression at 2330/226 ms (52036 → 45739).
Those runs observed up to about 624 MiB process working set across cases.

| Node with sharp, repeat profile | First / repeats, ms | Median ms | Highest sampled process RSS MiB | Output bytes |
|---|---:|---:|---:|---:|
| Photo PDF, 4780160 bytes | 7468 / 2487, 2612 | 2612 | 492 | 385513 |
| 18-page scan, 20489116 bytes | 53219 / 3536, 3348 | 3536 | 627 | 895219 |
| Digital PDF, 244613 bytes | 1301 / 101, 115 | 115 | 348 | 238227 |
| Resume to DOCX | 5829 / 344, 350 | 350 | 418 | 3672 |
| Report to DOCX | 3180 / 1660, 1008 | 1660 | 442 | 7552 |
| PDF merge and reorder | 58 / 49, 35 | 49 | 383 | 3250 |
| Delete, rotate and compress | 91 / 121, 99 | 99 | 281 | 1980 |
| Deck merge | 321 / 156, 149 | 156 | 394 | 2054722 |

[Document profile](PROFILE_DOCUMENTS.md) samples shared process RSS at boundaries
and 10 ms intervals. It can miss synchronous peaks. Only the first workload starts a
fresh process. Word rendering retained 387/387 resume words but just 21.6% of lines
intact. These are controls for future layout tests. No conclusion about browser
memory or a Rust implementation follows from Node measurements.

## Payload and supporting engines

These byte counts are observations from the installed pre-migration Next build
`7hAJ7asJQRCNnNJYPGkCY` and local public assets. They describe files on disk.
Dynamic chunks can contain other code or appear in multiple routes. Avoid adding
these numbers to estimate transfer. The earlier home measurement was 418 KiB of
scripts transferred with no model or WASM requests.

| Asset group | Observed bytes and scope |
|---|---|
| Image WASM in .next/static | MozJPEG 251524, OxiPNG 164172, PNG 181088, WebP 281261 scalar or 345584 SIMD. |
| PDF | PDF.js client chunk 447205 and worker chunk 1189199. PDFRawStream and fontkit references share a 386184-byte chunk. Public JBIG2 103671, OpenJPEG 220817, qcms 96589 and qpdf 1334286 WASM. Font and CMap assets vary. |
| Office and data | ExcelJS chunk 930830, DOCX preview chunk 224137, data chunk containing Papa Parse and the row parser 141074. Archive and package helpers recur across chunks. Standalone fflate contribution unknown. |
| OCR | Tesseract LSTM core JS with embedded WASM 3896484, SIMD 3899472 or relaxed SIMD 3905767. English and Spanish gzipped data 2952873 and 2100190. |
| Segmentation | ORT SIMD WASM 14848852 and verified model 4574861. The asset script selects the CPU runtime. |
| Media | FFmpeg WASM 32232419 plus core JS 111804. |

To reproduce asset attribution, inspect file lengths under `.next/static` and `public`.
Identify JS chunks using the strings PDFDocumentProxy, WorkerMessageHandler, PDFRawStream,
ExcelJS, DocumentParser and MissingQuotes. Recheck after rebuilding.

Supporting paths share the costs above. Format detection and output validation read
signatures and headers in TS (C, low, up to 1 MiB detection read). Compression estimates
reuse a bitmap and encode whole images or sampled tiles in estimate.worker (B, medium).
PDF and Office estimates run real document trials. The organizer and previews use
PDF.js, pptxPreview.worker, sandboxed docx-preview, ExcelJS, ZIP listings and optional
native audio decoding (D for document renderers, C for browser media, high visual parity
cost). The language interpreter, operation registry, zod schemas, workflow compiler
and history stay in TS (C, high semantic risk). [Node parser measurements](PERFORMANCE.md)
range from 0.69 to 4.26 ms warm median. No model, extra runtime or Rust boundary is
justified for interpreting these commands on that evidence.
