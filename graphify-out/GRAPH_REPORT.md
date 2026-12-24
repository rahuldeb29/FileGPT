# Graph Report - FileForge  (2026-12-23)

## Corpus Check
- 401 files · ~337,295 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 45 file(s) not represented in the graph (top: .ttf 26, .otf 7, .log 7)

## Summary
- 3191 nodes · 9502 edges · 118 communities (107 shown, 11 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 401 edges (avg confidence: 0.86)
- Token cost: 206,258 input · 0 output

## Community Hubs (Navigation)
- Live Workspace and Layers
- Language Interpreter World
- PDF Engine
- Assistant Workflow Runner
- Navigation and Search
- Workbench and Command Bar
- File Signatures and Validation
- Home Workspace
- Word Page Layout Engine
- PowerPoint Preview Parser
- Plan Interpretation and Revision
- Archive Engine
- Document Job Engine
- PDF Text Editing
- Scanned PDF to Word
- Document Workbench
- Office Package Merging
- PDF to Word Engine
- Image Worker Client
- Package Dependencies
- Operation Configuration and Registry
- Word Fidelity Python Scripts
- Language Evaluation
- Vocabulary Reader and Rewording
- Spreadsheet and Data Engines
- Organizer Adapters and State
- Language Model Scoring
- Browser Test Suite
- Compression Controls UI
- Image Codecs and Runners
- File Drop Tracking
- Catalog and Tool Pages
- PDF Page Reading for Word
- Word Run Writer
- Development Dependencies
- Organizer State and Export
- PDF Structure and Security
- MCP Office and Jobs
- File Kinds and Engine Checks
- Document Organizer
- Package Scripts
- Reliability Test Fixtures
- Document Organizer UI
- Image Size Estimates
- Tool Grid and History
- Organizer Dialogs and Thumbnails
- Placement and Amount Grammar
- Verb Command Grammar
- MCP Server
- PDF Editor and Icons
- Parser Core
- Word Scan Content
- Estimate Worker
- Word Document Assembly
- Word Table Detection
- Word Shapes and Drawings
- TypeScript Config
- Organizer Thumbnails and Sources
- Word Benchmark Harness
- Language Lexicon and Tokens
- Organizer Browser Tests
- Media Transcoding
- Compression Benchmark Scripts
- Word Fidelity Scoring
- Product Principles and Positioning
- Agent Notes and Decisions
- Document Worker
- Office Compression
- Word Layout Reconstruction
- PDF to Word Objects
- PDF Organizer Adapter
- Background Removal
- Image Encode Pool
- Word Document Writer
- PDF and Word Pair View
- Request Revision
- Word Font Matching
- Local Word Recognition Harness
- Design System Direction
- Tool Status and MCP Docs
- Capability Matrix
- Document and Media Preview
- Compression Levels and Search
- Word Page Writer
- Journey and Layout Tests
- Delivery Task Log
- Measured Output Rules
- Document Fixtures and Live Tests
- Request Reader Tokens
- Release QA and Model Evaluation
- Office Printing
- Target Size Search
- Architecture and Operations Docs
- Font Licences and Families
- Image Compare Stage
- Typography Tests
- Web Performance Benchmark
- Document Journey Tests
- PDF-to-Word Engine Alternatives
- MCP Widget
- Codec and Compression Evidence
- Word Conversion Verification
- Inline Workspace Test Helper
- Media Worker
- Image Fixture Generator
- Codec and Media Benchmarks
- OOXML Package Types
- Organizer Adapter Lifecycle
- Word Document Viewer
- Word Score Script
- FFmpeg Type Declarations

## God Nodes (most connected - your core abstractions)
1. `jobError()` - 99 edges
2. `JobFailure` - 90 edges
3. `DocumentOrganizer()` - 80 edges
4. `formatBytes()` - 71 edges
5. `stem()` - 66 edges
6. `pdf-lib` - 56 edges
7. `World` - 56 edges
8. `react` - 48 edges
9. `Trouble` - 47 edges
10. `HomeWorkspace()` - 44 edges

## Surprising Connections (you probably didn't know these)
- `Tool index` --conceptually_related_to--> `ToolGrid()`  [INFERRED]
  DESIGN.md → src/app/components/ToolGrid.tsx
- `LaTeX résumé fixture (fixtures-resume.pdf)` --conceptually_related_to--> `Latin Modern font family`  [INFERRED]
  tests/fixtures-resume.pdf → public/latin-modern/README-Latin-Modern.TXT
- `Swatches` --conceptually_related_to--> `CategoryFilter()`  [INFERRED]
  DESIGN.md → src/app/components/CategoryFilter.tsx
- `Drop zone comes first` --rationale_for--> `UniversalDropzone()`  [INFERRED]
  DESIGN.md → src/app/components/UniversalDropzone.tsx
- `Page/slide organizer layout` --references--> `DocumentOrganizer()`  [EXTRACTED]
  DESIGN.md → src/app/components/organizer/DocumentOrganizer.tsx

## Import Cycles
- 3-file cycle: `src/app/components/DocWorkbench.tsx -> src/app/components/organizer/DocumentOrganizer.tsx -> src/app/components/organizer/ExportPanel.tsx -> src/app/components/DocWorkbench.tsx`

## Hyperedges (group relationships)
- **Swatch book visual system** — design_field, design_sheet, design_swatches, design_file_fan, design_tool_index, design_file_type_colours [EXTRACTED 1.00]
- **PDF to Word fidelity measurement** — tasks_word_fidelity_review, tasks_word_measurement_protocol, tasks_alternative_word_engines, tool_status_word_export_modes, tool_status_word_local_validation [INFERRED 0.85]
- **Validated, measured output as a trust guarantee** — claude_real_processing_only, design_no_fabricated_numbers, docs_decisions_adr_008, supported_formats_safety, docs_architecture_document_operations [INFERRED 0.85]
- **Ask instead of running a half-understood request** — claude_no_partial_requests, product_half_understood_request_asks, tool_status_typed_instructions, docs_local_model_evaluation_deterministic_parser [INFERRED 0.95]

## Communities (118 total, 11 thin omitted)

### Community 0 - "Live Workspace and Layers"
Cohesion: 0.06
Nodes (58): Ready, describe(), Edited, LiveWorkspace, nextStamp(), Confirmation, drafts, LiveWorkspace() (+50 more)

### Community 1 - "Language Interpreter World"
Cohesion: 0.13
Nodes (20): Ask, picture(), span(), spec(), World, can(), mergeable(), put() (+12 more)

### Community 2 - "PDF Engine"
Cohesion: 0.06
Nodes (63): addPageNumbers(), addWatermark(), bitsPerPixel(), buildFromDocs(), buildFromPlan(), compressOnce(), compressPdf(), adjust() (+55 more)

### Community 3 - "Assistant Workflow Runner"
Cohesion: 0.07
Nodes (51): dominantColor(), name(), isImageFormat(), opAcceptsFiles(), describePlan(), describeStep(), pages(), names() (+43 more)

### Community 4 - "Navigation and Search"
Cohesion: 0.08
Nodes (43): Component inventory, AVAILABLE_TOOLS, POPULAR_TOOLS, FileGptLogo(), FileQueue(), AnvilMark(), ArrowLeftIcon(), ArrowRightIcon() (+35 more)

### Community 5 - "Workbench and Command Bar"
Cohesion: 0.06
Nodes (37): Page(), categoryForFile(), Assistant(), saveCommand(), CommandBar(), submit(), completions(), compressInput() (+29 more)

### Community 6 - "File Signatures and Validation"
Cohesion: 0.08
Nodes (46): Image job data flow, allPixelImages(), Loaded, useWorkbench(), WorkbenchState, DetectedFile, DetectionWarning, DetectionWarningCode (+38 more)

### Community 7 - "Home Workspace"
Cohesion: 0.07
Nodes (50): Attachments(), FileThumbnail(), OfficeThumb, PdfPreview, Preview, Slide, Thumb(), DocItem (+42 more)

### Community 8 - "Word Page Layout Engine"
Cohesion: 0.08
Nodes (48): Align, attachRules(), columnSplit(), Context, flow(), flush(), heal(), independent() (+40 more)

### Community 9 - "PowerPoint Preview Parser"
Cohesion: 0.12
Nodes (52): all(), at(), background(), Box, buildPptxPreview(), child(), collectText(), colorOf() (+44 more)

### Community 10 - "Plan Interpretation and Revision"
Cohesion: 0.07
Nodes (38): vitest, NOTHING, Run, parseCommand(), ACTS(), contradiction(), corrected(), named() (+30 more)

### Community 11 - "Archive Engine"
Cohesion: 0.09
Nodes (42): readPdf(), jobError(), JobFailure, invalid(), parsePages(), parseRanges(), checkZipBounds(), createZip() (+34 more)

### Community 12 - "Document Job Engine"
Cohesion: 0.11
Nodes (38): JobError, JobErrorCode, JobStats, ValidationCheck, ValidationReport, DocOp, docOp(), EXPECTED (+30 more)

### Community 13 - "PDF Text Editing"
Cohesion: 0.08
Nodes (42): @pdf-lib/fontkit@1.1.1, @pdf-lib/fontkit, test(), frame(), PdfInline(), block, Edit, editable() (+34 more)

### Community 14 - "Scanned PDF to Word"
Cohesion: 0.09
Nodes (34): tesseract.js, Run, Analysis, Options, detectGrids(), detectRules(), isLine(), estimateTilt() (+26 more)

### Community 15 - "Document Workbench"
Cohesion: 0.08
Nodes (37): Document workspace layout, Page/slide organizer layout, toolForDocOp(), Box, CropPanel(), DocumentPreview, DocWorkbench(), backToSettings() (+29 more)

### Community 16 - "Office Package Merging"
Cohesion: 0.17
Nodes (42): makeDecks(), addBlankSlide(), blankLayout(), bodyParts(), cleanOffice(), copyPart(), docxText(), emuToCm() (+34 more)

### Community 17 - "PDF to Word Engine"
Cohesion: 0.10
Nodes (26): Document operation pipeline, nodePlatform, qpdf(), processFiles(), pdfjs-dist, main(), main(), test() (+18 more)

### Community 18 - "Image Worker Client"
Cohesion: 0.08
Nodes (21): Worker protocol v1, Per-job Node process and limits, JobProgress, JobRequest, JobResult, isWorkerRequest(), isWorkerResponse(), PROTOCOL_VERSION (+13 more)

### Community 19 - "Package Dependencies"
Cohesion: 0.06
Nodes (46): dependencies, @dnd-kit/core@^6.3.1, @dnd-kit/sortable@^10.0.0, @dnd-kit/utilities@^3.2.2, docx-preview@^0.4.1, exceljs@^4.4.0, fast-xml-parser@^5.12.1, @ffmpeg/core@^0.12.10 (+38 more)

### Community 20 - "Operation Configuration and Registry"
Cohesion: 0.10
Nodes (28): Two operation registries, toolForOperation(), CompressionOptions(), choose(), ConfigurationPanel(), ConfigurationPanelProps, PresetOption(), presetPatch() (+20 more)

### Community 21 - "Word Fidelity Python Scripts"
Cohesion: 0.06
Nodes (8): docx(), gray(), match(), norm(), overlap(), pictures(), visual(), words()

### Community 22 - "Language Evaluation"
Cohesion: 0.10
Nodes (34): Context, artifacts(), blank(), canon(), add(), label(), expected(), Op (+26 more)

### Community 23 - "Vocabulary Reader and Rewording"
Cohesion: 0.07
Nodes (34): Change, clauses(), RULES, AUDIO, CANNOT, COLORS, COMMON, correct() (+26 more)

### Community 24 - "Spreadsheet and Data Engines"
Cohesion: 0.15
Nodes (37): cleanCsv(), columnsOf(), csvToJson(), delimitedConvert(), enc(), fail(), flatten(), formatJson() (+29 more)

### Community 25 - "Organizer Adapters and State"
Cohesion: 0.08
Nodes (25): Page/slide organizer: state is the export plan, OrganizerContext, CLIP, ExportPlan, PAGE_SIZES, PdfPlanEntry, PptxPlanEntry, BlankSpec (+17 more)

### Community 26 - "Language Model Scoring"
Cohesion: 0.07
Nodes (30): 95% goal on clear supported requests (not met), Corrections and partial undo, Known language gaps, Request reading speed (median 9.9 ms to 2.3 ms), Regression scores after fixing, Remarks joined to their request, unseen4 evaluation set (107 requests, 67.3% exact), unseen5 evaluation set (67 requests, 73.1% exact) (+22 more)

### Community 27 - "Browser Test Suite"
Cohesion: 0.08
Nodes (12): pdf-lib@^1.17.1, pdf-lib, @playwright/test, sharp, raw, main(), DOCS, FIX (+4 more)

### Community 28 - "Compression Controls UI"
Cohesion: 0.10
Nodes (31): CompressionEffort(), ImageCompressControls(), LOSSY, ModeSwitch(), QualitySlider(), RangeRow(), segClass(), SelectRow() (+23 more)

### Community 29 - "Image Codecs and Runners"
Cohesion: 0.09
Nodes (31): mosaic(), IMAGE_FORMATS, JobStage, compressTarget, compressTargetParams, computeResize(), convertJpeg, convertJpegParams (+23 more)

### Community 30 - "File Drop Tracking"
Cohesion: 0.10
Nodes (21): Single file ingestion path, Footer(), GlobalFileDrop(), HashLink(), UploadIcon(), SHEETS, UniversalDropzone(), UniversalDropzoneProps (+13 more)

### Community 31 - "Catalog and Tool Pages"
Cohesion: 0.10
Nodes (29): nextConfig, next, AvailableBase, AvailableTool, CatalogTool, categoryLabel(), DOC_TOOLS, DocTool (+21 more)

### Community 32 - "PDF Page Reading for Word"
Cohesion: 0.10
Nodes (28): readableFont(), along(), at(), bounds(), capitals, Char, convert(), follows() (+20 more)

### Community 33 - "Word Run Writer"
Cohesion: 0.12
Nodes (24): naturalWidth(), Target, Line, Node, Para, Word, addText(), Area (+16 more)

### Community 34 - "Development Dependencies"
Cohesion: 0.06
Nodes (31): eslintConfig, devDependencies, eslint@^10, eslint-config-next@16.5.1, @playwright/test@^1.65.2, prettier@^3.10.2, sharp@^0.35.6, tailwindcss@4.3.3 (+23 more)

### Community 35 - "Organizer State and Export"
Cohesion: 0.12
Nodes (31): doRedo(), doUndo(), addSource(), clamp(), dropPosition(), duplicateItems(), inOrder(), insertItems() (+23 more)

### Community 36 - "PDF Structure and Security"
Cohesion: 0.09
Nodes (28): UCategory, COMPRESS_PRESETS, compressFields(), compressParams(), CompressPreset, DocGlyph, DocIntent, IMAGES (+20 more)

### Community 37 - "MCP Office and Jobs"
Cohesion: 0.10
Nodes (13): fileName, image(), jobs, Result, Status, officePdf(), printSettings, Request (+5 more)

### Community 38 - "File Kinds and Engine Checks"
Cohesion: 0.09
Nodes (22): fx(), kb(), main(), platform, fx(), jobs, main(), none (+14 more)

### Community 39 - "Document Organizer"
Cohesion: 0.15
Nodes (29): cap(), DocumentOrganizer(), apply(), backToOrganizer(), clearUrls(), doDelete(), doDuplicate(), doInsertBlank() (+21 more)

### Community 40 - "Package Scripts"
Cohesion: 0.06
Nodes (33): scripts, assets, bench:docs, build, dev, fixtures, fixtures:docs, fixtures:media (+25 more)

### Community 41 - "Reliability Test Fixtures"
Cohesion: 0.11
Nodes (21): main(), median(), ms(), ready(), layout(), REPORTED, Upload, ascii85() (+13 more)

### Community 42 - "Document Organizer UI"
Cohesion: 0.09
Nodes (26): react, DocProgress(), OrgCtx, PendingImport, Cols, COLS, Dialog, Dims (+18 more)

### Community 43 - "Image Size Estimates"
Cohesion: 0.12
Nodes (19): CompressPreview(), CompressInput, curveKey(), EstimateSettings, ImageEstimate, probeKey(), ProbeView, useImageEstimate() (+11 more)

### Community 44 - "Tool Grid and History"
Cohesion: 0.13
Nodes (26): ALL_TOOLS, CATEGORIES, FileCategory, searchTools(), CategoryFilter(), CategoryValue, SearchIcon(), StarIcon() (+18 more)

### Community 45 - "Organizer Dialogs and Thumbnails"
Cohesion: 0.14
Nodes (28): itemLabel(), useOrg(), BlankPageDialog(), submit(), cap(), ImportDialog(), LargePreview(), MoveDialog() (+20 more)

### Community 46 - "Placement and Amount Grammar"
Cohesion: 0.20
Nodes (23): amount(), anchor(), anchorAt(), bareSpot(), become(), becomes(), copy(), crop() (+15 more)

### Community 47 - "Verb Command Grammar"
Cohesion: 0.19
Nodes (25): byVerb(), command(), compress(), destination(), ends(), everyFile(), flip(), from() (+17 more)

### Community 48 - "MCP Server"
Cohesion: 0.10
Nodes (23): lookup(), start(), cancel(), finish(), stop(), aliases, connect(), descriptions (+15 more)

### Community 49 - "PDF Editor and Icons"
Cohesion: 0.14
Nodes (23): base(), ChevronLeftIcon(), ChevronRightIcon(), CloseIcon(), GridIcon(), LayersIcon(), P, RedoIcon() (+15 more)

### Community 50 - "Parser Core"
Cohesion: 0.08
Nodes (27): ANCHOR_PHRASES, anchorOf(), ANCHORS, BELONGS, Body, clean(), CLOCK, constraint() (+19 more)

### Community 51 - "Word Scan Content"
Cohesion: 0.13
Nodes (23): standardWidth(), rectangle(), boldWords(), thickness(), ems(), Family, familyOf(), italicWords() (+15 more)

### Community 52 - "Estimate Worker"
Cohesion: 0.13
Nodes (24): Compression presets, Compression estimates from trial encodes, extrapolateFromTiles(), sampleTiles(), searchBudget(), ctx2d(), detectAlpha(), encodeSize() (+16 more)

### Community 53 - "Word Document Assembly"
Cohesion: 0.11
Nodes (14): addType(), buildDocument(), closing(), BuildOptions, commonLook(), fingerprint(), sectionXml(), stylesXml() (+6 more)

### Community 54 - "Word Table Detection"
Cohesion: 0.12
Nodes (23): Frag, Rule, alignedTable(), Cell, cluster(), Column, covers(), drawnTables() (+15 more)

### Community 55 - "Word Shapes and Drawings"
Cohesion: 0.15
Nodes (18): Box, Image, anchored(), emu(), geometry(), point(), inlinePicture(), least() (+10 more)

### Community 56 - "TypeScript Config"
Cohesion: 0.08
Nodes (24): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+16 more)

