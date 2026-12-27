# Graph Report - FileForge  (2026-12-24)

## Processing update, 27 December 2026

The generated graph below predates the following changes. For the current
workspace execution path follow `src/lib/assistant.ts` to `processingQueue.ts`,
`workerClient.ts` and `docClient.ts`. The PDF layer cache lives inside
`src/lib/compose.ts`. Follow composer identities from `mentionDraft.ts` through
`HomeWorkspace.tsx`, `language/tokens.ts`, `language/interpret.ts` and
`core/workflow.ts`. See [benchmarks](../docs/PERFORMANCE.md) and the
[independent evaluation](../docs/HOLDOUT.md). The graph counts are unchanged.

## Corpus Check
- 409 files · ~349,094 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 45 file(s) not represented in the graph (top: .ttf 26, .otf 7, .log 7)

## Summary
- 3270 nodes · 9709 edges · 108 communities (95 shown, 13 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 417 edges (avg confidence: 0.86)
- Token cost: 96,143 input · 0 output

## Community Hubs (Navigation)
- Word Layout and Scan Reconstruction
- Home and Live Workspace
- PDF Engine
- Language Interpreter World
- Image Job Client and Errors
- Navigation, Search and Icons
- Language Evaluation and Scoring
- Office Package Merge and Compression
- File Kinds and Engine Checks
- PDF Text Editing
- Document Job Engine
- PowerPoint Preview Parser
- Word Page Layout and Tables
- Workbench and Configuration Panel
- Catalog and Tool Pages
- PDF to Word Engine
- Document Workbench
- Word Fidelity Python Scripts
- Command Bar and File Ingest
- Archive Engine and Job Failures
- Word Shapes and Page Writer
- Organizer Dialogs and Thumbnails
- Document Organizer UI
- Package Dependencies
- Tool Status and Architecture Docs
- Reliability Test Fixtures
- Plan Interpretation and Revision
- Document and Image Comparison
- Document Worker and Encode Pool
- Language Lexicon and Tokens
- Estimate Worker and Target Size
- Compression Controls UI
- Assistant Plan Runner
- Workflow Compiler and Descriptions
- Image Codecs and Runners
- Organizer State and Commands
- File Signatures and Dimensions
- Word Document Assembly
- Document Organizer Actions
- Package Scripts
- Placement and Amount Grammar
- PDF Page Reading for Word
- Browser Test Suite
- Plan Model and Layers
- Parser Core
- Word Run Writer
- Design System Direction
- Word Benchmark Harness
- Image Size Estimates
- Word Font Matching
- Product Principles and Positioning
- Development Dependencies
- MCP Server
- Word Fidelity Scoring
- Request Reader Tokens
- TypeScript Config
- Architecture Decision Records
- Document Journey Tests
- Data and CSV Engine
- Organizer Browser Tests
- Agent Notes and Operations Docs
- Capability Matrix
- Language Evaluation Docs and Web Benchmark
- Compression Benchmark Scripts
- Office Printing
- Media Benchmarks and Asset Scripts
- Document Operation Definitions
- Vocabulary Reader and Rewording
- Organizer Adapters and Slide View
- MCP Widget and Live Tests
- Word Scan Content
- Media Transcoding
- Image Worker and PDF Security
- Verb Command Grammar
- PDF Organizer Adapter
- PDF Image Decoding
- Operation Parameter Forms
- Spreadsheet Engine
- Workspace Attachments
- Background Removal Model
- Operation Registry
- Document Fixture Generator
- Organizer Page Plan
- MCP Integration Page
- Layer Playback
- Typography Tests
- Background Removal
- Font Licences and Families
- Thumbnail Handlers
- Inline Workspace Handle
- Word Line Joining
- Media Worker
- Image Fixture Generator
- Organizer Order Motion
- ExcelJS and Delivery Notes
- OCR Recognition
- PDF Target Size Aim
- PDF Word Paragraph Output
- Word Preview Positioning
- Office Image Codec
- FFmpeg Type Declarations

## God Nodes (most connected - your core abstractions)
1. `jobError()` - 99 edges
2. `JobFailure` - 90 edges
3. `DocumentOrganizer()` - 80 edges
4. `formatBytes()` - 72 edges
5. `stem()` - 66 edges
6. `World` - 57 edges
7. `pdf-lib` - 56 edges
8. `react` - 48 edges
9. `Trouble` - 47 edges
10. `HomeWorkspace()` - 45 edges

## Surprising Connections (you probably didn't know these)
- `Tool index` --conceptually_related_to--> `ToolGrid()`  [INFERRED]
  DESIGN.md → src/app/components/ToolGrid.tsx
- `PDF conversion and compression verification` --references--> `LaTeX résumé fixture (fixtures-resume.pdf)`  [INFERRED]
  TASKS.md → tests/fixtures-resume.pdf
- `Swatches` --conceptually_related_to--> `CategoryFilter()`  [INFERRED]
  DESIGN.md → src/app/components/CategoryFilter.tsx
- `Detect, then suggest` --rationale_for--> `OperationSelector()`  [INFERRED]
  DESIGN.md → src/app/components/OperationSelector.tsx
- `Drop zone comes first` --rationale_for--> `UniversalDropzone()`  [INFERRED]
  DESIGN.md → src/app/components/UniversalDropzone.tsx

## Import Cycles
- 3-file cycle: `src/app/components/DocWorkbench.tsx -> src/app/components/organizer/DocumentOrganizer.tsx -> src/app/components/organizer/ExportPanel.tsx -> src/app/components/DocWorkbench.tsx`

## Hyperedges (group relationships)
- **First-run language evaluation sets** — docs_language_evaluation_unseen4, docs_language_evaluation_unseen5, docs_language_evaluation_unseen6, docs_language_evaluation_unseen7, docs_language_evaluation_first_run_rule, docs_language_evaluation_regression_scores [EXTRACTED 1.00]
- **Swatch book visual system** — design_field, design_sheet, design_swatches, design_file_fan, design_tool_index, design_file_type_colours [EXTRACTED 1.00]
- **Maintained WASM codec strategy** — docs_decisions_adr_004, docs_decisions_adr_005, docs_decisions_rust_wasm_review, docs_decisions_mozjpeg_scan_search, docs_decisions_fewer_encoding_passes, src_worker_codecs [INFERRED 0.85]
- **PDF to Word fidelity measurement** — tasks_word_fidelity_review, tasks_word_measurement_protocol, tasks_alternative_word_engines, tool_status_word_export_modes, tool_status_word_local_validation [INFERRED 0.85]
- **Validated, measured output as a trust guarantee** — claude_real_processing_only, design_no_fabricated_numbers, docs_decisions_adr_008, supported_formats_safety, docs_architecture_document_operations [INFERRED 0.85]
- **Ask instead of running a half-understood request** — claude_no_partial_requests, product_half_understood_request_asks, tool_status_typed_instructions, docs_local_model_evaluation_deterministic_parser [INFERRED 0.95]

## Communities (108 total, 13 thin omitted)

### Community 0 - "Word Layout and Scan Reconstruction"
Cohesion: 0.05
Nodes (66): Box, Run, Options, contains(), detectGrids(), detectRules(), isLine(), estimateTilt() (+58 more)

### Community 1 - "Home and Live Workspace"
Cohesion: 0.05
Nodes (70): Ready, FilePreview(), artifactId(), blank, describe(), DocumentTool, Edited, empty (+62 more)

### Community 2 - "PDF Engine"
Cohesion: 0.06
Nodes (65): Page/slide organizer: state is the export plan, parsePages(), inParallel(), addPageNumbers(), addWatermark(), bitsPerPixel(), buildFromDocs(), buildFromPlan() (+57 more)

### Community 3 - "Language Interpreter World"
Cohesion: 0.13
Nodes (20): Ask, picture(), span(), spec(), World, can(), mergeable(), put() (+12 more)

### Community 4 - "Image Job Client and Errors"
Cohesion: 0.07
Nodes (41): Image job data flow, Worker protocol v1, WorkbenchProps, WorkbenchState, isJobError(), JobError, JobErrorCode, JobProgress (+33 more)

### Community 5 - "Navigation, Search and Icons"
Cohesion: 0.06
Nodes (49): nextConfig, next, categoryLabel(), searchTools(), FileGptLogo(), FileQueue(), Footer(), HashLink() (+41 more)

### Community 6 - "Language Evaluation and Scoring"
Cohesion: 0.05
Nodes (56): asked, groups, abstain(), baseline, [baselinePath, rewritePath, jsonPath], { human3: cases }, hybrid, json (+48 more)

### Community 7 - "Office Package Merge and Compression"
Cohesion: 0.10
Nodes (66): makeDecks(), text(), CompressLevel, addBlankSlide(), blankLayout(), cleanOffice(), CopyCtx, copyPart() (+58 more)

### Community 8 - "File Kinds and Engine Checks"
Cohesion: 0.06
Nodes (42): media(), officePdf(), printSettings, nodePlatform, fflate, vitest, fx(), kb() (+34 more)

### Community 9 - "PDF Text Editing"
Cohesion: 0.06
Nodes (53): @pdf-lib/fontkit@1.1.1, @pdf-lib/fontkit, test(), LayersIcon(), RedoIcon(), UndoIcon(), modes, PdfEditor() (+45 more)

### Community 10 - "Document Job Engine"
Cohesion: 0.08
Nodes (48): ValidationReport, DocOp, docOp(), clearArea(), overlaps(), documentCompression(), EXPECTED, RunInput (+40 more)

### Community 11 - "PowerPoint Preview Parser"
Cohesion: 0.09
Nodes (60): all(), at(), background(), Box, buildPptxPreview(), child(), collectText(), colorOf() (+52 more)

### Community 12 - "Word Page Layout and Tables"
Cohesion: 0.07
Nodes (55): Align, attachRules(), columnSplit(), Context, flow(), flush(), heal(), independent() (+47 more)

### Community 13 - "Workbench and Configuration Panel"
Cohesion: 0.07
Nodes (46): Component inventory, Document workspace layout, categoryForFile(), PLANNED_TOOLS, toolForOperation(), compressInput(), CompressionOptions(), choose() (+38 more)

### Community 14 - "Catalog and Tool Pages"
Cohesion: 0.07
Nodes (51): ALL_TOOLS, AVAILABLE_TOOLS, AvailableBase, AvailableTool, CatalogTool, CATEGORIES, DOC_TOOLS, DocTool (+43 more)

### Community 15 - "PDF to Word Engine"
Cohesion: 0.08
Nodes (39): readPdf(), pdf-lib, pdfjs-dist, main(), test(), test(), main(), layerWriter() (+31 more)

### Community 16 - "Document Workbench"
Cohesion: 0.07
Nodes (46): toolForDocOp(), Box, CropPanel(), DocProgress(), DocumentPreview, DocWorkbench(), backToSettings(), clearUrls() (+38 more)

### Community 17 - "Word Fidelity Python Scripts"
Cohesion: 0.05
Nodes (16): docx(), gray(), match(), norm(), overlap(), pictures(), visual(), words() (+8 more)

### Community 18 - "Command Bar and File Ingest"
Cohesion: 0.07
Nodes (31): Single file ingestion path, Page(), Assistant(), saveCommand(), CommandBar(), completions(), NOTHING, Run (+23 more)

### Community 19 - "Archive Engine and Job Failures"
Cohesion: 0.09
Nodes (42): jobError(), JobFailure, invalid(), parseRanges(), checkZipBounds(), createZip(), extractArchive(), extractZipEntries() (+34 more)

### Community 20 - "Word Shapes and Page Writer"
Cohesion: 0.10
Nodes (33): ColumnsNode, Line, Node, Image, anchored(), emu(), geometry(), point() (+25 more)

### Community 21 - "Organizer Dialogs and Thumbnails"
Cohesion: 0.13
Nodes (44): @dnd-kit/sortable, itemLabel(), useOrg(), cap(), ImportDialog(), LargePreview(), MoveDialog(), PreviewDialog() (+36 more)

### Community 22 - "Document Organizer UI"
Cohesion: 0.07
Nodes (34): OrganizerContext, OrgCtx, PendingImport, Cols, COLS, Dialog, Dims, doRedo() (+26 more)

### Community 23 - "Package Dependencies"
Cohesion: 0.06
Nodes (45): dependencies, @dnd-kit/core@^6.3.1, @dnd-kit/sortable@^10.0.0, @dnd-kit/utilities@^3.2.2, docx-preview@^0.4.1, fast-xml-parser@^5.12.1, fflate@^0.8.4, @ffmpeg/core@^0.12.10 (+37 more)

### Community 24 - "Tool Status and Architecture Docs"
Cohesion: 0.07
Nodes (38): Codec comparison, Before/after engine benchmarks, Four reported requests (A, B, C, D), Third-party distribution and licence notes, Extension points, Local Tesseract OCR, FFmpeg media worker, PDF content-stream editing (+30 more)

### Community 25 - "Reliability Test Fixtures"
Cohesion: 0.08
Nodes (30): [base = "http://127.0.0.1:3200", out = "shots", only = ""], file(), main(), run(), rows, Up, bases, main() (+22 more)

### Community 26 - "Plan Interpretation and Revision"
Cohesion: 0.08
Nodes (32): submit(), ACTS(), Context, contradiction(), corrected(), named(), DOCS, interpret() (+24 more)

### Community 27 - "Document and Image Comparison"
Cohesion: 0.09
Nodes (28): react, CompareSlider(), CutoutCompare(), Content(), DocumentPreview(), OfficeThumb(), Pages(), PdfFileCanvas (+20 more)

### Community 28 - "Document Worker and Encode Pool"
Cohesion: 0.08
Nodes (34): mosaicSquares(), sampleCell(), browserQpdf(), abort(), finish(), EncodeOptions, bitmap(), decoded() (+26 more)

### Community 29 - "Language Lexicon and Tokens"
Cohesion: 0.08
Nodes (35): AUDIO, CANNOT, COMMON, correct(), distance(), IMAGE_KINDS, known(), letters() (+27 more)

### Community 30 - "Estimate Worker and Target Size"
Cohesion: 0.08
Nodes (34): Compression presets, Compression estimates from trial encodes, extrapolateFromTiles(), sampleTiles(), trimSquares(), Effort, EncodeAttempt, LOSSLESS_QUALITY (+26 more)

### Community 31 - "Compression Controls UI"
Cohesion: 0.10
Nodes (31): CompressionEffort(), ImageCompressControls(), LOSSY, ModeSwitch(), QualitySlider(), RangeRow(), segClass(), SelectRow() (+23 more)

### Community 32 - "Assistant Plan Runner"
Cohesion: 0.09
Nodes (29): dominantColor(), name(), arrange(), pdfPlan(), pptxPlan(), sequence(), deckOf(), measured() (+21 more)

### Community 33 - "Workflow Compiler and Descriptions"
Cohesion: 0.11
Nodes (30): isImageFormat(), opAcceptsFiles(), describePlan(), describeStep(), pages(), names(), nth(), sizeText() (+22 more)

### Community 34 - "Image Codecs and Runners"
Cohesion: 0.09
Nodes (31): opened(), zod, mosaic(), JobStage, compressTarget, compressTargetParams, computeResize(), convertJpegParams (+23 more)

### Community 35 - "Organizer State and Commands"
Cohesion: 0.12
Nodes (30): organize(), originals(), addSource(), clamp(), dropPosition(), duplicateItems(), inOrder(), insertItems() (+22 more)

### Community 36 - "File Signatures and Dimensions"
Cohesion: 0.12
Nodes (28): DetectionWarning, DetectionWarningCode, Dimensions, FileKind, FormatInfo, IMAGE_FORMATS, detectBlob(), detectFile() (+20 more)

### Community 37 - "Word Document Assembly"
Cohesion: 0.09
Nodes (25): buildDocument(), closing(), BuildOptions, commonLook(), fingerprint(), Media, sectionXml(), stylesXml() (+17 more)

### Community 38 - "Document Organizer Actions"
Cohesion: 0.16
Nodes (28): Page/slide organizer layout, cap(), DocumentOrganizer(), apply(), backToOrganizer(), clearUrls(), doDelete(), doDuplicate() (+20 more)

### Community 39 - "Package Scripts"
Cohesion: 0.06
Nodes (33): scripts, assets, bench:docs, build, dev, fixtures, fixtures:docs, fixtures:media (+25 more)

### Community 40 - "Placement and Amount Grammar"
Cohesion: 0.20
Nodes (25): amount(), anchor(), anchorAt(), bareSpot(), become(), copy(), crop(), docNoun() (+17 more)

### Community 41 - "PDF Page Reading for Word"
Cohesion: 0.11
Nodes (26): readableFont(), along(), at(), bounds(), Box, capitals, Char, convert() (+18 more)

### Community 42 - "Browser Test Suite"
Cohesion: 0.08
Nodes (16): @playwright/test, at(), main(), middle(), runs, sets, DOCS, FIX (+8 more)

### Community 43 - "Plan Model and Layers"
Cohesion: 0.11
Nodes (23): parseCommand(), imageStep, ImageStep, placement, Placement, Change, DocumentState, fit() (+15 more)

### Community 44 - "Parser Core"
Cohesion: 0.08
Nodes (28): ANCHOR_PHRASES, anchorOf(), ANCHORS, becomes(), BELONGS, Body, clean(), CLOCK (+20 more)

### Community 45 - "Word Run Writer"
Cohesion: 0.14
Nodes (14): naturalWidth(), Para, Word, addText(), clean(), fits(), Numbering, runProps() (+6 more)

### Community 46 - "Design System Direction"
Cohesion: 0.10
Nodes (19): Accessibility requirements, Field, File fan, File-type colours, Sheet, Swatches, Design tokens, Tool index (+11 more)

### Community 47 - "Word Benchmark Harness"
Cohesion: 0.13
Nodes (19): main(), Case, cases(), font(), job(), latin, lorem, makeCases() (+11 more)

### Community 48 - "Image Size Estimates"
Cohesion: 0.14
Nodes (16): CompressPreview(), curveKey(), EstimateSettings, ImageEstimate, probeKey(), ProbeView, useImageEstimate(), CurvePoint (+8 more)

### Community 49 - "Word Font Matching"
Cohesion: 0.10
Nodes (17): assetWidth(), chooseFont(), Latin, nearest(), OFFICE, Parsed, parsed, spaces (+9 more)

### Community 50 - "Product Principles and Positioning"
Cohesion: 0.09
Nodes (14): Layered architecture and dependency rule, Authenticated loopback HTTP transport, FileGPT local MCP server, tsx@^4.23.15, Accessibility & Inclusion, Brand Commitments, Evidence on Hand, Operating Context (+6 more)

### Community 51 - "Development Dependencies"
Cohesion: 0.08
Nodes (25): eslintConfig, devDependencies, eslint@^10, eslint-config-next@16.5.1, @playwright/test@^1.65.2, prettier@^3.10.2, sharp@^0.35.6, tailwindcss@4.3.3 (+17 more)

### Community 52 - "MCP Server"
Cohesion: 0.11
Nodes (21): fileName, jobs, lookup(), Result, start(), cancel(), finish(), stop() (+13 more)

### Community 53 - "Word Fidelity Scoring"
Cohesion: 0.13
Nodes (17): regions(), stats(), [dir, before, name], distance(), main(), mean(), model, normalize() (+9 more)

### Community 54 - "Request Reader Tokens"
Cohesion: 0.18
Nodes (11): everyFile(), parts(), pinned(), reason(), rotate(), shorten(), split(), statement() (+3 more)

### Community 55 - "TypeScript Config"
Cohesion: 0.08
Nodes (24): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+16 more)

