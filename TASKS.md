# FileForge — tasks

## 2026-12-12 · Assistant, editor and comparison verification

- [x] Lint and typecheck passed. All 421 unit tests passed in 11 files. The production Chromium suites passed 18/18 plus 7/7 with the coordinated 54-slide test repeated. Additional downloads covered three Office commands, WebP followed by 1080px resize, typo-tolerant PDF compression and a single landscape Excel print area. The Next production build generated 77 pages.
- [x] Inspected Office screenshots. Fixed CSS alpha parsing, triangle outlines, shape transforms and opacity after seeing incorrect colors and geometry in the PowerPoint export. Rechecked the four-page PDF in Chromium.

- [x] Compound commands, omitted verbs, spelling corrections, lists, ranges, written positions, original-source moves and removals, selected-item follow-ups, swaps, copies, alternating and blank slides. The two Assistant unit suites passed 219 tests. The generated vocabulary matrix checks parsed arguments and executes moves against stable IDs. This is fixture coverage, not an estimate for unseen prompts.
- [x] Chromium exported a 31 + 23 slide presentation. After coordinated moves B17 occupied position 41 and A05 occupied 17. The test checked all 54 labels and slide relationships. Follow-up, transaction undo, and two sets of 12 PDF pages or slides also passed.
- [x] Checked real image compression, cutout and two PDF renders in the shared viewer. Inspected desktop and 390px captures including the transparent foreground. PDF text comparison checks extracted strings on the selected page only.
- [x] Tested a native PDF edit, an image-only page and a mixed page with English OCR on a colored background. Downloads contained the new text and retained the second page. A separate download contained an editable AcroForm value and a Unicode font map after a Greek edit. OCR uses approximate size, color and background. Visual replacement leaves source content recoverable.
- [x] Local DOCX, PPTX and XLSX downloads reopened with one, four and two pages respectively, including expected text operators. SDK stdio and authenticated loopback HTTP passed. The stdio conversion check reopened four slides as four PDF pages.
- [x] Repeated both production PowerPoint download paths after the color fix. The green theme screenshot check passed. A separate production test confirmed Times, 14pt and #336699 on a colored table, removal of the original native token, preservation of a rotated label and visual replacement on a second page with an embedded Greek subset. Across the focused runs 25 distinct production Chromium tests passed.
- [ ] Next extend the native text matcher to rotated runs with verified transforms. The current editor leaves rotated text intact. Visual replacement cannot remove existing invisible OCR text. Complex backgrounds, table intersections, image replacement, automatic paragraph reflow and full script coverage remain unsupported or unverified.
- [ ] Compare Office outputs against reference renderings before expanding fidelity claims. The two tested LibreOffice WASM packages stalled during initialization or save and were removed. Browser conversion currently uses the limited local exporter documented in TOOL_STATUS.md.

## 2026-12-12 · Earlier browser verification

- [x] Trace the original ONNX error in Chromium. The WebGPU entry requested a missing asyncify MJS (404). The local CPU entry now loads its own MJS and WASM. Run `node scripts/check-cutout.cjs` against localhost:3000 for three formats, forced failure, retry, session reuse and alpha checks.
- [x] Preview before inference, thumbnail selection, comparison, zoom, pan, backdrop composition and PNG export. Desktop and 390px screenshots inspected.
- [x] Assistant commands share organizer state. Two 12-item sources for both PDF and PPTX passed the move, range deletion, undo and exact export sequence checks. Image compression, WebP follow-up and undo passed.
- [x] SDK stdio and loopback HTTP tests passed. Inspector merge produced an eight-page PDF. Live host invocation remains unverified.
- [ ] Verify Windows Word automation after a locked input file. This is separate from the limited browser exporter.
- [x] Browser download checks for Assistant DOCX and XLSX merge, metadata removal followed by ZIP, resize and PDF merge followed by target compression. Parser tests cover all 15 example commands.
- [x] PDF.js independently checked passwords, permissions, encryption and decryption. Chromium verified inline text, undo/redo and vector highlight export. Added rectangle, bitmap and signature image, reopened the exported PDF, deleted the rectangle and checked a separate visual replacement download.
- [x] Production build generated 74 pages. Final lint and typecheck passed. The focused production Chromium suite passed 11/11 on localhost.
- [x] Local media downloads (MP3, MP4, WebM), editable DOCX, OCR, crop and malformed PDF handling passed Chromium. Checked real text, sheet data, ZIP listings, rendered PDF pages and slide previews. Word preview extracts text only.
- [x] Desktop drag, keyboard move, right-click operations and exact exports passed. Both 390px touch-emulated organizers passed the two-column layout, long press, autoscroll, selection, menu and export tests. The tests wait for keyboard drag announcements and inertial scrolling to settle.
- [x] Unit rerun passed 218 tests with one worker and 30s test timeout. The first run timed out in CSV conversion during concurrent checks.
- [ ] Preserve unsaved organizer layouts when switching Assistant sessions. Test actual desktop clients and remote ChatGPT host separately.