### Community 57 - "Organizer Thumbnails and Sources"
Cohesion: 0.13
Nodes (16): @dnd-kit/sortable, CopyIcon(), DotsIcon(), EyeIcon(), FilterIcon(), RotateCwIcon(), SelectIcon(), TrashIcon() (+8 more)

### Community 58 - "Word Benchmark Harness"
Cohesion: 0.14
Nodes (17): main(), Case, cases(), font(), job(), latin, lorem, makeCases() (+9 more)

### Community 59 - "Language Lexicon and Tokens"
Cohesion: 0.12
Nodes (19): distance(), known(), numberWord(), spell(), distinctive(), escape(), FILE_LIKE, FRACTION (+11 more)

### Community 60 - "Organizer Browser Tests"
Cohesion: 0.11
Nodes (12): doc(), DOCS, initial, item(), open(), pinTop(), pptxSequence(), relsOf() (+4 more)

### Community 61 - "Media Transcoding"
Cohesion: 0.15
Nodes (9): media(), test(), audioSettings, MediaSettings, videoSettings, FFCore, transcode(), clean() (+1 more)

### Community 62 - "Compression Benchmark Scripts"
Cohesion: 0.09
Nodes (12): album(), [before, filter, rounds = "2"], cases, chosen, files, outputs, photo, pictures() (+4 more)