### Community 56 - "Architecture Decision Records"
Cohesion: 0.10
Nodes (12): Chromium JPEG encoder (Fast mode only), LibreOffice WASM (probed, not shipped), MozJPEG progressive scan search, MuPDF (evaluated, not bundled), ChatGPT widget prototype, Per-job Node process and limits, Client-side canvas conversion with output check, FileGPT Image Studio widget (widget.html) (+4 more)

### Community 57 - "Document Journey Tests"
Cohesion: 0.10
Nodes (11): Add-an-operation recipe, doc(), DOCS, pick(), offered(), EXT, FIX, fixture() (+3 more)

### Community 58 - "Data and CSV Engine"
Cohesion: 0.23
Nodes (23): cleanCsv(), columnsOf(), csvToJson(), delimitedConvert(), enc(), fail(), flatten(), formatJson() (+15 more)

### Community 59 - "Organizer Browser Tests"
Cohesion: 0.11
Nodes (12): doc(), DOCS, initial, item(), open(), pinTop(), pptxSequence(), relsOf() (+4 more)

### Community 60 - "Agent Notes and Operations Docs"
Cohesion: 0.10
Nodes (12): Invented parameters in rewrites, Qwen2.5-0.5B-Instruct q4f16, Typed job error codes, Five image operations, Resize rules, npm run verify gates, JOB_ERROR_CODES, ARCHIVE_LIMITS (+4 more)

