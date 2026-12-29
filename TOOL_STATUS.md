# Tool status

## Structure-aware processing · 29 December 2026

Local branch `intelligent-workspace` continued from `4c7e218` and the
recovered working tree. `5e8895f` contains the CSV changes. `a0e5ece`
contains the engine and workspace changes. No release or push was made.
See [benchmarks and research](docs/STRUCTURE.md), [worker selection](docs/RUST.md)
and [remaining work](TASKS.md).

- Rust 1.88.0 passed formatting, Clippy with warnings denied for native
  and wasm32, and 30 workspace tests with the locked offline dependencies.
  `npm run rust:build` rebuilt the modules and `npm run rust:check` verified
  the five manifest hashes and ABI contracts.
- Node 22.18.0 passed 1,020 tests across 41 files with
  `node node_modules/vitest/vitest.mjs run --maxWorkers=1`. A subsequent
  seven-file run passed 43 tests against the final image and structure
  binaries. These 43 are included in the suite count. The initial
  `npm test` attempt picked up a parent Node 22.2.0 shim that lacks
  `process.getBuiltinModule` for PDF.js. The run also exposed CSV issues.
  After the CSV fixes the direct Node command avoided the shim and reduced
  timing contention. No parent installation was modified.
- TypeScript, ESLint and `npm run build` passed. The production build
  generated 83 pages. The last thumbnail change also passed a separate
  ESLint run. `node --import tsx scripts/test-mcp.ts` passed stdio and
  loopback HTTP checks.
- 41 distinct production Chromium cases passed across focused runs.
  The tests cover 20 Rust worker cases, five attachment cases, four
  structure cases, two history cases, three live workflows, five organizer
  cases and two PDF pipeline cases. The earlier full browser run belongs
  to the prior tree. Other browser engines were not tested in this pass.
- The first Excel test waited for a download when the original workbook
  was already optimal. Separate tests now verify that outcome and every
  part of an actual compressed workbook. The first playback run lost an
  edited thumbnail when scrolling. The final seven-case run passed after
  bounding retention to two placement thumbnails, including the unchanged
  playback regression, mobile retry, fitted pages, receipt text and pixels,
  PNG selection and both 60-page preview sizes.

## Recovery from 0664cc3

The prior working tree contained three valid WASM manifests. All three
rebuilt and passed ABI checks. The first native run passed 18 tests and
both Clippy targets. Rustfmt identified layout changes in two compression
tests, now formatted. Four worker contract suites passed 20 tests.
Browser acceptance is recorded separately in [the worker guide](docs/RUST.md).

## Phase 4 local verification · 27–28 December 2026

Both Rust workers are opt-in. See the [reference inventory](docs/ENGINE_INVENTORY.md),
[worker contracts](docs/RUST.md), [timings](docs/RUST_BENCHMARKS.md),
[memory measurements](docs/RUST_MEMORY.md) and [remaining work](TASKS.md).
There is no additional production command or deployment.

- Native Rust passed 12 tests, formatting and Clippy. Clippy also passed
  for the wasm32 entry points. The release modules passed digest, ABI,
  invalid-input and interoperability checks. Mutation loops cover 1,000
  invalid image plans, truncated streams and damaged GZIP members.
  These are deterministic tests, with sustained coverage-guided fuzzing
  still outstanding.
- Vitest passed all 909 tests in 29 files on the host. The sandbox hit
  the five-second timeout on the existing nested PDF Flate fixture.
  Unchanged on the host, that case passed in 692 ms in isolation and
  passed again in the full run. TypeScript and ESLint passed.
- The full Chromium pass on the image build had 223 passes, one
  environment-dependent skip and one timeout. The failing single-PDF test
  targeted the live composition download. It now uses the actual assistant
  download and checks the same ordered page widths after both removals
  and undo. All four tests in that file passed on repeat.
- The integrated build generated 83 static pages. Eleven focused Chromium
  cases passed, including lazy loading, MIME and cache headers, image
  fallback and cancellation, independent pixel and alpha checks, undo,
  multi-member GZIP output and rejection of a bad CRC. Three more TAR.GZ
  cases downloaded the correct named text file with the default decoder,
  the Rust decoder and a blocked WASM request. This is narrower than a
  fresh complete browser run.