### Community 63 - "Word Fidelity Scoring"
Cohesion: 0.14
Nodes (15): regions(), stats(), [dir, before, name], distance(), main(), mean(), model, normalize() (+7 more)

### Community 64 - "Product Principles and Positioning"
Cohesion: 0.11
Nodes (15): Accessibility requirements, Layered architecture and dependency rule, qpdf protection and unlocking, Authenticated loopback HTTP transport, FileGPT local MCP server, Accessibility & Inclusion, Brand Commitments, Capabilities and Constraints (+7 more)

### Community 65 - "Agent Notes and Decisions"
Cohesion: 0.13
Nodes (7): config, npm run verify gates, ARCHIVE_LIMITS, Compression support by format, Processing limits, File safety rules, Phase 1: Image core

### Community 66 - "Document Worker"
Cohesion: 0.13
Nodes (17): toJobError(), measureCompressLevel(), browserQpdf(), abort(), finish(), bitmap(), Entry, media (+9 more)

### Community 67 - "Office Compression"
Cohesion: 0.15
Nodes (16): compressOfficeOnce(), encodeOne(), dedupeMedia(), hashBytes(), isJpeg(), isPng(), MEDIA_DIR, MIME (+8 more)

### Community 68 - "Word Layout Reconstruction"
Cohesion: 0.23
Nodes (17): contains(), Base, Block, bottom(), bounds(), Cell, confidence(), end() (+9 more)