### Community 61 - "Capability Matrix"
Cohesion: 0.13
Nodes (18): Two operation registries, CAPABILITIES.md (generated capability matrix), 65 operations reachable by typing, cell(), head, rows, RUNS, table (+10 more)

### Community 62 - "Language Evaluation Docs and Web Benchmark"
Cohesion: 0.13
Nodes (20): 95% goal on clear supported requests (not met), Corrections and partial undo, Known language gaps, Request reading speed (median 9.9 ms to 2.3 ms), Regression scores after fixing, Remarks joined to their request, unseen4 evaluation set (107 requests, 67.3% exact), unseen5 evaluation set (67 requests, 73.1% exact) (+12 more)

### Community 63 - "Compression Benchmark Scripts"
Cohesion: 0.09
Nodes (12): album(), [before, filter, rounds = "2"], cases, chosen, files, outputs, photo, pictures() (+4 more)

### Community 64 - "Office Printing"
Cohesion: 0.14
Nodes (14): Document operation pipeline, sheetPrint, SheetPrint, color(), printOffice(), fresh(), page(), row() (+6 more)

### Community 65 - "Media Benchmarks and Asset Scripts"
Cohesion: 0.10
Nodes (6): typescript@^5, typescript, main(), tone, result, source

### Community 66 - "Document Operation Definitions"
Cohesion: 0.13
Nodes (19): COMPRESS_PRESETS, compressFields(), compressParams(), CompressPreset, DocGlyph, DocIntent, IMAGES, McpAdapter (+11 more)