Optional language models were evaluated from the [WebLLM guide](https://webllm.mlc.ai/docs/user/get_started.html) and [Transformers.js documentation](https://huggingface.co/docs/transformers.js/index). WebLLM requires WebGPU. Neither model runtime was enabled for interpretation. No model was chosen, benchmarked or downloaded for commands.

## Local processing extension · 2026-12-12

- [x] Native registry, stdio, loopback HTTP, scoped file handling, worker process limits, workflows, cancellation, status and /mcp installation UI. Inspector exercised PDF merge. Codex registration used an isolated profile.
- [x] Separate MCP Apps image widget with user selection and local download. Chromium exercised the resource over HTTP.
- [x] AES-256 protection and password unlock via qpdf WASM, browser and Node. Independent PDF.js checks and Chromium download passed.
- [x] Interactive image crop with aspect presets, rotation and numeric bounds. Browser and Sharp output tests passed.
- [x] Editable DOCX export for horizontal text, basic aligned rows and direct JPEGs. Tested fixture conversion and browser download.
- [x] PDF text editor first supported subset. Inline edit, undo, redo, download and extracted output checks passed on standard-font text.
- [ ] Extend the editor beyond isolated WinAnsi Type 1 runs. Add subset fonts, wider operator support, find and replace, scanned region corrections, object editing, forms and mobile acceptance tests.
- [ ] Verify real Claude Code, Claude Desktop, Codex tool invocation and ChatGPT host behavior. No live user settings or public endpoints changed.
- [ ] Complete the model redistribution license review and broaden testing beyond controlled foreground fixtures. The server verifies the pinned rembg U²-Net small SHA-256 before serving it.
- [ ] Office rendering needs a tested local renderer. LibreOffice was absent from PATH.

## Phase 1 — Image core (status: ✅ complete, verified 2026-12-09)

Scope: project structure, persistent docs, shared processing contracts, operation registry, file detection
engine, browser worker adapter, premium homepage, and real JPEG/PNG/WebP conversion, resizing and
target-size compression, delivered as one complete journey from file selection to a validated download.

### Deliverables

- [x] Project scaffold: Next.js 16.5 + TypeScript strict + Tailwind v4, plus scripts for lint, typecheck, test, e2e, build and verify
- [x] Persistent docs: `README.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` (ADR-001…008), `docs/OPERATIONS.md`, this file
- [x] Shared contracts: `src/core/contracts/{file,job,operation,protocol}.ts`
- [x] Operation registry: `src/core/registry/` (5 operations, zod schemas, UI field specs, defaults)
- [x] Detection engine: `src/core/detect/` (magic bytes for 10 kinds; header dimension parsers for JPEG/PNG/WebP)
- [x] Browser worker adapter: `src/lib/workerClient.ts` (ids, progress, cancel, timeout, crash recovery, transferables)
- [x] Processing worker: `src/worker/` (decode, resample, encode with jSquash MozJPEG/libwebp/OxiPNG, validate)
- [x] Target-size search: `src/core/compress/targetSize.ts`
- [x] Output validation: `src/core/validate/validateOutput.ts` plus a decode check in the worker
- [x] Homepage and workbench UI: `src/app/`

### Acceptance criteria — verified results

| #   | Criterion                                                                                              | Result | Evidence                                                                                                                                                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | JPEG/PNG/WebP detected by content; spoofed, corrupt and unsupported files rejected with clear messages | ✅     | Unit: `detect.test.ts` (44 tests: real sharp output, progressive JPEG with a 20 KB EXIF block, VP8/VP8L/VP8X, truncated headers, limits). E2E: spoofed `.jpg` that is really PNG → detected as PNG with a warning, then processed; `corrupt.jpg` → `CORRUPT_FILE`; GIF and `.txt` → `UNSUPPORTED_FORMAT` |
| 2   | All 9 conversions among JPEG/PNG/WebP; output format and dimensions verified                           | ✅     | E2E `convert X → Y` × 9: download inspected with sharp (format, width, height, alpha kept for PNG→PNG, removed for →JPEG)                                                                                                                                                                                |
| 3   | Resize, aspect-locked or exact; output dimensions match exactly                                        | ✅     | E2E: 1600×1067 → width 640 → 640×427; PNG → exact 300×300 WebP. Unit: `computeResize` (8 cases)                                                                                                                                                                                                          |
| 4   | Compress to target: output ≤ target when reachable; typed error with closest size when not             | ✅     | E2E: JPEG to 40% of its size → ≤ target, "Within target size" check shown; WebP to 15 KB → ≤ 15 KB with dimensions reduced; 2 KB without resize → `TARGET_UNREACHABLE` ("smallest result was …"), no download offered. Unit: `targetSize.test.ts` (10 cases)                                             |
| 5   | Off the main thread; UI responsive; progress; cancel works                                             | ✅     | E2E: `page.workers()` ≥ 1 for every job; 20 animation frames under 2 s during a 17.5 MP compress; cancel → notice shown, then a new job succeeds on a respawned worker. Unit: `workerClient.test.ts` (cancel, abort signal, timeout, crash, unavailable)                                                 |
| 6   | Validated output downloads with the correct name, extension and MIME type                              | ✅     | E2E asserts `suggestedFilename` (`photo.webp`, `photo-640x427.jpg`, `alpha-300x300.webp`, `photo-compressed.jpg`). The result panel lists Not empty · Format signature · Dimensions · Decodes · (Within target size)                                                                                     |
| 7   | Lint, typecheck, unit tests, e2e and production build all pass                                         | ✅     | See the gate run below                                                                                                                                                                                                                                                                                   |

### Gate run (2026-12-09, Windows 11, Node 22.18, Chromium headless shell 1255)

| Gate  | Command                 | Result                                                                                                |
| ----- | ----------------------- | ----------------------------------------------------------------------------------------------------- |
| Lint  | `npm run lint`          | ✅ 0 problems                                                                                         |
| Types | `npm run typecheck`     | ✅ 0 errors                                                                                           |
| Unit  | `npm run test:coverage` | ✅ 110/110 passed · statements 95.5% · branches 91.2% · functions 92.9% · lines 97.1% (threshold 80%) |
| Build | `npm run build`         | ✅ compiled; `/` prerendered as static                                                                |
| E2E   | `npm run test:e2e`      | ✅ 22/22 passed against `next start` (production build)                                               |

A manual check in a browser at 800 px desktop and 375 px mobile width showed no horizontal overflow, and a
PNG → WebP journey produced an 812 KB → 8.4 KB file with all checks green.

### Known limitations (Phase 1)

- **Metadata is not kept.** EXIF, ICC profiles and XMP are dropped. EXIF orientation is baked into the pixels. Wide-gamut images are converted to sRGB by the canvas.
- **Animated WebP:** only the first frame is processed, and there is no warning yet.
- **PNG target size** can only be reached by reducing dimensions (lossless). There's no palette quantization yet.
- **One file at a time.** No batch or queue UI.
- **Browser coverage:** e2e runs on Chromium only. The code needs `OffscreenCanvas` in workers and module workers (Safari 16.4+, Firefox 105+). That's untested on those engines, and there's no fallback if they're missing (the user sees `WORKER_UNAVAILABLE`/`DECODE_FAILED`).
- **Memory:** inputs are capped at 50 MB and 40 MP. Low-memory mobile devices may still fail on images near the cap.
- **Speed:** WASM codecs load on first use, so the first job is slower. Compress-to-target on very large images can take tens of encodes. OxiPNG runs single-threaded (ADR-005).
- **Upscaling** is allowed in resize, with no warning.
- **Theme:** light only. No dark mode yet.
- **Accessibility:** built with semantic markup, labels, keyboard support, visible focus, `aria-live` progress and reduced-motion support. No automated axe audit or screen-reader pass has been done yet.
- **Tooling:** `eslint-config-next` 16.5 plugins declare ESLint ≤ 9 peer ranges while the scaffold installs ESLint 10. This produces peer warnings on install only; lint runs clean.
- **Plan deviations, recorded in DECISIONS.md:** Next.js 16 instead of 15; Turbopack instead of webpack; single-threaded OxiPNG.

## UI redesign (2026-12-10, within Phase 1 scope)

The interface was rebuilt using iLovePDF (layout, navigation, tool cards, tool pages) and Jellykit (universal "drop anything" zone, local-first processing) as references, and I inspected both sites first. The earlier paper-and-ember design pass is superseded. The design system is documented in [DESIGN.md](DESIGN.md). The processing engine, registry, detection, worker, `useWorkbench` state machine and validation are unchanged.

**Built**

- **Navigation:**
  - Compact navbar: All Tools (mega menu), Merge Files, Compress Files, Convert Files (mega menu), Edit Files, Workflows, **MCP Integrations**, global search (Ctrl K), and a light/dark toggle.
  - Mobile drawer; MCP Integrations and search stay visible at every width.
- **Home page:**
  - Centred hero, with the universal drop zone directly under it.
  - Category filter (All, PDF, Images, Word, PowerPoint, Excel, Video, Audio, Archives, Data) and tool search.
  - Responsive card grid: 1–2 columns on mobile, 3 on tablet, 4 on desktop, 5–6 on large screens.
  - Workflows, an MCP teaser and a privacy strip.
- **Workspace:**
  - Multi-file selection, drop or paste, and a file queue showing each file's detected type.
  - Large preview; contextual actions limited to implemented, compatible operations.
  - Configuration panel with compression presets (High quality, Balanced, Maximum, Custom KB/MB) and an optional output file name.
  - Real stage progress with Cancel.
  - Result panel: before/after slider, original vs result size, change in percent, validation checks, Download, Process another file, Adjust settings, and "Keep working on this result" with related tools.
  - An unsupported file (e.g. a PDF) says which tools for that type are coming.
- **Tool pages:** `/tools/[slug]` for each available tool. Each has a centred heading, a drop zone with the tool preselected, the same workspace, and more tools.
- **MCP Integrations page** (`/mcp`):
  - ChatGPT, Claude, Claude Code and other-client cards, all marked **In development**, with no installation steps because none has shipped.
  - Example requests, capabilities, privacy and processing.
  - A draft manifest generated from the registry.

**Honesty rules:** available cards are generated from the operation registry. The 22 planned tools (PDF, Office merging, video, audio, archives, data) render as "Coming soon". They are not links, they have no page, and they cannot be selected.

**Verification** (all run on 2026-12-10):

| Gate                                | Result                                   |
| ----------------------------------- | ---------------------------------------- |
| `npm run typecheck`, `npm run lint` | Clean                                    |
| `npm test`                          | 110/110                                  |
| `npm run build`                     | `/`, `/mcp` and 5 tool pages prerendered |
| Playwright                          | 38/38                                    |

The Playwright suite breaks down as:

- **30 journey tests:** the original 22 plus category filter and search, tool page processing, planned tools have no page, real preset compression, multi-file queue with a custom file name, PDF explanation, search dialog, and the MCP page.
- **8 layout tests:** 1920, 1440, 768 and 390 px. They cover home, the loaded, compress, result and rejected states, the tool page, the MCP page, the mega menu or drawer, and dark mode. Each asserts no overflow and no clipped controls, and saves screenshots to `test-results/screens/`.

Screenshot review fixed four problems:

- The mobile header overflowed (brand word now hides below 440 px).
- Settings were cramped into two columns in the side panel.
- Action names were truncated on mobile.
- The file details wrapped awkwardly beside their buttons.

**Not done / limitations**

- _(Superseded by the functional implementation below: document engines, multi-file operations and "Download all" now exist.)_
- **Not found returns HTTP 200:** an unknown `/tools/<slug>` shows the not-found page with `noindex` over a streamed 200, which is Next.js 16 Cache Components behaviour.
- **Accessibility audit:** no automated axe audit or screen-reader pass yet.
- **Coverage gaps:** page-wide drop and dark mode are checked visually only.
- **Commits:** nothing is committed.

## Functional implementation (2026-12-10)

Brief: "FileForge — Complete Functional Implementation". Scope delivered in this pass: phases A
(audit, registry), B (PDF), C (PowerPoint, Word, Excel merging and tools) and parts of E
(archives, data, image utilities). Video, audio, OCR, PDF encryption, PDF editing and Office to PDF
were not started; see TOOL_STATUS.md for the reasons and the paths.

### Delivered

- Document registry (`src/core/docs/ops.ts`, 48 operations) and universal detection (`src/core/docs/kinds.ts`, 40 kinds by content).
- Engines: PDF (pdf-lib), OOXML package toolkit, PowerPoint and Word merge, Excel (ExcelJS), archives (fflate, tar, gzip), data (Papa Parse, fast-xml-parser, yaml), lossless image metadata stripping.
- Document worker plus a per-job client with cancel and a timeout; PDF.js rendering for PDF to images, PDF to text and thumbnails.
- DocWorkbench UI: reorderable file list, page organiser, contextual operations, settings, progress, cancel, errors with retry, multi-file results, ZIP download, chaining.
- Catalog, tool pages (53), search, menus, footer and the MCP manifest are generated from both registries. "Coming soon" now lists only the 12 genuinely missing tools.
- Docs: TOOL_STATUS.md, SUPPORTED_FORMATS.md, CLAUDE.md; README, ARCHITECTURE and DESIGN updated.

### Gate run (2026-12-10, Windows 11, Node 22.18, Chromium)

| Gate                    | Result                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`          | clean                                                                                                                     |
| `npm run typecheck`     | clean                                                                                                                     |
| `npm test`              | 151 passed (6 files; 41 engine tests on realistic fixtures)                                                               |
| `npm run build`         | success, 53 tool pages prerendered                                                                                        |
| `npm run test:e2e`      | 59 passed (17 document journeys, layout at 4 viewports including the document workspace)                                  |
| `npm run verify:office` | 9/9 outputs open in Microsoft PowerPoint, Word and Excel 365 with the expected slide, page, table, image and sheet counts |

### Measured (`npm run bench:docs`, Node, same engines as the worker)

| Operation                                             | Input  | Output                   | Time                 |
| ----------------------------------------------------- | ------ | ------------------------ | -------------------- |
| Merge 3 PDFs                                          | 4.6 MB | 4.6 MB                   | 2.1 s                |
| Compress photo PDF: High / Balanced / Maximum         | 4.6 MB | 1.6 MB / 697 KB / 107 KB | 1.6 / 0.9 / 0.3 s    |
| Compress photo PDF to ≤ 400 KB                        | 4.6 MB | 393 KB                   | 7.1 s                |
| Merge 2 PowerPoint decks (different themes and sizes) | 2.0 MB | 2.0 MB                   | 0.4 s                |
| Merge 2 Word documents                                | 101 KB | 74 KB                    | 0.1 s                |
| Merge 2 Excel workbooks                               | 14 KB  | 8 KB                     | 1.9 s (ExcelJS load) |

### Fixed during verification

- PDF.js: one shared worker port broke every document opened after the first was destroyed (Organize PDF with two files showed "couldn't be read"). Each document now has its own worker.
- Office packages stored PNGs uncompressed, so merged Word files were 2.6× their inputs. Parts are now deflated when that saves at least 5%.
- The target-size search stopped at the first coarse step under the target (193 KB for a 400 KB target). It now bisects towards the best quality that fits.
- Macro-enabled Office packages were classified as DOCX/PPTX/XLSX. They are now plain ZIP files.

### Known limitations

See TOOL_STATUS.md ("Partial" and "Needs native processing"). Also:

- Several document operations are engine-tested only, with no browser journey yet (listed in TOOL_STATUS.md).
- E2E runs in Chromium only. There's no automated accessibility (axe) audit.
- Memory: each operation holds its inputs and outputs in memory; very large PDFs (hundreds of MB) depend on the device.
- `npm audit --omit=dev`: 8 advisories (2 high), all transitive through ExcelJS 4.4 (`unzipper` Zip Slip, `uuid`, `glob`). FileForge never writes extracted entries to disk; its own extraction uses fflate with path checks. The fix offered is a breaking ExcelJS downgrade, so it wasn't applied. Replacing ExcelJS, or a newer release, would clear them.
- Nothing is committed.

## Visual page/slide organizer (2026-12-10)

Brief: "FileForge — Advanced Visual PowerPoint & PDF Merge Organizer with Desktop and Touchscreen
Support". Merge PDF, Organize PDF and Merge PowerPoint now open one shared organizer
(`src/app/components/organizer`) in which every page or slide from every file is an independent
card. The organizer state is the export plan, so what you see is exactly what is written.

### Delivered

- Shared core (`src/core/organizer`): typed state, commands, selection, undo/redo history (200 steps), plans. Adapters for PDF (PDF.js thumbnails) and PPTX (worker-built slide previews).
- Interaction: mouse drag, touch long-press (300 ms; a swipe still scrolls), keyboard drag (Space, arrows, Space; Escape cancels), multi-select drag with a count overlay, auto-scroll near edges.
- Selection: click, Ctrl/⌘-click, Shift-click, Ctrl/⌘+A, phone selection mode with a sticky bar.
- Actions: context menu / bottom sheet (preview, insert blank before/after, import before/after, duplicate, replace, move to position / start / end / back / forward, rotate for PDF, extract, delete), hover/touch quick actions, "+" insert points, move-to-position dialog with validation.
- Blank pages (same as neighbour, A4, A3, Letter, custom mm) and blank slides (destination master's blank layout).
- Sources: add files, select or filter by file, remove (undoable), metadata (size, counts, page size, title, author, masters, notes, hidden slides).
- Preview dialog with previous/next and zoom; PPTX previews state what they can't draw.
- Export panel: name, counts, warnings (slide size mismatch; PDF forms, bookmarks, signatures, attachments), export all, export selected, extract; validated result; back to the organizer keeps the arrangement.
- Shortcuts: Ctrl/⌘+Z, Ctrl/⌘+Shift+Z, Ctrl/⌘+Y, Ctrl/⌘+A, Ctrl/⌘+D, Delete, Escape.
- Engines: `organizePdf` and `mergePptx` accept blank entries and an output name; feature warnings for PDF sources.

### Verified

| Gate                    | Result (2026-12-10, Windows 11, Chromium)                                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| `npm run verify`        | lint clean · typecheck clean · 176 unit tests (7 files, 25 organizer) · build OK · 68 e2e passed            |
| organizer e2e           | 9 journeys: 5 desktop (1440 px), 4 mobile (390 px, touch emulation) for PDF and PPTX                        |
| `npm run verify:office` | 10/10 outputs open in PowerPoint, Word and Excel 365, including the organizer export (26 slides, 2 designs) |

- PowerPoint: the organizer's 26-slide export (two themes, 16:9 + 4:3, B07 moved to 3, a duplicate, a deletion, two blank slides) opens in PowerPoint 365 without repair; COM reads the titles back in exactly the planned order.
- Acceptance journeys (`tests/e2e/organizer.spec.ts`) check the exported file itself: slide order from `ppt/presentation.xml` plus every internal relationship resolving, or PDF page labels, rotation and sizes.

### Limitations

- **No physical-device testing.** Touch was verified with Chromium's touch emulation at 390 × 844 (CDP touch events), not on real phones or tablets, and not in Safari or Firefox.
- PPTX previews are simplified drawings, not PowerPoint rendering. Charts, SmartArt, OLE, EMF/WMF, video and effects appear as labelled placeholders.
- Slides from a deck with a different slide size are not rescaled; PDF pages keep their own sizes.
- The grid is not virtualised. Thumbnails are lazy and cached, but every card is in the DOM; very large documents (thousands of pages) were only tested at the state level (2,000 items).
- Removed sources stay in memory so the removal can be undone.
- Rotation is PDF-only. PDF bookmarks, working form fields, signatures and attachments are not carried over (warned).
- Nothing is committed.

## Drag-and-drop fix, intelligent compression, organizer polish (2026-12-10)

### Root cause of the drag-and-drop bug

`UniversalDropzone` called `e.stopPropagation()` in its React `onDrop`. React 19 dispatches from the
root, so the native `drop` never reached the `window` listener in `Workbench` that reset
`pageDrag`: the file was imported, but "Drop to open in FileForge" stayed on screen after every
drop on the drop zone. The `dragenter`/`dragleave` depth counter also drifted when elements
re-rendered mid-drag, so leaving the window could leave the overlay up too. Dragging an `<img>`
on the page (Chromium reports "Files") wrongly showed the overlay. The hydration error in the dev
log (`bis_skin_checked`) is injected by a browser extension (Bitdefender), not by FileForge.

### Built

- **Ingestion:** `src/lib/ingest.ts` (one `ingestFiles` for drop, paste, drop zone, picker, Add files; per-event de-duplication; files held and opened on the home page when dropped on a page without a workspace). `GlobalFileDrop` in the root layout: capture-phase listeners, external-vs-internal drag detection via `dragstart`, dismissal on drop / dragend / leave / blur / 900 ms watchdog, listeners removed on unmount.
- **Image compression workspace:** Target size (typed value, KB/MB, presets filtered to the file) or Quality (1–100 %) modes; live estimates from real trial encodes in `estimate.worker.ts` (exact for small images, full-resolution tile sampling for large ones); smallest achievable size under the current minimum quality and resolution; impossible-target warning with alternatives (lower resolution, lower quality, WebP, use the smallest); 1:1 before/after crop with 100/200/400 % zoom; resolution, minimum quality, format and transparency warning under Advanced settings. Debounced, latest-wins, never re-decodes.
- **Document compression:** shared presets for PDF and the new **Compress PowerPoint / Word / Excel** (`src/engines/officeCompress.ts`): JPEG media re-encoded in place, PNG lossless or resized, identical media stored once with relationships repointed, deflate level 9; nothing flattened. PDF and Office gain a custom image quality + size cap. Every preset size, the custom quality and the smallest achievable size are real trial runs in a document worker before you press Compress.
- **Organizer:** preview dialog gains Fit and Full screen (it already had previous/next and zoom; the grid, context menus, undo/redo, 300 ms touch drag, rotate, blank/duplicate/replace/extract were already in place).

### Verified

| Gate             | Result (2026-12-10, Windows 11, Chromium)                                          |
| ---------------- | ---------------------------------------------------------------------------------- |
| `npm run verify` | lint clean · typecheck clean · 202 unit tests (9 files) · build OK · 96 e2e passed |

New: `tests/unit/compress.test.ts` (19), `tests/unit/ingest.test.ts` (7), `tests/e2e/dropcompress.spec.ts` (16), layout at 1920/1440/1280/768/390/360 px with compression screenshots in `test-results/screens`.

Measured in the e2e run (Chromium, production build):

- `alpha.png` → WebP at quality 60: the estimate shown before compressing equals the downloaded file's byte count exactly.
- `photos-2p.pdf` (4.56 MB): presets measured at Lossless 4.56 MB, High 1.90 MB, Balanced 609 KB, Maximum 108 KB; the Maximum download is exactly the measured size and keeps 2 pages.
- `deck-b.pptx` (1.36 MB) → ≤ 500 KB target met, editable; `deck-b` Balanced keeps every XML part byte-identical (unit test).
- A 1600×1067 JPEG at a 340 KB target: sampled estimate 266 KB, actual 276 KB (quality 79).

### Limitations

- Drops are tested with real `DragEvent`s carrying real `File`s in Chromium; an OS-level drag from File Explorer can't be automated by Playwright and was not done by hand. No physical phones or tablets were used.
- No video or audio compression (no FFmpeg.wasm bundled) and no AVIF encoder: they stay "Coming soon". No PNG palette reduction.
- PDF compression never rasterises; there is no opt-in "convert pages to images" mode yet.
- Batch image compression with per-file results and ZIP download is not built: several images open as a queue and are compressed one at a time.
- Document compression has no before/after page preview; sizes are measured, visual quality is not shown.
- The organizer has no docked right-hand preview panel or separate thumbnail-size slider (column count 2/3/4/6/auto acts as size); PPTX previews remain FileForge's own layout drawings.
- Nothing is committed.

## Phase 2 — not started

Planned only. Do not begin until Phase 2 is approved.

- Batch processing (multi-file queue, worker pool, ZIP download)
- More inputs: AVIF, HEIC, GIF (first frame), BMP, TIFF; AVIF output
- Metadata controls (keep or strip EXIF, keep the ICC profile)
- PNG palette quantization for target-size compression
- Animated WebP/GIF handling or an explicit warning
- Cross-browser e2e (WebKit, Firefox) and an axe accessibility audit in CI
- Dark theme
- CI pipeline running `npm run verify`