### Community 69 - "PDF to Word Objects"
Cohesion: 0.15
Nodes (16): nativeContent(), onlyJpeg(), originalJpeg(), visit(), outline(), add(), paragraph(), picture() (+8 more)

### Community 70 - "PDF Organizer Adapter"
Cohesion: 0.18
Nodes (5): createPdfAdapter(), docFor(), render(), RenderQueue, UrlCache

### Community 71 - "Background Removal"
Cohesion: 0.20
Nodes (9): U²-Net small background model, cutout(), onnxruntime-web@^1.31.1, onnxruntime-web, test(), GET(), segmenter(), model() (+1 more)

### Community 72 - "Image Encode Pool"
Cohesion: 0.17
Nodes (10): EncodeOptions, EncodeReply, EncodeRequest, scope, device, encodeShared(), Helper, helper() (+2 more)

### Community 73 - "Word Document Writer"
Cohesion: 0.24
Nodes (14): Paragraph, Table, twips(), advance(), cache, familyName(), middle(), cellsWithTextAndImage() (+6 more)

### Community 74 - "PDF and Word Pair View"
Cohesion: 0.17
Nodes (9): PdfPair, WordPair, PdfPair(), render(), thumbnail(), thumbs, Tile(), WordPair() (+1 more)

### Community 75 - "Request Revision"
Cohesion: 0.19
Nodes (12): atPage(), changed(), Find, isTool(), Last, PARTS, revise(), Revision (+4 more)