### Community 67 - "Vocabulary Reader and Rewording"
Cohesion: 0.13
Nodes (17): Change, clauses(), RULES, COLORS, Format, FORMATS, NOUNS, NOISE (+9 more)

### Community 68 - "Organizer Adapters and Slide View"
Cohesion: 0.12
Nodes (15): CLIP, SlideView(), box(), cq(), paras(), pct(), PreviewPara, PreviewShape (+7 more)

### Community 69 - "MCP Widget and Live Tests"
Cohesion: 0.13
Nodes (9): serveWidget(), text, widget(), @modelcontextprotocol/sdk@^1.32.2, @modelcontextprotocol/sdk, test(), test(), fixtures() (+1 more)

### Community 70 - "Word Scan Content"
Cohesion: 0.20
Nodes (18): rectangle(), boldWords(), thickness(), ems(), Family, familyOf(), italicWords(), lengths() (+10 more)

### Community 71 - "Media Transcoding"
Cohesion: 0.16
Nodes (7): audioSettings, MediaSettings, videoSettings, FFCore, transcode(), clean(), probe()

### Community 72 - "Image Worker and PDF Security"
Cohesion: 0.19
Nodes (10): image(), Pixels, Sampled, samples, qpdf(), processFiles(), verify(), SAMPLE_SIDE (+2 more)