- MCP stdio and HTTP checks passed during the image integration. The
  language evaluation ran 22 sets. The frozen holdout retained 1,040
  exact plans out of 1,376, with 16 incorrect Ready outcomes, 1.521 ms
  median and 5.537 ms P95. No language-model or prompt changes.
- OSV returned no matches for the 17 locked external Rust package
  versions at check time. The existing production npm audit reported two
  high entries through [unzipper](https://github.com/advisories/GHSA-2756-j7rr-9464)
  and ExcelJS, one moderate [uuid](https://github.com/advisories/GHSA-w5hq-g745-h8pq)
  and one low [Hono](https://github.com/advisories/GHSA-fchq-xxfc-3c5m).
  No npm dependency was changed. Audit results are point-in-time checks.

## Processing verification, 27 December 2026

- [Production browser checks](docs/PERFORMANCE.md) cover WebP, image batches,
  target compression, foreground extraction and local audio conversion.
- [Document exports](docs/PROFILE_DOCUMENTS.md) cover PDF, DOCX and PPTX.
  The resume retains editable text but still has significant line wrapping differences.
- [Attachment planning](docs/REGISTRY_AUDIT.md) and [browser exports](docs/REGISTRY_EXPORTS.md)
  are distinct checks. A matched intent alone does not guarantee a correct file.

## Premium workspace

- The composer supports file suggestions, keyboard selection and multi-line requests. Live PDF pages refit when the prompt grows. The organizer uses source thumbnails and groups page controls with the preview.
- PDF and image compression show presets, advanced effort and measured sizes. An unmet limit keeps the actual output available with a warning. See the [release checks](docs/RELEASE_QA.md).
- Audio and video share a compiled FFmpeg module across nearby jobs. Each job gets a fresh filesystem. Web Locks coordinate tabs where supported. Browsers without Web Locks schedule work within each tab.

## 2026-12-20 · Conversational reliability

- **Instructions.** `src/core/language` reads a request into typed steps (`src/core/plan.ts`). Files are found by name, kind, order, size, colour, or a word such as "it" or "the result". When two readings would give different files, it asks one question and offers the files as buttons. If any part isn't understood, nothing runs.
- **Colours** are measured from the picture's pixels, and only when a request mentions one. FileGPT can't recognise what a picture shows.
- **Running.** Every step works on the real output of the step before and is validated. A later failure keeps the finished steps. A missed size limit is shown as "Limit not reached" with the actual size, never as completed.
- **PDF size limits.** Pictures inside the PDF are re-encoded directly. Text and vector content stay as they are. Ten picture encodings meet a limit of 35% of the original size in `tests/unit/pdfTarget.test.ts`. The previous engine missed 8 of those 10.
- **Requests about content.** "Remove all blank pages", "remove duplicate slides" and "move the conclusion slide to the end" read the file, name the pages they found and can be undone. A page with a picture that can't be decoded never counts as blank. An unknown or ambiguous title changes nothing.
- **Remove Excel Rows** removes empty or repeated rows in place. Formulas, merges, filters, validations, tables, names and charts follow. It refuses sheets with pivot tables. Before, "delete empty rows" on a workbook removed its metadata instead.
- **PDF to Excel** copies the tables of a PDF, one per sheet. It doesn't read scans: use OCR PDF first.
- **PDF to Word** keeps a page without readable text as a picture and says so. Before, one photo page made the whole conversion fail.
- **Tool inventory.** [docs/CAPABILITIES.md](docs/CAPABILITIES.md) is generated from the registries. Of 73 operations, 67 can be started by typing. A unit test compiles one phrase for each. The other six need a drawing, a password or direct editing.

### Language accuracy

Measured on the typed plan, not on exported files.

| Phrases | When | Exact plan | Unnecessary question | Wrong operation |
| --- | --- | --- | --- | --- |
| Batch 1 (242) | first run | 93.8% | not recorded here | 0% |
| Batch 2 (115) | first run, unseen | 66.1% | 31.3% | 6.1% |
| Batch 3 (88) | first run, unseen | 63.6% | 38.9% | 4.5% |
| Holdout (108) | first run, frozen | 87.0% (94) | 14.9% | 0% |
| `unseen4` (107) | first run, before the 2026-12-22 changes | 67.3% (72) | see the evaluation | 0.9% (1) |
| `unseen5` (67) | first run, after them | 73.1% (49) | see the evaluation | 6.0% (4, of which 3 are label or scoring disputes) |

Details and later regression scores are in [docs/LANGUAGE_EVALUATION.md](docs/LANGUAGE_EVALUATION.md).

The development batches now pass completely because they were used for fixing. The holdout was used for fixes after its first run as well, so later scores don't measure new phrases. The first scorer gave the holdout 84.3% exact and 2.8% wrong. Three scoring errors were corrected with the engine unchanged. One author wrote both the engine and the holdout, so expect lower accuracy from real users. Batches 2 and 3 are the more cautious estimate.

### On-device model

No language model ships. On the [99 saved CPU requests](docs/LOCAL_MODEL_EVALUATION.md), the deterministic parser returned 82 exact answers and one incorrect executable plan. Qwen rewrites produced 62 exact answers and 28 incorrect executable plans. Structured output produced no executable steps. Restricting rewrites to clarifications still gave 22 incorrect executable plans.

### Limits

- Colour matching needs one colour to cover at least half of the visible pixels.
- Requests are understood in English only.
- Audio and video conversion slows down sharply when several run at once.
- Physical phones and desktop Office rendering were not tested in this round.

### Measurements

Production build in desktop Chromium on an 8-core Windows laptop, median of three runs, with other apps using under 25% of the processor before and after. Repeat with `npx tsx scripts/bench-workspace.ts http://localhost:3200`.

| What | Result |
| --- | --- |
| Reading an instruction (Node) | 100 ms the first time, then 4.2 ms |
| Home page ready to use | 695 ms |
| Scripts on first load | 387 KB, no engine or model files |
| Identifying a PDF and two photos | 1.3 s |
| Two inserted pages plus a 700 KB limit | 10.8 s, 4 image settings tried (15.1 s and 6 before skipping invisible quality steps) |
| The same request again after undo | 1.4 s |
| Longest main-thread task while working | 114 ms |

The reported requests A, B and D each ended at 670,165 bytes against 700 KB with both pictures on the requested pages. C ended at 282 KB against 300 KB.

## 2026-12-17 · Compression performance

- Profiled 9 Chromium workloads before and after on desktop and with CPU throttling. See [measurements](COMPRESSION_BENCHMARKS.md). Warm desktop JPEG processing fell from 13,998 to 11,689 ms and 56,470 to 36,987 ms with identical hashes. Warm 50-page PDF processing fell from 5,175 to 577 ms. The transparent PNG still needed two lossless encodes and rose from 6,159 to 6,830 ms.
- Added adaptive target bracketing, cached preview samples, bounded media reuse, worker expiry, device-aware image concurrency and compression effort controls. Checked all 53 PDF pages for native text and compared extracted Office parts. Live playback still uses recorded events and never blocks compression.
- Verification passed with 661 unit tests, a final 32-test compression rerun, 13 production Chromium tests, lint, TypeScript and a fresh production build. The MCP HTTP startup check failed during concurrent build work. The standalone rerun passed both stdio and HTTP without timeout changes.
- CPU throttling does not establish physical phone performance. Cold starts, particularly DOCX, remain variable. Benchmark actual mobile hardware before making mobile speed claims.

Updated 2026-12-17 against the code and the test suites. A tool is listed as available on the
site only when it is registered (`src/core/registry` for pixel tools, `src/core/docs/ops.ts` for
everything else) and its engine exists. Planned tools render as "Coming soon", have no page and
can't be run.

## FileGPT workspace · December 17

The homepage accepts drops and pasted files inside the composer. Open the attachment menu for selection and ordering. Click a file to preview it. Compatible tools follow the prompt. PDF and PowerPoint organizers use document-specific suggestions and support desktop and touch reordering.

“As page N” reserves a final position. “Before” and “after” refer to pages present when the command began. “Inside page N” places a picture on that page, with review when automatic placement risks covering content. For a single unqualified “add the image on page N” request, choose the intended operation. New pages use the surrounding visible dimensions or image dimensions at 96 pixels per inch with optional margins in points. Fit Page uses both viewport dimensions. Rendering is capped at 4,096 pixels on the long edge.

The preserving compressor can miss tight size limits. The dense 12-page fixture measured 78,108 bytes against 30 KB and 78,000 bytes on retry against 100 KB. The UI reports the actual size. PowerPoint previews simplify charts, fonts and effects. Browser tests check exported slide order and package contents. Physical-device touch testing and desktop Office rendering were outside this run.

**73 registered browser tools** including three limited-fidelity local Office exporters. All 12 entries in the planned list have a registered counterpart. The production directory showed no disabled planned tools.

## Live workspace · 2026-12-15

- **PDF composition.** Import one PDF and JPEG, PNG or WebP images on the homepage or in Assistant. Specify images by name or order, a page and optional placement. Inserting *on* a page overlays a picture. Inserting *as* a page creates a page. Ambiguous requests need clarification. Placement estimates free space from rendered pages. Check proposed positions on dense pages, faint content and decorative backgrounds. Manual controls support moving, resizing, rotating and deleting inserted images.
- **Export and recovery.** The browser rebuilds from the source, validates the output and measures actual bytes. The live path preserves text and vectors. If compression misses its target, download the best measured file, revise the limit or reduce picture resolution. Extreme compression is a separate manual choice in Compress PDF. Compare is available when the original and edited page counts match. History is local to the current session.
- **Live execution.** PDF composition records placement and processing events with Live, Fast and Instant playback. Pausing, skipping or replaying these events does not repeat edits. PDF and PPTX organizers animate committed thumbnail changes when targets are visible. Other engines retain their existing previews and progress. Full cursor playback for text replacement, crop, segmentation, compression, DOCX reconstruction, media and spreadsheet editing remains open. Comparison controls vary by tool.
- **Assistant** (replaced on 2026-12-20, see above)**.** A deterministic local parser resolves supported compound commands, common typos, ordinals, spatial instructions, named files, one image exclusion and contextual image edits. It checks operation schemas and file compatibility before starting a chain. Unsupported requests may need rephrasing. Arbitrary cross-format chains, video soundtrack replacement and unrestricted conversational references are unsupported. [WebLLM](https://webllm.mlc.ai/docs/user/basic_usage.html) was considered for optional inference. No model download, device-specific model selection or inference fallback ships in this version.
- **Registry and MCP.** `pdf-compose` requires the browser. `pptx-image` works in the browser and native MCP and inserts a single editable JPEG or PNG at the bottom right of one slide, optionally after merging decks. Check for overlap. Neither adapter sends files to an external service.
- **Export checks.** Chromium verified native text operators across 12 pages and the expected image colors on pages 2 and 7 in a 24,784-byte PDF. Replay preserved every byte. Moving the second image to page 8, resizing the first and undoing restored the 24,785-byte moved document byte for byte. Other downloads covered Office conversion into a combined PDF, editable Word output for extracted pages 2–3, WebP conversion with an excluded logo, and a merged PowerPoint containing the original JPEG on slide 3 only. The background removal, resize, WebP and ZIP chain produced a 300 × 250 WebP with verified transparent and opaque pixels inside the archive.

## Homepage and results

The homepage checks file contents before offering actions. Selecting a file name narrows the selection. Checkboxes combine files. Encrypted PDFs offer unlocking and archiving. Mixed inputs can be archived together. Compatible images and Office files can be converted locally before a PDF merge. Office conversion and PDF merge limitations below still apply.

Use All actions to switch tools. Result undo and redo, previous downloads, editor drafts and organizer layouts are held in the current page only. Start over clears this workspace. Download important changes before leaving. Passwords are never stored with saved workflows.

Audio Converter accepts a maximum size for lossy output. It budgets bitrate by duration, checks actual bytes and retries oversize encodes. WAV and FLAC do not support targets. Browser playback depends on available codecs.

## Additional tools and limits

| Tool | Browser support |
| --- | --- |
| Edit PDF | Click supported native runs or local English OCR words. The editor can rewrite isolated text runs and reuse eligible embedded glyphs, including supported rotated runs. Visual replacements can leave the original content recoverable. Never rely on them for secure redaction. Estimates can differ, especially with scans, unusual fonts and complex backgrounds. No general paragraph reflow. Fill writable single-line text fields, add text, highlights, rectangles, images and signatures. |
| Protect and Unlock PDF | Local qpdf WASM AES-256, owner settings and password verification. Permission enforcement varies by reader. |
| Crop Image | Drag, rotate and size JPEG, WebP and PNG crops. |
| Remove Background | U²-Net small in a reusable single-threaded WASM worker. JPEG, PNG and WebP downloads and failure recovery passed Chromium. Up to four images. Inspect fine details manually. |
| Assistant | Deterministic local plans with typo handling, compound actions, source-relative moves, swaps, alternating, duplication, insertion and range removal. Coordinated moves reserve distinct final positions using the initial selection. Use “then” for sequential references. Conflicting destinations require clarification. PDF and PPTX export order, follow-up, image target size, WebP conversion and undo passed Chromium. |
| OCR PDF | English and Spanish, upright image-only pages, searchable PDF and TXT. |
| PDF to Word | PDF.js and local OCR, editable paragraphs and frames, lists, merged tables, hyperlinks, positioned PNGs and JPEGs. Compare the exported DOCX with the PDF. Windows users can also check pagination with the optional Word adapter. |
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
| Compress PDF                | compress-pdf        | PDF → PDF                      | U E   | Lossless, High, Balanced, Extreme, image quality and custom target. Preset trials preserve text.      |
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
| Compress PDF     | qpdf stream rewriting and deduplication, eligible DCT and Flate images. Signed inputs are blocked. Explicit browser-only rasterization can remove text, forms, links and accessibility. |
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

The Assistant tests cover compound commands, misspellings and references to the current selection. The 31 + 23 slide browser test read the downloaded PPTX relationships and compared all labels. The original items at 48 and 5 ended at 41 and 17. Additional downloads verified Office to PDF, a two-step WebP resize to 1080px, and PDF compression below 200 KB.

PDF and PowerPoint tools reuse the organizer renderers. Word renders DOCX locally inside a sandboxed frame with a text fallback. Fonts and pagination can differ. Excel shows up to 100 rows and 25 columns per sheet, and archive previews list up to 300 entries with snippets for supported text files. Audio waveform decoding is optional for files up to 12 MB. Preview errors are independent of processing.

Assistant plans use local registries and workers. Browser tests covered original B04 moved to second, exact PDF/PPTX exports, range removal, undo, image compression and conversion, image width, DOCX and XLSX merges, ZIP after metadata removal, and PDF merge then compression. Complex references are limited to supported grammar. Recent sessions retain files and command history in memory, not unexported page rearrangements. Only saved workflow text persists across reloads.

## MCP

Official SDK stdio and authenticated HTTP tests passed. Inspector generated an eight-page merged PDF. The isolated ChatGPT widget produced a PNG in Chromium. No live client invocation or public integration approval was verified.

See [MCP setup](docs/MCP.md) for the native registry, transport restrictions and ChatGPT prototype.
Use discover to obtain the current operation IDs and schemas.

## PDF verification, December 2026

The TPSC browser conversion retained 12 pages in desktop Word, with 7 editable tables and 9 pictures. Text and cell changes survived reopening. Review OCR, including numbering, spacing and punctuation. The one-page LaTeX sample kept its page count with heavier substituted text. Native PDF editing retained the Latin Modern bold face on the tested heading. These checks use different export engines.

The Word and compression tools share document-operation contracts with Assistant and saved workflows. The MCP adapter supports native extraction and text-preserving compression. Local OCR in the app supports English and Spanish. The optional Windows command below uses the same trained data. Visual Copy requires the browser. The Word preview uses docx-preview 0.4.1 (Apache-2.0, JSZip) on FileForge-generated packages. Word may paginate differently.

Direct image optimization accepts compatible DeviceRGB and DeviceGray images without masks, custom decoding or predictor parameters. Gray samples are expanded to RGB for JPEG encoding. JPX, inline, masked and complex color resources remain in the preserving output. Page rendering is a separate opt-in fallback. Fonts are retained, with byte-identical streams eligible for sharing. The compressor does not subset existing font programs. The known qpdf WASM adapter runs in a dedicated worker and the Node adapter uses the same arguments. PyMuPDF and pdf2docx require a separate native runtime. MuPDF and Ghostscript distribution would require AGPL compliance or commercial licensing. None were added.

OCR classification uses PDF.js text, extraction anomalies and image bounds. Large photos can trigger recognition. Complex scripts, overlapping layouts, arbitrary rotations, exact original fonts, reading order and arbitrary tables are approximate. Recognized pages prioritize editable words over copying scans. Repeated unlinked headers and footers require matching positions and text. Page analysis caches up to 40 pages. OCR and rasterization are capped at 40 pages. Trial sizes for rasterized output are available at export only. See TASKS.md for measured results.

### Word export modes

Preserve layout uses the source line breaks and approximate row heights. Maximum editability allows text to reflow. Both use local OCR when needed. OCR conversion also recognizes pages with native text. On mixed pages it keeps native text and reads the image regions. The browser can correct small skews and reconstruct ruled tables, including some merged cells. Printed numbering stays literal to preserve restarts and skipped values. Some graphics, uncertain handwriting and unreadable serial numbers may remain small pictures. Check digits and merged cells against the original before using a scanned document.

Visual copy embeds a JPEG of each selected page in Word. Its text cannot be edited or searched. This browser mode accepts up to 40 selected pages and 80 MB of JPEG data. The side-by-side preview follows the exported page range and order. Microsoft Word can paginate differently from the browser preview.

### Comparing and validating editable output

Preserve layout is the default. FileForge keeps PDF.js viewport points from the top left, OCR line baselines, per-run metrics, colors, positions and source words. It writes ordinary Word paragraphs with measured indents and line spacing, page-relative frames for isolated or conflicting blocks, fixed grids with span and vertical merge properties, and independently selectable pictures. The writer uses 20 twips and 12,700 drawing units per point. Simple native rules and rectangular fills become positioned shapes. Maximum editability favors reflow. A changing header or page number can remain an ordinary text block.

The preview reads the downloaded package. Use the thumbnail strip and common zoom, then select Divider, Overlay or Difference for matching page sizes and section counts. Bright pixels in Difference include antialiasing and font substitution. The browser shows DOCX sections and reports possible overflow. It cannot determine final desktop pagination.

On Windows with Microsoft Word installed, run `npm run word:local -- "source.pdf" "new-review-folder" --edit-check` from the repository for trusted local files. Use `--spa` for Spanish. The command requires installed project dependencies including PDF.js's optional native canvas package and local OCR assets. It accepts up to 40 pages and 80 MB, with further raster limits. Choose a fresh folder. It contains document text, images, Word previews, per-pass reports and the selected `validated.docx`. Keep the folder private. No report or document is uploaded. The optional check edits a word and, when present, a table cell in a copy, saves and reopens it. It expects a Latin word at least three letters long.

The command compares actual Word print-layout renders with the original PDF and can try two further passes. It adjusts vertical placement by up to three points and horizontal fit on crowded lines, rejects changes to the exported text, and keeps the highest composite score. Review the flagged pages in `report.json`. The filename records that the tool ran validation, without guaranteeing that every threshold passed. Browser exports use the shared reconstruction directly. They do not invoke Office on the server or user's computer.

Fonts from full sfnt programs with unrestricted embedding flags and a character map can be embedded up to the package limit. A subset, Type 1 or raw CFF program is not reused. Substitution warnings, closely spaced columns, steep rotation, decorative vector artwork, handwriting, irregular border patterns and small table headings warrant inspection. Scans are deskewed before recognition. Pixel differences against the unrotated input therefore include intentional straightening. OCR accuracy must be checked separately.