### Community 76 - "Word Font Matching"
Cohesion: 0.15
Nodes (12): chooseFont(), Latin, nearest(), OFFICE, Parsed, parsed, spaces, squash() (+4 more)

### Community 77 - "Local Word Recognition Harness"
Cohesion: 0.18
Nodes (12): extreme(), openPdf(), pdfjs(), renderPage(), renderThumbnails(), cache, create(), jpeg() (+4 more)

### Community 78 - "Design System Direction"
Cohesion: 0.18
Nodes (12): Field, File fan, File-type colours, Sheet, Swatches, Design tokens, Tool index, Direction contract (+4 more)

### Community 79 - "Tool Status and MCP Docs"
Cohesion: 0.16
Nodes (12): ChatGPT widget prototype, Client-side canvas conversion with output check, FileGPT Image Studio widget (widget.html), Assistant, Engine-tested tools without a browser journey, MCP verification status, Colour matching from picture pixels, Office to PDF (limited fidelity) (+4 more)

### Community 80 - "Capability Matrix"
Cohesion: 0.18
Nodes (12): cell(), head, rows, RUNS, table, UKind, adapterFor(), BY_HAND (+4 more)

### Community 81 - "Document and Media Preview"
Cohesion: 0.20
Nodes (13): Content(), DocumentPreview(), OfficeThumb(), Pages(), PdfFileCanvas, read(), Source, View (+5 more)