### Community 73 - "Verb Command Grammar"
Cohesion: 0.29
Nodes (17): byVerb(), command(), compress(), destination(), ends(), flip(), from(), insert() (+9 more)

### Community 74 - "PDF Organizer Adapter"
Cohesion: 0.18
Nodes (5): createPdfAdapter(), docFor(), render(), RenderQueue, UrlCache

### Community 75 - "PDF Image Decoding"
Cohesion: 0.26
Nodes (15): chain(), FILTERS, nameOf(), numberOf(), PIXEL_LIMIT, plainJpeg(), readImage(), shrink() (+7 more)

### Community 76 - "Operation Parameter Forms"
Cohesion: 0.21
Nodes (11): Field(), ParamsForm(), ParamsFormProps, Loaded, DetectedFile, FieldSpec, OPERATION_IDS, initialParams() (+3 more)

### Community 77 - "Spreadsheet Engine"
Cohesion: 0.30
Nodes (13): Row, consolidate(), copySheet(), hasFormulas(), loadWorkbook(), mergeWorkbooks(), organizeSheets(), plainValue() (+5 more)

### Community 78 - "Workspace Attachments"
Cohesion: 0.24
Nodes (11): Workspace interface, Attachments(), FileThumbnail(), OfficeThumb, PdfPreview, Preview, Slide, Thumb() (+3 more)

