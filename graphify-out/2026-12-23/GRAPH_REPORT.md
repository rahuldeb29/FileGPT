# Graph Report - FileForge  (2026-12-23)

## Corpus Check
- 371 files · ~299,210 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 18 file(s) not represented in the graph (top: .otf 7, .log 7, (none) 1)

## Summary
- 2755 nodes · 8466 edges · 110 communities (97 shown, 13 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 373 edges (avg confidence: 0.86)
- Token cost: 144,538 input · 0 output

## Community Hubs (Navigation)
- Language Interpreter World
- Package Dependencies
- Document Preview and Attachments
- Office Package Merging
- Test and Benchmark Scripts
- Command Bar and Assistant UI
- PowerPoint Preview Parser
- Image Job Validation
- PDF Engine
- Plan Execution and File Detection
- Document Engine Tests
- PDF Text Editing
- Document Workbench
- Job Contracts and PDF Rendering
- Image Worker Client
- Home Workspace
- Scanned PDF Analysis
- Local OCR
- Organizer Adapters
- Image Codecs and Runners
- Spreadsheet and Data Engines
- Language Lexicon and Tokens
- Parser Verb Grammar
- MCP Server
- Compression Controls UI
- Organizer Dialogs and Thumbnails
- Word Layout Reconstruction
- Tool Catalog and Pages
- Organizer State and Export
- Document Organizer
- Package Scripts
- Word Fidelity Scoring
- Workflow Compiler
- Archive Engine
- Image Workbench
- Parser Statements
- Reliability Test Fixtures
- Image Size Estimates
- PDF Editor UI
- Organizer Thumbnails and Sources
- Organizer Commands
- Document Worker
- Background Removal
- Language Evaluation
- Agent Notes and Decisions
- Architecture and Output Rules
- FFmpeg Transcoding
- Estimate Worker
- Target Size Search
- Document Operation Registry
- Word Python Scripts
- Navigation and Search
- Language Reader and Vocabulary
- Capability Matrix
- Live Workspace Playback
- Icons
- Image Composition Layers
- Saved Model Scoring
- TypeScript Config
- Tool Status and Task Log
- Release and Benchmark Docs
- Browser Test Helpers
- Office Compression
- Request Revision and Undo
- PDF Organizer Adapter
- Organizer Browser Tests
- Language Answer Scoring
- Tool Grid
- Parser Reader
- PDF Image Decoding
- Page Layout and Footer
- File Drop Tracking
- Live Workspace Commands
- Parser Positions
- Workspace File Composition
- Design System
- Language Evaluation Docs
- Image Operation Registry Types
- Favourite and Recent Tools
- Command Parsing Tests
- Playback Cursor
- Typography Tests
- Web Benchmark and Product Brief
- PDF Canvas
- Image Metadata
- MCP Widget
- Compression Benchmark
- Latin Modern Fonts
- MCP Page
- Inline Workspace Test Helper
- PDF Structure Optimizer
- Office Printing
- Journey Tests
- Layout Tests
- Office to PDF Conversion
- Media Worker
- Word Drawing Objects
- Media Benchmark
- Language Evaluation Script
- Office Verification Script
- Theme Toggle
- Touch Emulation
- Word Preview Positioning
- ffmpeg.d.ts

## God Nodes (most connected - your core abstractions)
1. `jobError()` - 99 edges
2. `JobFailure` - 90 edges
3. `DocumentOrganizer()` - 80 edges
4. `formatBytes()` - 71 edges
5. `stem()` - 66 edges
6. `World` - 56 edges
7. `pdf-lib` - 52 edges
8. `react` - 48 edges
9. `Trouble` - 47 edges
10. `HomeWorkspace()` - 44 edges

## Surprising Connections (you probably didn't know these)
- `Accessibility requirements` --conceptually_related_to--> `CompareSlider()`  [INFERRED]
  DESIGN.md → src/app/components/CompareSlider.tsx
- `Drop zone comes first` --rationale_for--> `UniversalDropzone()`  [INFERRED]
  DESIGN.md → src/app/components/UniversalDropzone.tsx
- `Document workspace layout` --references--> `DocWorkbench()`  [EXTRACTED]
  DESIGN.md → src/app/components/DocWorkbench.tsx
- `ADR-008: Validate before offering a download` --rationale_for--> `validateOutput()`  [INFERRED]
  docs/DECISIONS.md → src/core/validate/validateOutput.ts
- `ADR-008: Validate before offering a download` --rationale_for--> `validateOutputs()`  [INFERRED]
  docs/DECISIONS.md → src/engines/run.ts

## Import Cycles
- 3-file cycle: `src/app/components/DocWorkbench.tsx -> src/app/components/organizer/DocumentOrganizer.tsx -> src/app/components/organizer/ExportPanel.tsx -> src/app/components/DocWorkbench.tsx`

## Hyperedges (group relationships)
- **Validated, measured output as a trust guarantee** — claude_real_processing_only, design_no_fabricated_numbers, docs_decisions_adr_008, supported_formats_safety, docs_architecture_document_operations [INFERRED 0.85]
- **Evidence behind the deterministic assistant** — tool_status_assistant, tool_status_language_accuracy, docs_local_model_evaluation_deterministic_parser, docs_local_model_evaluation_invented_parameters, claude_no_partial_requests [INFERRED 0.85]
- **Evidence for typed-request accuracy** — docs_language_evaluation_unseen4, docs_language_evaluation_unseen5, tests_language_holdout, tool_status_language_accuracy, docs_language_evaluation_first_run_rule, docs_language_evaluation_accuracy_goal [INFERRED 0.95]
- **PDF to Word reconstruction and validation** — tasks_word_fidelity_review, tasks_word_measurement_protocol, tasks_scanned_tables_in_word, tool_status_word_export_modes, tool_status_word_local_validation, tasks_alternative_word_engines [INFERRED 0.85]
- **Typed request to validated result** — tool_status_typed_instructions, docs_language_evaluation_remarks, docs_language_evaluation_corrections, src_core_plan, src_lib_assistant_runplan, src_core_lifecycle [INFERRED 0.85]

## Communities (110 total, 13 thin omitted)

### Community 0 - "Language Interpreter World"
Cohesion: 0.08
Nodes (46): submit(), ACTS(), Ask, contradiction(), corrected(), named(), DOCS, interpret() (+38 more)

### Community 1 - "Package Dependencies"
Cohesion: 0.04
Nodes (71): eslintConfig, dependencies, @dnd-kit/core@^6.3.1, @dnd-kit/sortable@^10.0.0, @dnd-kit/utilities@^3.2.2, exceljs@^4.4.0, fast-xml-parser@^5.12.1, @ffmpeg/core@^0.12.10 (+63 more)

### Community 2 - "Document Preview and Attachments"
Cohesion: 0.06
Nodes (43): Workspace interface, nextConfig, docx-preview@^0.4.1, docx-preview, next, react, Attachments(), FileThumbnail() (+35 more)

### Community 3 - "Office Package Merging"
Cohesion: 0.13
Nodes (53): makeDecks(), main(), test(), zipAll(), addBlankSlide(), blankLayout(), bodyParts(), cleanOffice() (+45 more)

### Community 4 - "Test and Benchmark Scripts"
Cohesion: 0.05
Nodes (21): Codec comparison, @playwright/test, sharp, raw, fx(), kb(), main(), platform (+13 more)

### Community 5 - "Command Bar and Assistant UI"
Cohesion: 0.06
Nodes (40): Single file ingestion path, Page(), categoryForFile(), categoryLabel(), Assistant(), saveCommand(), CommandBar(), completions() (+32 more)

### Community 6 - "PowerPoint Preview Parser"
Cohesion: 0.11
Nodes (55): all(), at(), background(), Box, buildPptxPreview(), child(), collectText(), colorOf() (+47 more)

### Community 7 - "Image Job Validation"
Cohesion: 0.09
Nodes (45): Image job data flow, allPixelImages(), Loaded, useWorkbench(), WorkbenchState, DetectionWarning, DetectionWarningCode, Dimensions (+37 more)

### Community 8 - "PDF Engine"
Cohesion: 0.08
Nodes (48): readPdf(), parsePages(), addPageNumbers(), addWatermark(), bitsPerPixel(), buildFromDocs(), buildFromPlan(), compressOnce() (+40 more)

### Community 9 - "Plan Execution and File Detection"
Cohesion: 0.07
Nodes (41): DocItem, inspect(), isImageFormat(), ascii(), classifyZip(), extOf(), ISO_IMAGE_BRANDS, KIND_INFO (+33 more)

### Community 10 - "Document Engine Tests"
Cohesion: 0.09
Nodes (22): nodePlatform, qpdf(), processFiles(), exceljs, pdf-lib, vitest, main(), test() (+14 more)

### Community 11 - "PDF Text Editing"
Cohesion: 0.08
Nodes (41): PDF content-stream editing, @pdf-lib/fontkit@1.1.1, @pdf-lib/fontkit, test(), frame(), PdfInline(), block, Edit (+33 more)

### Community 12 - "Document Workbench"
Cohesion: 0.09
Nodes (39): toolForDocOp(), Box, CropPanel(), DocProgress(), DocumentPreview, DocWorkbench(), backToSettings(), clearUrls() (+31 more)

### Community 13 - "Job Contracts and PDF Rendering"
Cohesion: 0.10
Nodes (35): JobError, JobErrorCode, JobStats, toJobError(), ValidationCheck, ValidationReport, DocOp, docOp() (+27 more)

### Community 14 - "Image Worker Client"
Cohesion: 0.08
Nodes (21): Worker protocol v1, Per-job Node process and limits, JobProgress, JobRequest, JobResult, isWorkerRequest(), isWorkerResponse(), PROTOCOL_VERSION (+13 more)

### Community 15 - "Home Workspace"
Cohesion: 0.09
Nodes (41): FilePreview(), artifactId(), blank, DocumentTool, empty, entries(), HomeWorkspace(), adopt() (+33 more)

### Community 16 - "Scanned PDF Analysis"
Cohesion: 0.11
Nodes (32): pdfjs-dist, main(), analyzePage(), cache, inspect(), pdfSource(), Run, sources (+24 more)

### Community 17 - "Local OCR"
Cohesion: 0.10
Nodes (29): Document operation pipeline, tesseract.js, validateOutputs(), Qpdf, EngineInput, Progress, cache, recognize() (+21 more)

### Community 18 - "Organizer Adapters"
Cohesion: 0.07
Nodes (26): OrganizerContext, OrgCtx, PendingImport, CLIP, BlankSpec, OrgItem, OrgKind, OrgSource (+18 more)

### Community 19 - "Image Codecs and Runners"
Cohesion: 0.08
Nodes (31): IMAGE_FORMATS, JobStage, compressTarget, compressTargetParams, computeResize(), convertJpeg, convertJpegParams, convertPng (+23 more)

### Community 20 - "Spreadsheet and Data Engines"
Cohesion: 0.14
Nodes (39): papaparse@^5.7.1, papaparse, cleanCsv(), columnsOf(), csvToJson(), delimitedConvert(), enc(), fail() (+31 more)

### Community 21 - "Language Lexicon and Tokens"
Cohesion: 0.08
Nodes (35): AUDIO, CANNOT, COMMON, correct(), distance(), IMAGE_KINDS, known(), letters() (+27 more)

### Community 22 - "Parser Verb Grammar"
Cohesion: 0.21
Nodes (34): amount(), anchorOf(), byVerb(), command(), compress(), crop(), destination(), edge() (+26 more)

### Community 23 - "MCP Server"
Cohesion: 0.08
Nodes (28): Authenticated loopback HTTP transport, FileGPT local MCP server, fileName, image(), jobs, lookup(), Result, start() (+20 more)

### Community 24 - "Compression Controls UI"
Cohesion: 0.10
Nodes (30): CompressionEffort(), ImageCompressControls(), LOSSY, ModeSwitch(), QualitySlider(), RangeRow(), segClass(), SelectRow() (+22 more)

### Community 25 - "Organizer Dialogs and Thumbnails"
Cohesion: 0.12
Nodes (32): itemLabel(), useOrg(), BlankPageDialog(), submit(), cap(), ImportDialog(), LargePreview(), MoveDialog() (+24 more)

### Community 26 - "Word Layout Reconstruction"
Cohesion: 0.13
Nodes (31): contains(), Base, Block, bottom(), bounds(), Cell, confidence(), end() (+23 more)

### Community 27 - "Tool Catalog and Pages"
Cohesion: 0.10
Nodes (29): AVAILABLE_TOOLS, AvailableBase, AvailableTool, CatalogTool, DOC_TOOLS, DocTool, DRAWN, FORMAT_NAMES (+21 more)

### Community 28 - "Organizer State and Export"
Cohesion: 0.09
Nodes (29): Cols, COLS, Dialog, Dims, doRedo(), doUndo(), isTyping(), MenuState (+21 more)

### Community 29 - "Document Organizer"
Cohesion: 0.15
Nodes (29): cap(), DocumentOrganizer(), apply(), backToOrganizer(), clearUrls(), doDelete(), doDuplicate(), doInsertBlank() (+21 more)

### Community 30 - "Package Scripts"
Cohesion: 0.06
Nodes (33): scripts, assets, bench:docs, build, dev, fixtures, fixtures:docs, fixtures:media (+25 more)

### Community 31 - "Word Fidelity Scoring"
Cohesion: 0.10
Nodes (24): regions(), stats(), [dir, before, name], distance(), main(), mean(), model, normalize() (+16 more)

### Community 32 - "Workflow Compiler"
Cohesion: 0.10
Nodes (24): dominantColor(), name(), describePlan(), describeStep(), pages(), names(), nth(), sizeText() (+16 more)

### Community 33 - "Archive Engine"
Cohesion: 0.15
Nodes (24): jobError(), JobFailure, invalid(), parseRanges(), checkZipBounds(), createZip(), extractArchive(), extractZipEntries() (+16 more)

### Community 34 - "Image Workbench"
Cohesion: 0.13
Nodes (21): CompressionOptions(), choose(), ConfigurationPanel(), ConfigurationPanelProps, PresetOption(), presetPatch(), PRESETS, Field() (+13 more)

### Community 35 - "Parser Statements"
Cohesion: 0.08
Nodes (29): ANCHOR_PHRASES, ANCHORS, becomes(), BELONGS, Body, clean(), CLOCK, constraint() (+21 more)

### Community 36 - "Reliability Test Fixtures"
Cohesion: 0.12
Nodes (20): main(), median(), ms(), ready(), layout(), REPORTED, Upload, ascii85() (+12 more)

### Community 37 - "Image Size Estimates"
Cohesion: 0.13
Nodes (17): CompressPreview(), CompressInput, curveKey(), EstimateSettings, ImageEstimate, probeKey(), ProbeView, useImageEstimate() (+9 more)

### Community 38 - "PDF Editor UI"
Cohesion: 0.14
Nodes (23): base(), ChevronLeftIcon(), ChevronRightIcon(), CloseIcon(), GridIcon(), LayersIcon(), P, RedoIcon() (+15 more)

### Community 39 - "Organizer Thumbnails and Sources"
Cohesion: 0.13
Nodes (16): @dnd-kit/sortable, PlusIcon(), CopyIcon(), DotsIcon(), EyeIcon(), FilterIcon(), RotateCwIcon(), SelectIcon() (+8 more)

### Community 40 - "Organizer Commands"
Cohesion: 0.19
Nodes (21): organize(), originals(), addSource(), clamp(), dropPosition(), duplicateItems(), inOrder(), insertItems() (+13 more)

### Community 41 - "Document Worker"
Cohesion: 0.10
Nodes (18): measureCompressLevel(), Platform, browserQpdf(), abort(), finish(), DocWorkerRequest, DocWorkerResponse, bitmap() (+10 more)

### Community 42 - "Background Removal"
Cohesion: 0.12
Nodes (13): U²-Net small background model, cutout(), onnxruntime-web@^1.31.1, onnxruntime-web, assert, { chromium }, sharp, test() (+5 more)

### Community 43 - "Language Evaluation"
Cohesion: 0.16
Nodes (16): artifacts(), Score, MORE, THIRD, FOURTH, both, FIFTH, small (+8 more)

### Community 44 - "Agent Notes and Decisions"
Cohesion: 0.11
Nodes (10): Two operation registries, Target-size search, config, FileGPT (FileForge), ARCHIVE_LIMITS, Compression support by format, Processing limits, Functional implementation (document engines) (+2 more)

### Community 45 - "Architecture and Output Rules"
Cohesion: 0.09
Nodes (16): Compression estimates from trial encodes, Layered architecture and dependency rule, qpdf protection and unlocking, By-hand operations, ChatGPT widget prototype, Typed job error codes, Five image operations, Resize rules (+8 more)

### Community 46 - "FFmpeg Transcoding"
Cohesion: 0.15
Nodes (9): media(), test(), audioSettings, MediaSettings, videoSettings, FFCore, transcode(), clean() (+1 more)

### Community 47 - "Estimate Worker"
Cohesion: 0.15
Nodes (20): extrapolateFromTiles(), sampleTiles(), ctx2d(), detectAlpha(), encodeSize(), EXACT_PIXELS, handle(), size() (+12 more)

### Community 48 - "Target Size Search"
Cohesion: 0.11
Nodes (17): CompressLevel, DOC_LADDER, DOC_PRESETS, DOC_STRONGEST, DocPresetName, LevelSearch, PDF_LADDER, PDF_STRONGEST (+9 more)

### Community 49 - "Document Operation Registry"
Cohesion: 0.12
Nodes (20): UCategory, COMPRESS_PRESETS, compressFields(), compressParams(), CompressPreset, DocGlyph, DocIntent, IMAGES (+12 more)

### Community 50 - "Word Python Scripts"
Cohesion: 0.10
Nodes (3): Third-party distribution and licence notes, Alternative PDF-to-Word engines, Direct PDF image optimization limits

### Community 51 - "Navigation and Search"
Cohesion: 0.13
Nodes (11): ALL_TOOLS, POPULAR_TOOLS, FileGptLogo(), MegaMenu(), MenuTool(), MenuId, Action, ACTIONS (+3 more)

### Community 52 - "Language Reader and Vocabulary"
Cohesion: 0.13
Nodes (17): Change, clauses(), RULES, COLORS, Format, FORMATS, NOUNS, NOISE (+9 more)

### Community 53 - "Capability Matrix"
Cohesion: 0.14
Nodes (17): Add-an-operation recipe, Extension points, CAPABILITIES.md (generated capability matrix), 65 operations reachable by typing, cell(), head, rows, RUNS (+9 more)

### Community 54 - "Live Workspace Playback"
Cohesion: 0.14
Nodes (17): Edited, LiveWorkspace, asSource(), Confirmation, drafts, Version, cards(), Move (+9 more)

### Community 55 - "Icons"
Cohesion: 0.18
Nodes (20): AnvilMark(), ArrowLeftIcon(), ArrowRightIcon(), AttachIcon(), base(), BoltIcon(), ChevronDownIcon(), CompressIcon() (+12 more)

### Community 56 - "Image Composition Layers"
Cohesion: 0.15
Nodes (17): imageStep, ImageStep, placement, Placement, Change, imageSource(), insertions(), Page (+9 more)

### Community 57 - "Saved Model Scoring"
Cohesion: 0.12
Nodes (16): abstain(), baseline, [baselinePath, rewritePath, jsonPath], { human3: cases }, hybrid, json, labels, plain (+8 more)

### Community 58 - "TypeScript Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 59 - "Tool Status and Task Log"
Cohesion: 0.18
Nodes (14): Local Tesseract OCR, Assistant, editor and comparison verification, Compression performance work, ExcelJS transitive npm advisories, FileGPT workspace verification, Live workspace delivery, Unified workspace delivery, Assistant (+6 more)

### Community 60 - "Release and Benchmark Docs"
Cohesion: 0.18
Nodes (13): Four reported requests (A, B, C, D), FFmpeg media worker, Invented parameters in rewrites, Qwen2.5-0.5B-Instruct q4f16, Release functional checks, Media benchmark and Web Locks check, Native Office read-only checks, Production release d5027e8 on Vercel (+5 more)

### Community 61 - "Browser Test Helpers"
Cohesion: 0.14
Nodes (11): fflate@^0.8.4, fflate, dir, main(), out(), photo(), textPdf(), doc() (+3 more)

### Community 62 - "Office Compression"
Cohesion: 0.18
Nodes (14): searchLevels(), compressOffice(), compressOfficeOnce(), dedupeMedia(), hashBytes(), isJpeg(), isPng(), MEDIA_DIR (+6 more)

### Community 63 - "Request Revision and Undo"
Cohesion: 0.18
Nodes (13): atPage(), changed(), Find, isTool(), PARTS, revise(), Revision, substitute() (+5 more)

### Community 64 - "PDF Organizer Adapter"
Cohesion: 0.18
Nodes (5): createPdfAdapter(), docFor(), render(), RenderQueue, UrlCache

### Community 65 - "Organizer Browser Tests"
Cohesion: 0.14
Nodes (10): doc(), DOCS, initial, item(), open(), pinTop(), pptxSequence(), relsOf() (+2 more)

### Community 66 - "Language Answer Scoring"
Cohesion: 0.20
Nodes (17): blank(), canon(), add(), label(), expected(), Op, OPTIONAL, pageSet() (+9 more)

### Community 67 - "Tool Grid"
Cohesion: 0.20
Nodes (13): CATEGORIES, FileCategory, searchTools(), CategoryFilter(), CategoryValue, SearchIcon(), StarIcon(), PinButton() (+5 more)

### Community 68 - "Parser Reader"
Cohesion: 0.23
Nodes (4): rotate(), swap(), Reader, singular()

### Community 69 - "PDF Image Decoding"
Cohesion: 0.26
Nodes (15): chain(), FILTERS, nameOf(), numberOf(), PIXEL_LIMIT, plainJpeg(), readImage(), shrink() (+7 more)

### Community 70 - "Page Layout and Footer"
Cohesion: 0.20
Nodes (9): Footer(), HashLink(), Navbar(), closeDrawer(), openWorkflows(), trigger(), metadata, RootLayout() (+1 more)

### Community 71 - "File Drop Tracking"
Cohesion: 0.26
Nodes (8): GlobalFileDrop(), DragTracker, filesFromTransfer(), hasIngestHandler(), IngestHandler, IngestSource, resetIngest(), seen

### Community 72 - "Live Workspace Commands"
Cohesion: 0.28
Nodes (14): describe(), LiveWorkspace(), applyTarget(), begin(), cancel(), command(), download(), edit() (+6 more)

### Community 73 - "Parser Positions"
Cohesion: 0.25
Nodes (13): anchor(), anchorAt(), bareSpot(), become(), copy(), docNoun(), ocr(), onePage() (+5 more)

### Community 74 - "Workspace File Composition"
Cohesion: 0.23
Nodes (12): clearArea(), fit(), original(), overlaps(), Source, documentCompression(), compose(), composeFiles() (+4 more)

### Community 75 - "Design System"
Cohesion: 0.18
Nodes (9): Accessibility requirements, Compression presets, Document workspace layout, Page/slide organizer layout, Design tokens, Page/slide organizer: state is the export plan, Redesign verification record, UI redesign (iLovePDF and Jellykit references) (+1 more)

### Community 76 - "Language Evaluation Docs"
Cohesion: 0.22
Nodes (10): 95% goal on clear supported requests (not met), Corrections and partial undo, Known language gaps, Request reading speed (median 9.9 ms to 2.3 ms), Regression scores after fixing, Remarks joined to their request, unseen4 evaluation set (107 requests, 67.3% exact), unseen5 evaluation set (67 requests, 73.1% exact) (+2 more)

### Community 77 - "Image Operation Registry Types"
Cohesion: 0.32
Nodes (6): ImageFormat, JobInput, OperationDefinition, createDefaultRegistry(), OperationRegistry, OutputExpectation

### Community 78 - "Favourite and Recent Tools"
Cohesion: 0.36
Nodes (11): forgetRecent(), NONE, read(), rememberTool(), slugs(), snapshot(), subscribe(), togglePin() (+3 more)

### Community 79 - "Command Parsing Tests"
Cohesion: 0.27
Nodes (7): parseCommand(), Context, Last, Plan, result(), state, variants

### Community 81 - "Typography Tests"
Cohesion: 0.27
Nodes (7): button(), change(), extracted(), input(), region(), save(), zoom()

### Community 82 - "Web Benchmark and Product Brief"
Cohesion: 0.27
Nodes (9): interact(), main(), median(), ROUTES, Vitals, vitals(), Favourite and recent tools, Phase 3: loading, search speed and workers (+1 more)

### Community 83 - "PDF Canvas"
Cohesion: 0.31
Nodes (7): geometry(), ObjectControl(), PdfCanvas(), draw(), PdfFileCanvas(), Box, Layer

### Community 84 - "Image Metadata"
Cohesion: 0.36
Nodes (9): minimalExif(), readExifOrientation(), r16(), r32(), stripImageMetadata(), stripJpeg(), stripPng(), stripWebp() (+1 more)

### Community 85 - "MCP Widget"
Cohesion: 0.33
Nodes (6): serveWidget(), text, widget(), @modelcontextprotocol/sdk@^1.32.2, @modelcontextprotocol/sdk, test()

### Community 87 - "Latin Modern Fonts"
Cohesion: 0.32
Nodes (8): Before/after engine benchmarks, GUST Font License, LaTeX Project Public License, Latin Modern MANIFEST, Latin Modern README, Computer Modern fonts (Donald E. Knuth), Latin Modern font family, LaTeX résumé fixture (fixtures-resume.pdf)

### Community 88 - "MCP Page"
Cohesion: 0.36
Nodes (6): MCPIntegrationCard(), McpManifest(), args, config, McpPage(), metadata

### Community 90 - "PDF Structure Optimizer"
Cohesion: 0.43
Nodes (7): inventory(), geometry(), optimize(), consider(), replace(), saved, structural()

### Community 91 - "Office Printing"
Cohesion: 0.46
Nodes (7): color(), printOffice(), fresh(), page(), row(), space(), text()

### Community 92 - "Journey Tests"
Cohesion: 0.29
Nodes (6): EXT, FIX, fixture(), INPUTS, open(), SHARP_FORMAT

### Community 93 - "Layout Tests"
Cohesion: 0.32
Nodes (6): assertNoClippedControls(), assertNoOverflow(), check(), FIX, SHOTS, VIEWPORTS

### Community 94 - "Office to PDF Conversion"
Cohesion: 0.38
Nodes (3): officePdf(), printSettings, main()

### Community 95 - "Media Worker"
Cohesion: 0.38
Nodes (3): compile(), core(), load()

### Community 96 - "Word Drawing Objects"
Cohesion: 0.48
Nodes (6): Face, image(), anchor(), pos(), emu(), ruleShape()

### Community 98 - "Language Evaluation Script"
Cohesion: 0.33
Nodes (4): asked, groups, summary(), Unseen

### Community 99 - "Office Verification Script"
Cohesion: 0.40
Nodes (5): fx(), jobs, main(), none, outDir

### Community 100 - "Theme Toggle"
Cohesion: 0.53
Nodes (4): MoonIcon(), SunIcon(), subscribe(), ThemeToggle()

## Ambiguous Edges - Review These
- `Compression support by format` → `FFmpeg media worker`  [AMBIGUOUS]
  SUPPORTED_FORMATS.md · relation: conceptually_related_to

## Knowledge Gaps
- **9 isolated node(s):** `Layered architecture and dependency rule`, `Authenticated loopback HTTP transport`, `Resize rules`, `Redesign verification record`, `Native Office read-only checks` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 702 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **13 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `pdf-lib` connect `Document Engine Tests` to `Package Dependencies`, `Test and Benchmark Scripts`, `PDF Engine`, `Plan Execution and File Detection`, `PDF Text Editing`, `Job Contracts and PDF Rendering`, `Scanned PDF Analysis`, `Local OCR`, `Word Layout Reconstruction`, `Reliability Test Fixtures`, `PDF Editor UI`, `Organizer Commands`, `Browser Test Helpers`, `Organizer Browser Tests`, `PDF Image Decoding`, `Workspace File Composition`, `Typography Tests`, `Compression Benchmark`, `PDF Structure Optimizer`, `Office to PDF Conversion`?**
  _High betweenness centrality (0.054) - this node is a cross-community bridge._
- **What connects `Layered architecture and dependency rule`, `Authenticated loopback HTTP transport`, `Resize rules` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Language Interpreter World` be split into smaller, more focused modules?**
  _Cohesion score 0.07547169811320754 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Document Preview and Attachments` to `Package Dependencies`, `Command Bar and Assistant UI`, `Image Job Validation`, `PDF Text Editing`, `Document Workbench`, `Home Workspace`, `Organizer Adapters`, `Compression Controls UI`, `Organizer Dialogs and Thumbnails`, `Organizer State and Export`, `Image Workbench`, `Image Size Estimates`, `PDF Editor UI`, `Organizer Thumbnails and Sources`, `Navigation and Search`, `Live Workspace Playback`, `Icons`, `Tool Grid`, `Page Layout and Footer`, `File Drop Tracking`, `Favourite and Recent Tools`, `PDF Canvas`, `MCP Page`, `Theme Toggle`?**
  _High betweenness centrality (0.054) - this node is a cross-community bridge._
- **Should `Package Dependencies` be split into smaller, more focused modules?**
  _Cohesion score 0.036036036036036036 - nodes in this community are weakly interconnected._
- **Why does `formatBytes()` connect `Document Workbench` to `Document Preview and Attachments`, `Test and Benchmark Scripts`, `Command Bar and Assistant UI`, `Image Job Validation`, `Plan Execution and File Detection`, `Job Contracts and PDF Rendering`, `Home Workspace`, `Local OCR`, `Image Codecs and Runners`, `Compression Controls UI`, `Organizer State and Export`, `Document Organizer`, `Workflow Compiler`, `Archive Engine`, `Image Workbench`, `Organizer Thumbnails and Sources`, `Live Workspace Playback`, `Office Compression`, `Live Workspace Commands`, `Workspace File Composition`?**
  _High betweenness centrality (0.042) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Compression support by format` and `FFmpeg media worker`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._