### Community 82 - "Compression Levels and Search"
Cohesion: 0.17
Nodes (9): LatestOnly, CompressLevel, DOC_LADDER, DOC_PRESETS, DOC_STRONGEST, LevelSearch, PDF_LADDER, searchLevels() (+1 more)

### Community 83 - "Word Page Writer"
Cohesion: 0.28
Nodes (8): ColumnsNode, blank(), tw(), writePage(), chunk(), plain(), Writer, writeRunning()

### Community 84 - "Journey and Layout Tests"
Cohesion: 0.14
Nodes (12): EXT, FIX, fixture(), INPUTS, open(), SHARP_FORMAT, assertNoClippedControls(), assertNoOverflow() (+4 more)

### Community 85 - "Delivery Task Log"
Cohesion: 0.14
Nodes (10): assert, { chromium }, sharp, Background removal ONNX loading fix, ExcelJS transitive npm advisories, Functional implementation (document engines), Live workspace delivery, Unified workspace delivery (+2 more)

### Community 86 - "Measured Output Rules"
Cohesion: 0.15
Nodes (5): Typography and movement, Workspace interface, Redesign verification record, Product Principles, UI redesign (iLovePDF and Jellykit references)

### Community 87 - "Document Fixtures and Live Tests"
Cohesion: 0.17
Nodes (9): fflate@^0.8.4, fflate, dir, main(), out(), photo(), textPdf(), fixtures() (+1 more)