### Community 79 - "Background Removal Model"
Cohesion: 0.21
Nodes (8): U²-Net small background model, assert, { chromium }, sharp, GET(), model(), valid(), Background removal ONNX loading fix

### Community 80 - "Operation Registry"
Cohesion: 0.28
Nodes (7): CompressInput, ImageFormat, JobInput, OperationDefinition, createDefaultRegistry(), OperationRegistry, OutputExpectation

### Community 81 - "Document Fixture Generator"
Cohesion: 0.21
Nodes (7): sharp, raw, dir, main(), out(), photo(), textPdf()

### Community 82 - "Organizer Page Plan"
Cohesion: 0.17
Nodes (9): BlankPageDialog(), submit(), submit(), ExportPlan, mmToPt(), PAGE_SIZES, parsePosition(), PdfPlanEntry (+1 more)

### Community 83 - "MCP Integration Page"
Cohesion: 0.27
Nodes (7): MCPIntegrationCard(), McpManifest(), args, config, McpPage(), metadata, nativeOps

### Community 85 - "Typography Tests"
Cohesion: 0.27
Nodes (7): button(), change(), extracted(), input(), region(), save(), zoom()

### Community 86 - "Background Removal"
Cohesion: 0.28
Nodes (5): cutout(), onnxruntime-web@^1.31.1, onnxruntime-web, test(), segmenter()

