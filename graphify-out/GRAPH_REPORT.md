# Graph Report - FileForge  (2026-12-23)

## Corpus Check
- 376 files · ~302,106 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 19 file(s) not represented in the graph (top: .otf 7, .log 7, (none) 1)

## Summary
- 2796 nodes · 8581 edges · 98 communities (84 shown, 14 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 419 edges (avg confidence: 0.86)
- Token cost: 116,737 input · 0 output

## Community Hubs (Navigation)
- Request Parser Grammar
- Live Workspace and Layers
- Language Interpreter World
- Assistant Workflow Runner
- Tool Catalog and Pages
- Command Bar and Icons
- PDF Engine
- Document Workbench
- PowerPoint Preview Parser
- Document Job Engine
- Media Transcoding and Operation Registry
- PDF to Word Engine
- Home Workspace
- Document Preview and Comparison
- Plan Interpretation and Revision
- Image Worker Client
- Office Package Merging
- Archive Engine
- Organizer State and Export
- Navigation and Search
- Package Dependencies
- Document Organizer
- Image Workbench
- Language Model Scoring
- Organizer Dialogs and Thumbnails
- PDF Text Editing
- Language Evaluation
- Language Lexicon and Tokens
- Image Codecs and Runners
- Spreadsheet and Data Engines
- Compression Controls UI
- Image Operation Registry
- Package Scripts
- Reliability Test Fixtures
- Release and Benchmark Docs
- Word Fidelity Scoring
- Design System
- Image Job Validation
- MCP Server
- Scanned Word Recognition
- Office Compression
- Organizer Types and Export Panel
- Agent Notes and Decisions
- Image Size Estimates
- Background Removal
- Browser Test Suite
- File Drop Tracking
- Organizer Adapters
- Document Worker
- File Type Detection
- Architecture and Local MCP
- Development Dependencies
- Command Parsing and Target Size Tests
- Estimate Worker
- Language Reader and Vocabulary
- PDF Editor UI
- Word Document Writer
- Capability Matrix
- Word Layout Reconstruction
- TypeScript Config
- Organizer Browser Tests
- PDF Image Decoding
- PDF Organizer Adapter
- Office Benchmarks and Checks
- Product Principles and Positioning
- Office Printing
- Measured Output Rules
- Latin Modern Fonts
- Live and MCP Tests
- Codec and Media Benchmarks
- Typography Tests
- MCP Widget
- Compression Benchmark
- PDF Pipeline Tests
- Media Job Queue
- Local Word Recognition Harness
- Document Journey Tests
- Word Fidelity Tests
- Thumbnail Handlers
- Inline Workspace Test Helper
- Journey Tests
- Layout Tests
- Media Worker
- Document Fixture Generator
- Image Fixture Generator
- ESLint Setup
- TypeScript and Asset Scripts
- Organizer Menu
- Touch Emulation
- OCR Recognition Helpers
- FFmpeg Type Declarations

## God Nodes (most connected - your core abstractions)
1. `jobError()` - 99 edges
2. `JobFailure` - 90 edges
3. `DocumentOrganizer()` - 81 edges
4. `formatBytes()` - 71 edges
5. `stem()` - 66 edges
6. `World` - 56 edges
7. `pdf-lib` - 52 edges
8. `react` - 48 edges
9. `Trouble` - 47 edges
10. `HomeWorkspace()` - 44 edges

## Surprising Connections (you probably didn't know these)
- `Tool index` --conceptually_related_to--> `ToolGrid()`  [INFERRED]
  DESIGN.md → src/app/components/ToolGrid.tsx
- `No fabricated numbers` --rationale_for--> `DownloadResult()`  [INFERRED]
  DESIGN.md → src/app/components/DownloadResult.tsx
- `Drop zone comes first` --rationale_for--> `GlobalFileDrop()`  [INFERRED]
  DESIGN.md → src/app/components/GlobalFileDrop.tsx
- `Component inventory` --references--> `MCPIntegrationCard()`  [INFERRED]
  DESIGN.md → src/app/components/MCPIntegrationCard.tsx
- `Component inventory` --references--> `McpManifest()`  [INFERRED]
  DESIGN.md → src/app/components/McpManifest.tsx

## Import Cycles
- 3-file cycle: `src/app/components/DocWorkbench.tsx -> src/app/components/organizer/DocumentOrganizer.tsx -> src/app/components/organizer/ExportPanel.tsx -> src/app/components/DocWorkbench.tsx`

## Hyperedges (group relationships)
- **PDF to Word reconstruction and validation** — tasks_word_fidelity_review, tasks_word_measurement_protocol, tasks_scanned_tables_in_word, tool_status_word_export_modes, tool_status_word_local_validation, tasks_alternative_word_engines [INFERRED 0.85]
- **Typed request to validated result** — tool_status_typed_instructions, docs_language_evaluation_remarks, docs_language_evaluation_corrections, src_core_plan, src_lib_assistant_runplan, src_core_lifecycle [INFERRED 0.85]
- **Validated, measured output as a trust guarantee** — claude_real_processing_only, design_no_fabricated_numbers, docs_decisions_adr_008, supported_formats_safety, docs_architecture_document_operations [INFERRED 0.85]
- **Evidence for typed-request accuracy** — docs_language_evaluation_unseen4, docs_language_evaluation_unseen5, tests_language_holdout, tool_status_language_accuracy, docs_language_evaluation_first_run_rule, docs_language_evaluation_accuracy_goal [INFERRED 0.95]
- **Evidence behind the deterministic assistant** — tool_status_assistant, tool_status_language_accuracy, docs_local_model_evaluation_deterministic_parser, docs_local_model_evaluation_invented_parameters, claude_no_partial_requests [INFERRED 0.85]
- **Swatch book visual system** — design_field, design_sheet, design_swatches, design_file_fan, design_tool_index, design_file_type_colours, design_pine_action_colour [EXTRACTED 1.00]
- **Honest output principles** — design_no_fabricated_numbers, design_honest_catalogue, product_real_processing_only, product_evidence_on_hand, claude_real_processing_only [INFERRED 0.85]
- **Local-first product stance** — product_positioning, product_no_third_party_hosts, product_originals_never_changed, design_files_stay_local [INFERRED 0.75]

## Communities (98 total, 14 thin omitted)

### Community 0 - "Request Parser Grammar"
Cohesion: 0.08
Nodes (83): Format, amount(), anchor(), ANCHOR_PHRASES, anchorAt(), anchorOf(), ANCHORS, bareSpot() (+75 more)

### Community 1 - "Live Workspace and Layers"
Cohesion: 0.05
Nodes (60): describe(), Edited, LiveWorkspace, nextStamp(), Confirmation, drafts, LiveWorkspace(), applyTarget() (+52 more)

### Community 2 - "Language Interpreter World"
Cohesion: 0.13
Nodes (19): Ask, picture(), span(), spec(), World, can(), mergeable(), put() (+11 more)

### Community 3 - "Assistant Workflow Runner"
Cohesion: 0.07
Nodes (53): finish(), isImageFormat(), opAcceptsFiles(), describePlan(), describeStep(), pages(), names(), nth() (+45 more)

### Community 4 - "Tool Catalog and Pages"
Cohesion: 0.06
Nodes (54): Component inventory, ALL_TOOLS, AvailableBase, AvailableTool, CatalogTool, CATEGORIES, categoryLabel(), DOC_TOOLS (+46 more)

### Community 5 - "Command Bar and Icons"
Cohesion: 0.07
Nodes (44): Workspace interface, Page(), Assistant(), saveCommand(), CommandBar(), completions(), NOTHING, Run (+36 more)

### Community 6 - "PDF Engine"
Cohesion: 0.08
Nodes (55): parsePages(), parseRanges(), addPageNumbers(), addWatermark(), bitsPerPixel(), buildFromDocs(), buildFromPlan(), compressOnce() (+47 more)

### Community 7 - "Document Workbench"
Cohesion: 0.07
Nodes (46): main(), toolForDocOp(), Box, CropPanel(), DocItem, DocProgress(), DocumentPreview, DocWorkbench() (+38 more)

### Community 8 - "PowerPoint Preview Parser"
Cohesion: 0.11
Nodes (55): all(), at(), background(), Box, buildPptxPreview(), child(), collectText(), colorOf() (+47 more)

### Community 9 - "Document Job Engine"
Cohesion: 0.11
Nodes (37): Document operation pipeline, printSettings, JobError, JobErrorCode, JobStats, ValidationCheck, ValidationReport, DocOp (+29 more)

### Community 10 - "Media Transcoding and Operation Registry"
Cohesion: 0.06
Nodes (36): media(), test(), MCPIntegrationCard(), McpManifest(), args, config, McpPage(), metadata (+28 more)

### Community 11 - "PDF to Word Engine"
Cohesion: 0.09
Nodes (29): image(), officePdf(), readPdf(), nodePlatform, qpdf(), processFiles(), pdf-lib, pdfjs-dist (+21 more)

### Community 12 - "Home Workspace"
Cohesion: 0.07
Nodes (47): fflate, Ready, artifactId(), blank, DocumentTool, empty, entries(), HomeWorkspace() (+39 more)

### Community 13 - "Document Preview and Comparison"
Cohesion: 0.07
Nodes (36): react, Attachments(), FileThumbnail(), OfficeThumb, PdfPreview, Preview, Slide, Thumb() (+28 more)

### Community 14 - "Plan Interpretation and Revision"
Cohesion: 0.06
Nodes (43): submit(), ACTS(), Context, contradiction(), corrected(), named(), DOCS, interpret() (+35 more)

### Community 15 - "Image Worker Client"
Cohesion: 0.07
Nodes (27): Worker protocol v1, Per-job Node process and limits, Loaded, useWorkbench(), WorkbenchState, JobProgress, JobRequest, JobResult (+19 more)

### Community 16 - "Office Package Merging"
Cohesion: 0.15
Nodes (49): makeDecks(), text(), addBlankSlide(), blankLayout(), bodyParts(), cleanOffice(), CopyCtx, copyPart() (+41 more)

### Community 17 - "Archive Engine"
Cohesion: 0.09
Nodes (43): jobError(), JobFailure, invalid(), checkZipBounds(), createZip(), extractArchive(), extractZipEntries(), gunzipBounded() (+35 more)

### Community 18 - "Organizer State and Export"
Cohesion: 0.09
Nodes (44): Cols, COLS, Dialog, Dims, doRedo(), doUndo(), isTyping(), MenuState (+36 more)

### Community 19 - "Navigation and Search"
Cohesion: 0.07
Nodes (29): nextConfig, next, AVAILABLE_TOOLS, POPULAR_TOOLS, FileGptLogo(), Footer(), HashLink(), ChevronDownIcon() (+21 more)

### Community 20 - "Package Dependencies"
Cohesion: 0.06
Nodes (48): dependencies, @dnd-kit/core@^6.3.1, @dnd-kit/sortable@^10.0.0, @dnd-kit/utilities@^3.2.2, docx-preview@^0.4.1, exceljs@^4.4.0, fast-xml-parser@^5.12.1, fflate@^0.8.4 (+40 more)

### Community 21 - "Document Organizer"
Cohesion: 0.12
Nodes (43): cap(), DocumentOrganizer(), apply(), backToOrganizer(), clearUrls(), doDelete(), doDuplicate(), doInsertBlank() (+35 more)

### Community 22 - "Image Workbench"
Cohesion: 0.08
Nodes (35): categoryForFile(), toolForOperation(), compressInput(), CompressPreview(), CompressionOptions(), choose(), CompressPreset, ConfigurationPanel() (+27 more)

### Community 23 - "Language Model Scoring"
Cohesion: 0.06
Nodes (38): 95% goal on clear supported requests (not met), Corrections and partial undo, Known language gaps, Request reading speed (median 9.9 ms to 2.3 ms), Regression scores after fixing, unseen4 evaluation set (107 requests, 67.3% exact), unseen5 evaluation set (67 requests, 73.1% exact), interact() (+30 more)

### Community 24 - "Organizer Dialogs and Thumbnails"
Cohesion: 0.10
Nodes (40): itemLabel(), useOrg(), BlankPageDialog(), submit(), cap(), ImportDialog(), LargePreview(), MoveDialog() (+32 more)

### Community 25 - "PDF Text Editing"
Cohesion: 0.09
Nodes (36): @pdf-lib/fontkit@1.1.1, @pdf-lib/fontkit, test(), block, editable(), editPdf(), editSchema, fonts (+28 more)

### Community 26 - "Language Evaluation"
Cohesion: 0.10
Nodes (33): artifacts(), blank(), canon(), add(), label(), expected(), Op, OPTIONAL (+25 more)

### Community 27 - "Language Lexicon and Tokens"
Cohesion: 0.08
Nodes (35): AUDIO, CANNOT, COMMON, correct(), distance(), IMAGE_KINDS, known(), letters() (+27 more)

### Community 28 - "Image Codecs and Runners"
Cohesion: 0.09
Nodes (33): zod, IMAGE_FORMATS, JobStage, FieldSpec, BUILT_IN_OPERATIONS, compressTarget, compressTargetParams, computeResize() (+25 more)

### Community 29 - "Spreadsheet and Data Engines"
Cohesion: 0.14
Nodes (36): cleanCsv(), columnsOf(), csvToJson(), delimitedConvert(), enc(), fail(), flatten(), formatJson() (+28 more)

### Community 30 - "Compression Controls UI"
Cohesion: 0.11
Nodes (30): CompressionEffort(), ImageCompressControls(), LOSSY, ModeSwitch(), QualitySlider(), RangeRow(), segClass(), SelectRow() (+22 more)

### Community 31 - "Image Operation Registry"
Cohesion: 0.12
Nodes (19): WorkbenchProps, DetectionWarningCode, ImageFormat, JobInput, FieldCondition, OPERATION_IDS, OperationCategory, OperationDefinition (+11 more)

### Community 32 - "Package Scripts"
Cohesion: 0.06
Nodes (33): scripts, assets, bench:docs, build, dev, fixtures, fixtures:docs, fixtures:media (+25 more)

### Community 33 - "Reliability Test Fixtures"
Cohesion: 0.11
Nodes (21): main(), median(), ms(), ready(), layout(), REPORTED, Upload, ascii85() (+13 more)

### Community 34 - "Release and Benchmark Docs"
Cohesion: 0.11
Nodes (23): Four reported requests (A, B, C, D), Local Tesseract OCR, Invented parameters in rewrites, Qwen2.5-0.5B-Instruct q4f16, Release functional checks, Native Office read-only checks, Production release d5027e8 on Vercel, npm run verify gates (+15 more)

### Community 35 - "Word Fidelity Scoring"
Cohesion: 0.10
Nodes (23): regions(), stats(), [dir, before, name], distance(), main(), mean(), model, normalize() (+15 more)

### Community 36 - "Design System"
Cohesion: 0.10
Nodes (20): Document workspace layout, Field, File fan, File-type colours, Sheet, Swatches, Design tokens, Tool index (+12 more)

### Community 37 - "Image Job Validation"
Cohesion: 0.13
Nodes (20): Image job data flow, FileKind, FormatInfo, ascii(), AVIF_BRANDS, FORMATS, HEIC_BRANDS, looksLikeSvg() (+12 more)

### Community 38 - "MCP Server"
Cohesion: 0.10
Nodes (22): fileName, jobs, lookup(), Result, start(), cancel(), finish(), stop() (+14 more)

### Community 39 - "Scanned Word Recognition"
Cohesion: 0.15
Nodes (22): tesseract.js@^7.0.0, tesseract.js, Run, detectGrids(), detectRules(), estimateTilt(), faintRule(), Grid (+14 more)

### Community 40 - "Office Compression"
Cohesion: 0.11
Nodes (22): CompressLevel, DOC_PRESETS, DOC_STRONGEST, DocPresetName, LevelSearch, PDF_LADDER, PDF_STRONGEST, searchLevels() (+14 more)

### Community 41 - "Organizer Types and Export Panel"
Cohesion: 0.12
Nodes (18): Page/slide organizer layout, Page/slide organizer: state is the export plan, OrganizerContext, OrgCtx, PendingImport, ExportPhase, ExportSettings(), FilterIcon() (+10 more)

### Community 42 - "Agent Notes and Decisions"
Cohesion: 0.09
Nodes (13): Two operation registries, Codec comparison, Target-size search, Client-side canvas conversion with output check, FileGPT Image Studio widget (widget.html), config, FileGPT (FileForge), ARCHIVE_LIMITS (+5 more)

### Community 43 - "Image Size Estimates"
Cohesion: 0.13
Nodes (17): CompressInput, curveKey(), EstimateSettings, ImageEstimate, probeKey(), ProbeView, useImageEstimate(), bytesAtQuality() (+9 more)

### Community 44 - "Background Removal"
Cohesion: 0.12
Nodes (14): U²-Net small background model, cutout(), onnxruntime-web@^1.31.1, onnxruntime-web, sharp, assert, { chromium }, sharp (+6 more)

### Community 45 - "Browser Test Suite"
Cohesion: 0.09
Nodes (5): @playwright/test, DOCS, FIX, Spec, errors

### Community 46 - "File Drop Tracking"
Cohesion: 0.17
Nodes (16): Single file ingestion path, GlobalFileDrop(), UploadIcon(), SHEETS, UniversalDropzone(), UniversalDropzoneProps, DragTracker, filesFromTransfer() (+8 more)

### Community 47 - "Organizer Adapters"
Cohesion: 0.11
Nodes (15): CLIP, PptxPreview, PreviewPara, PreviewShape, SlidePreview, adapterFor(), createPptxAdapter(), emuToCm() (+7 more)

### Community 48 - "Document Worker"
Cohesion: 0.10
Nodes (17): toJobError(), measureCompressLevel(), Platform, browserQpdf(), abort(), finish(), bitmap(), Entry (+9 more)

### Community 49 - "File Type Detection"
Cohesion: 0.17
Nodes (18): DetectionWarning, Dimensions, detectBlob(), detectFile(), DetectionResult, extensionOf(), jpegDimensions(), pngDimensions() (+10 more)

### Community 50 - "Architecture and Local MCP"
Cohesion: 0.10
Nodes (19): Third-party distribution and licence notes, Layered architecture and dependency rule, FFmpeg media worker, PDF content-stream editing, qpdf protection and unlocking, ChatGPT widget prototype, Authenticated loopback HTTP transport, FileGPT local MCP server (+11 more)

### Community 51 - "Development Dependencies"
Cohesion: 0.09
Nodes (22): devDependencies, @playwright/test@^1.65.2, prettier@^3.10.2, sharp@^0.35.6, tailwindcss@4.3.3, @tailwindcss/postcss@^4.3.3, tsx@^4.23.15, @types/node@^22.20.7 (+14 more)

### Community 52 - "Command Parsing and Target Size Tests"
Cohesion: 0.11
Nodes (14): vitest, parseCommand(), DOC_LADDER, Effort, EncodeAttempt, LOSSLESS_QUALITY, searchBudget(), SearchEncoder (+6 more)

### Community 53 - "Estimate Worker"
Cohesion: 0.15
Nodes (20): extrapolateFromTiles(), sampleTiles(), ctx2d(), detectAlpha(), encodeSize(), EXACT_PIXELS, handle(), size() (+12 more)

### Community 54 - "Language Reader and Vocabulary"
Cohesion: 0.13
Nodes (17): Remarks joined to their request, Change, clauses(), RULES, COLORS, FORMATS, NOUNS, NOISE (+9 more)

### Community 55 - "PDF Editor UI"
Cohesion: 0.16
Nodes (14): modes, PdfEditor(), apply(), commit(), replace(), room(), Thumbnail(), View (+6 more)

### Community 56 - "Word Document Writer"
Cohesion: 0.21
Nodes (18): image(), twips(), advance(), cache, familyName(), middle(), scanTypeface(), anchor() (+10 more)

### Community 57 - "Capability Matrix"
Cohesion: 0.13
Nodes (17): Add-an-operation recipe, Extension points, CAPABILITIES.md (generated capability matrix), By-hand operations, 65 operations reachable by typing, cell(), head, rows (+9 more)

### Community 58 - "Word Layout Reconstruction"
Cohesion: 0.21
Nodes (18): contains(), Base, Block, bottom(), bounds(), Cell, confidence(), end() (+10 more)

### Community 60 - "TypeScript Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 61 - "Organizer Browser Tests"
Cohesion: 0.14
Nodes (10): doc(), DOCS, initial, item(), open(), pinTop(), pptxSequence(), relsOf() (+2 more)

### Community 62 - "PDF Image Decoding"
Cohesion: 0.26
Nodes (15): chain(), FILTERS, nameOf(), numberOf(), PIXEL_LIMIT, plainJpeg(), readImage(), shrink() (+7 more)

### Community 63 - "PDF Organizer Adapter"
Cohesion: 0.16
Nodes (3): createPdfAdapter(), RenderQueue, UrlCache

### Community 64 - "Office Benchmarks and Checks"
Cohesion: 0.18
Nodes (9): fx(), kb(), main(), platform, fx(), jobs, main(), none (+1 more)

### Community 65 - "Product Principles and Positioning"
Cohesion: 0.20
Nodes (8): Accessibility requirements, Accessibility & Inclusion, Brand Commitments, Evidence on Hand, Operating Context, Positioning, Product Purpose, Users

### Community 66 - "Office Printing"
Cohesion: 0.30
Nodes (9): sheetPrint, SheetPrint, color(), printOffice(), fresh(), page(), row(), space() (+1 more)

### Community 67 - "Measured Output Rules"
Cohesion: 0.22
Nodes (4): Compression presets, Compression estimates from trial encodes, Product Principles, Intelligent compression with measured estimates

### Community 68 - "Latin Modern Fonts"
Cohesion: 0.22
Nodes (11): Before/after engine benchmarks, GUST Font License, LaTeX Project Public License, Latin Modern MANIFEST, Latin Modern README, Computer Modern fonts (Donald E. Knuth), Latin Modern font family, Editable Word fidelity review (+3 more)

### Community 69 - "Live and MCP Tests"
Cohesion: 0.20
Nodes (3): test(), fixtures(), ingest()

### Community 71 - "Typography Tests"
Cohesion: 0.27
Nodes (7): button(), change(), extracted(), input(), region(), save(), zoom()

### Community 72 - "MCP Widget"
Cohesion: 0.33
Nodes (6): serveWidget(), text, widget(), @modelcontextprotocol/sdk@^1.32.2, @modelcontextprotocol/sdk, test()

### Community 74 - "PDF Pipeline Tests"
Cohesion: 0.36
Nodes (5): main(), PDF conversion and compression verification, Scanned tables in Word, load(), pdfCase()

### Community 75 - "Media Job Queue"
Cohesion: 0.31
Nodes (8): inTurn(), mediaJob(), cancelled(), encode(), fail(), finish(), rest(), wake()

### Community 76 - "Local Word Recognition Harness"
Cohesion: 0.31
Nodes (6): create(), jpeg(), wordRecognition(), scan(), stop(), visual()

### Community 77 - "Document Journey Tests"
Cohesion: 0.25
Nodes (4): doc(), DOCS, pick(), Fully implemented and tested tools

### Community 78 - "Word Fidelity Tests"
Cohesion: 0.46
Nodes (3): main(), paintResource(), Factory

### Community 81 - "Journey Tests"
Cohesion: 0.29
Nodes (6): EXT, FIX, fixture(), INPUTS, open(), SHARP_FORMAT

### Community 82 - "Layout Tests"
Cohesion: 0.32
Nodes (6): assertNoClippedControls(), assertNoOverflow(), check(), FIX, SHOTS, VIEWPORTS

### Community 83 - "Media Worker"
Cohesion: 0.38
Nodes (3): compile(), core(), load()

### Community 84 - "Document Fixture Generator"
Cohesion: 0.43
Nodes (5): dir, main(), out(), photo(), textPdf()

### Community 85 - "Image Fixture Generator"
Cohesion: 0.48
Nodes (5): alphaPng(), FIXTURE_DIR, makeFixtures(), noise(), globalSetup()

### Community 86 - "ESLint Setup"
Cohesion: 0.33
Nodes (5): eslintConfig, eslint@^10, eslint-config-next@16.5.1, eslint, eslint-config-next

### Community 87 - "TypeScript and Asset Scripts"
Cohesion: 0.33
Nodes (4): typescript@^5, typescript, result, source

### Community 88 - "Organizer Menu"
Cohesion: 0.40
Nodes (4): Menu(), close(), onKey(), MenuEntry

## Ambiguous Edges - Review These
- `Compression support by format` → `FFmpeg media worker`  [AMBIGUOUS]
  SUPPORTED_FORMATS.md · relation: conceptually_related_to

## Knowledge Gaps
- **11 isolated node(s):** `Unified workspace delivery`, `Layered architecture and dependency rule`, `Known language gaps`, `Authenticated loopback HTTP transport`, `Resize rules` (+6 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 707 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **14 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `Document Preview and Comparison` to `Live Workspace and Layers`, `Tool Catalog and Pages`, `Command Bar and Icons`, `Document Workbench`, `Media Transcoding and Operation Registry`, `Home Workspace`, `Image Worker Client`, `Organizer State and Export`, `Navigation and Search`, `Package Dependencies`, `Document Organizer`, `Image Workbench`, `Organizer Dialogs and Thumbnails`, `Compression Controls UI`, `Organizer Types and Export Panel`, `Image Size Estimates`, `File Drop Tracking`, `Organizer Adapters`, `PDF Editor UI`, `Organizer Menu`?**
  _High betweenness centrality (0.052) - this node is a cross-community bridge._
- **What connects `Unified workspace delivery`, `Layered architecture and dependency rule`, `Known language gaps` to the rest of the system?**
  _11 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Request Parser Grammar` be split into smaller, more focused modules?**
  _Cohesion score 0.07822776047075113 - nodes in this community are weakly interconnected._
- **Why does `pdf-lib` connect `PDF to Word Engine` to `Assistant Workflow Runner`, `PDF Engine`, `Document Job Engine`, `Home Workspace`, `Organizer State and Export`, `Package Dependencies`, `PDF Text Editing`, `Reliability Test Fixtures`, `Browser Test Suite`, `PDF Editor UI`, `Word Document Writer`, `Organizer Browser Tests`, `PDF Image Decoding`, `Office Benchmarks and Checks`, `Office Printing`, `Live and MCP Tests`, `Typography Tests`, `Compression Benchmark`, `PDF Pipeline Tests`, `Document Journey Tests`, `Document Fixture Generator`?**
  _High betweenness centrality (0.048) - this node is a cross-community bridge._
- **Should `Live Workspace and Layers` be split into smaller, more focused modules?**
  _Cohesion score 0.051189400782896716 - nodes in this community are weakly interconnected._
- **Why does `formatBytes()` connect `Compression Controls UI` to `Live Workspace and Layers`, `Assistant Workflow Runner`, `Command Bar and Icons`, `Document Workbench`, `Document Job Engine`, `Home Workspace`, `Document Preview and Comparison`, `Archive Engine`, `Organizer State and Export`, `Document Organizer`, `Image Workbench`, `Image Codecs and Runners`, `Image Job Validation`, `Office Compression`, `Organizer Types and Export Panel`, `Browser Test Suite`, `File Type Detection`?**
  _High betweenness centrality (0.044) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Compression support by format` and `FFmpeg media worker`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._