### Community 88 - "Request Reader Tokens"
Cohesion: 0.28
Nodes (5): parts(), shorten(), swap(), Reader, singular()

### Community 89 - "Release QA and Model Evaluation"
Cohesion: 0.20
Nodes (11): Four reported requests (A, B, C, D), CAPABILITIES.md (generated capability matrix), Browser-only operations (PDF.js page runtime), 65 operations reachable by typing, Invented parameters in rewrites, Qwen2.5-0.5B-Instruct q4f16, Production release d5027e8 on Vercel, Release visual review (17 views, five sizes, two themes) (+3 more)

### Community 90 - "Office Printing"
Cohesion: 0.25
Nodes (12): SheetPrint, decodeXml(), normalise(), resolveTarget(), relById(), color(), printOffice(), fresh() (+4 more)

### Community 91 - "Target Size Search"
Cohesion: 0.19
Nodes (9): Effort, EncodeAttempt, LOSSLESS_QUALITY, SearchEncoder, searchTargetSize(), guided(), tryEncode(), TargetSearchOptions (+1 more)

### Community 92 - "Architecture and Operations Docs"
Cohesion: 0.18
Nodes (10): Third-party distribution and licence notes, Extension points, FFmpeg media worker, Typed job error codes, Five image operations, Resize rules, Media benchmark and Web Locks check, JOB_ERROR_CODES (+2 more)

### Community 93 - "Font Licences and Families"
Cohesion: 0.26
Nodes (11): GUST Font License, LaTeX Project Public License, Latin Modern MANIFEST, Latin Modern README, Computer Modern fonts (Donald E. Knuth), Latin Modern font family, Word-ready Latin Modern README, Modified Latin Modern TrueType fonts for Word (+3 more)

### Community 94 - "Image Compare Stage"
Cohesion: 0.29
Nodes (7): CompareSlider(), CutoutCompare(), ImageStage(), Item, Stage(), Thumb(), useURL()

### Community 95 - "Typography Tests"
Cohesion: 0.27
Nodes (7): button(), change(), extracted(), input(), region(), save(), zoom()

### Community 96 - "Web Performance Benchmark"
Cohesion: 0.27
Nodes (9): interact(), main(), median(), ROUTES, Vitals, vitals(), Favourite and recent tools, Phase 3: loading, search speed and workers (+1 more)

### Community 97 - "Document Journey Tests"
Cohesion: 0.25
Nodes (4): Add-an-operation recipe, doc(), DOCS, pick()

### Community 98 - "PDF-to-Word Engine Alternatives"
Cohesion: 0.25
Nodes (9): PDF content-stream editing, By-hand operations, Alternative PDF-to-Word engines, Assistant, editor and comparison verification, LibreOffice, pdf2docx, PP-StructureV3 (PaddleOCR), PyMuPDF (+1 more)

### Community 99 - "MCP Widget"
Cohesion: 0.33
Nodes (6): serveWidget(), text, widget(), @modelcontextprotocol/sdk@^1.32.2, @modelcontextprotocol/sdk, test()

### Community 100 - "Codec and Compression Evidence"
Cohesion: 0.29
Nodes (6): Codec comparison, Before/after engine benchmarks, Target-size search, Release functional checks, Native Office read-only checks, Compression performance work