### Community 87 - "Font Licences and Families"
Cohesion: 0.33
Nodes (9): GUST Font License, LaTeX Project Public License, Latin Modern MANIFEST, Latin Modern README, Computer Modern fonts (Donald E. Knuth), Latin Modern font family, Word-ready Latin Modern README, Modified Latin Modern TrueType fonts for Word (+1 more)

### Community 90 - "Word Line Joining"
Cohesion: 0.36
Nodes (8): edge(), joins(), centered(), near(), pieces(), start(), tone(), wordsIn()

### Community 91 - "Media Worker"
Cohesion: 0.38
Nodes (3): compile(), core(), load()

### Community 92 - "Image Fixture Generator"
Cohesion: 0.48
Nodes (5): alphaPng(), FIXTURE_DIR, makeFixtures(), noise(), globalSetup()

### Community 93 - "Organizer Order Motion"
Cohesion: 0.60
Nodes (4): cards(), Move, useOrderMotion(), defaults()

### Community 94 - "ExcelJS and Delivery Notes"
Cohesion: 0.40
Nodes (4): exceljs@^4.4.0, exceljs, ExcelJS transitive npm advisories, Functional implementation (document engines)

### Community 95 - "OCR Recognition"
Cohesion: 0.40
Nodes (3): tesseract.js@^7.0.0, tesseract.js, recognize()