### Community 101 - "Word Conversion Verification"
Cohesion: 0.32
Nodes (8): Local Tesseract OCR, PDF conversion and compression verification, Scanned tables in Word, Editable Word fidelity review, PDF/Word render measurement protocol (SSIM, ink Dice, band error), LaTeX résumé fixture (fixtures-resume.pdf), Word export modes (Preserve layout, Maximum editability, Visual copy), Optional desktop Word validation

### Community 103 - "Media Worker"
Cohesion: 0.38
Nodes (3): compile(), core(), load()

### Community 104 - "Image Fixture Generator"
Cohesion: 0.48
Nodes (5): alphaPng(), FIXTURE_DIR, makeFixtures(), noise(), globalSetup()

### Community 106 - "OOXML Package Types"
Cohesion: 0.33
Nodes (6): CopyCtx, ContentTypes, Pkg, Rel, Ctx, Part

### Community 108 - "Word Document Viewer"
Cohesion: 0.50
Nodes (3): WordDocument(), fit(), render()

### Community 110 - "Word Score Script"
Cohesion: 0.40
Nodes (4): Candidate, Render, Size, text()

## Ambiguous Edges - Review These
- `Compression support by format` → `FFmpeg media worker`  [AMBIGUOUS]
  SUPPORTED_FORMATS.md · relation: conceptually_related_to

## Knowledge Gaps
- **13 isolated node(s):** `Authenticated loopback HTTP transport`, `Resize rules`, `Redesign verification record`, `LaTeX Project Public License`, `Computer Modern fonts (Donald E. Knuth)` (+8 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 820 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **11 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `pdf-lib` connect `Browser Test Suite` to `Live Workspace and Layers`, `PDF Engine`, `Assistant Workflow Runner`, `Document Job Engine`, `PDF Text Editing`, `Scanned PDF to Word`, `Document Workbench`, `PDF to Word Engine`, `Package Dependencies`, `PDF Page Reading for Word`, `Organizer State and Export`, `PDF Structure and Security`, `MCP Office and Jobs`, `File Kinds and Engine Checks`, `Reliability Test Fixtures`, `PDF Editor and Icons`, `Word Benchmark Harness`, `Organizer Browser Tests`, `Compression Benchmark Scripts`, `Word Document Writer`, `Word Font Matching`, `Document Fixtures and Live Tests`, `Office Printing`, `Typography Tests`, `Document Journey Tests`?**
  _High betweenness centrality (0.072) - this node is a cross-community bridge._
- **What connects `Authenticated loopback HTTP transport`, `Resize rules`, `Redesign verification record` to the rest of the system?**
  _13 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Live Workspace and Layers` be split into smaller, more focused modules?**
  _Cohesion score 0.056962025316455694 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Document Organizer UI` to `Live Workspace and Layers`, `Navigation and Search`, `Workbench and Command Bar`, `File Signatures and Validation`, `Home Workspace`, `Plan Interpretation and Revision`, `PDF Text Editing`, `Document Workbench`, `Package Dependencies`, `Operation Configuration and Registry`, `Organizer Adapters and State`, `Compression Controls UI`, `File Drop Tracking`, `Image Size Estimates`, `Tool Grid and History`, `Organizer Dialogs and Thumbnails`, `MCP Server`, `PDF Editor and Icons`, `Organizer Thumbnails and Sources`, `PDF and Word Pair View`, `Document and Media Preview`, `Image Compare Stage`, `Word Document Viewer`?**
  _High betweenness centrality (0.039) - this node is a cross-community bridge._
- **Should `Language Interpreter World` be split into smaller, more focused modules?**
  _Cohesion score 0.12612612612612611 - nodes in this community are weakly interconnected._
- **Why does `jobError()` connect `Archive Engine` to `PDF Engine`, `File Signatures and Validation`, `PowerPoint Preview Parser`, `Document Job Engine`, `Office Package Merging`, `PDF to Word Engine`, `Image Worker Client`, `Operation Configuration and Registry`, `Spreadsheet and Data Engines`, `Organizer Adapters and State`, `Image Codecs and Runners`, `PDF Structure and Security`, `Document Worker`, `Office Compression`, `PDF Organizer Adapter`, `Image Encode Pool`, `Local Word Recognition Harness`?**
  _High betweenness centrality (0.034) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Compression support by format` and `FFmpeg media worker`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._