### Community 97 - "PDF Target Size Aim"
Cohesion: 0.80
Nodes (5): aimForTarget(), at(), place(), same(), sampled()

### Community 99 - "PDF Word Paragraph Output"
Cohesion: 0.83
Nodes (4): outline(), add(), paragraph(), picture()

## Ambiguous Edges - Review These
- `Compression support by format` → `FFmpeg media worker`  [AMBIGUOUS]
  SUPPORTED_FORMATS.md · relation: conceptually_related_to
- `Premium product brief (phases 1-7)` → `unseen6 evaluation set (70 requests, 65.7% exact)`  [AMBIGUOUS]
  docs/LANGUAGE_EVALUATION.md · relation: references

## Knowledge Gaps
- **16 isolated node(s):** `Evidence on Hand`, `Unified workspace delivery`, `Engine-tested tools without a browser journey`, `Partial tools and stated limits`, `Authenticated loopback HTTP transport` (+11 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 843 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **13 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `pdf-lib` connect `PDF to Word Engine` to `Word Layout and Scan Reconstruction`, `Home and Live Workspace`, `PDF Engine`, `File Kinds and Engine Checks`, `PDF Text Editing`, `Document Job Engine`, `Package Dependencies`, `Reliability Test Fixtures`, `Assistant Plan Runner`, `Organizer State and Commands`, `Browser Test Suite`, `Word Benchmark Harness`, `Word Font Matching`, `Document Journey Tests`, `Organizer Browser Tests`, `Compression Benchmark Scripts`, `Office Printing`, `MCP Widget and Live Tests`, `Image Worker and PDF Security`, `PDF Image Decoding`, `Document Fixture Generator`, `Typography Tests`?**
  _High betweenness centrality (0.082) - this node is a cross-community bridge._
- **What connects `Evidence on Hand`, `Unified workspace delivery`, `Engine-tested tools without a browser journey` to the rest of the system?**
  _16 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Word Layout and Scan Reconstruction` be split into smaller, more focused modules?**
  _Cohesion score 0.05480277024992472 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Document and Image Comparison` to `Home and Live Workspace`, `Image Job Client and Errors`, `Navigation, Search and Icons`, `PDF Text Editing`, `Workbench and Configuration Panel`, `Catalog and Tool Pages`, `Document Workbench`, `Command Bar and File Ingest`, `Organizer Dialogs and Thumbnails`, `Document Organizer UI`, `Package Dependencies`, `Compression Controls UI`, `Image Size Estimates`, `Organizer Adapters and Slide View`, `Operation Parameter Forms`, `Workspace Attachments`, `MCP Integration Page`, `Organizer Order Motion`?**
  _High betweenness centrality (0.053) - this node is a cross-community bridge._
- **Should `Home and Live Workspace` be split into smaller, more focused modules?**
  _Cohesion score 0.05284810126582278 - nodes in this community are weakly interconnected._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Compression support by format` and `FFmpeg media worker`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **What is the exact relationship between `Premium product brief (phases 1-7)` and `unseen6 evaluation set (70 requests, 65.7% exact)`?**
  _Edge tagged AMBIGUOUS (relation: references) - confidence is low._
