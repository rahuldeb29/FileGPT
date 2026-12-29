# FileGPT — tasks

## Continue from 8461ff7 · production acceptance

Keep the existing interface, downloads, original files and tab-local controls.
Use bounded previews and exact PDF samples. Never persist documents by default.
The full Playwright project runs against a fresh production build on loopback.

- [ ] Separate mixed scan regions and check exact pixels, searchable text, sizes and cost.
- [ ] Paint only visible high-zoom image tiles. Check edges, zoom, pan, resize and reset at phone and desktop sizes.
- [ ] Restore opted-in organizer edits with Rust replay against the same source. Test invalid data, undo and branching.
- [ ] Check Office content and all worksheets with independent readers. Keep promotion subject to device evidence.
- [ ] Rebuild and verify all Rust assets, unit tests, lint, types and production.
- [ ] Run the unfiltered Playwright suite, investigate failures and save local checkpoints.

## Structure-aware processing · continuation of 4c7e218

The recovered `intelligent-workspace` tree had five worker manifests. The
structure module had no image runner yet. See [research, measurements and
payloads](docs/STRUCTURE.md) and [worker switches](docs/RUST.md).

- [x] Read the existing graph, operating constraints and 73-operation inventory.
  Review MapSynth and MPL-2.0. Implement independently without importing code.
- [x] Compare 98 Office parts with standard exports and check native Office
  renders. Keep the package trial opt-in. See [Office](docs/STRUCTURE_OFFICE.md).
- [x] Match PDF.js pixels and extracted text on 54 pages including high-colour
  controls. Preserve shared resources and masks. See [PDF](docs/STRUCTURE_PDF.md).
- [x] Check journal replay, branches, 200 edits, restoration and original file
  access after eviction. See [history](docs/STRUCTURE_HISTORY.md).
- [x] Compare real optimized PNG output in the image trial and check decoded
  pixels. Fix hidden RGB loss, repeated gradients and redundant zero residuals.
  Keep SVG and residuals in benchmarks. Charge the decoder to each packet.
- [x] Bound CSV parsing, fixing quoted TSV records and header-only conversion.
  Compare 100,000 records and preserve global duplicate checks. See `5e8895f`.
- [x] Bound preview work and cancel stale paints. Verify 60-page scrolling at
  desktop and phone widths and check generated downloads and history.
- [x] Recheck live playback after keeping the last two placement thumbnails.
  The first run dropped a changed page after scrolling past it. The same
  playback test now passes, including follow-ups and byte-exact undo.
- [x] Save local implementation checkpoints `5e8895f` (CSV) and `a0e5ece`
  (workers, previews, history and measurements). See [verification](TOOL_STATUS.md).
  30 native tests, 1,020 unit tests, 41 distinct targeted Chromium tests,
  both MCP transports, typecheck, lint and the 83-page production build passed.

### Remaining work

- [ ] Test continuous-tone scan layers and high zoom region decoding separately.
  Keep exact text, OCR and graphics. Never synthesize missing content.
- [ ] Measure more real documents across devices before promoting image or
  package trials. Test additional readers and all worksheets.
- [ ] Evaluate persisted journal replay in Rust. The current journal is in memory
  and replays in TypeScript. Retain exact result files for non-repeatable jobs.

## 29 December · resumed at 4c7e218

- [x] Read the graph and the 73-operation inventory. The working tree already
  contains Office reader integration, CSV string chunking, worker retirement,
  target checks and image changes. Keep those changes. The worker already
  scatters alpha in Rust. All three distributed WASM modules pass ABI checks.
- [ ] A · Recover the active two-worker browser run (189/240 observed,
  no final summary yet). Check the stale ZIP binary assertion and the
  nested Form timeout in isolation. Compare the archived 5ea69ecd ZIP
  module with 74a347de in alternating order, checking every extracted byte.
- [ ] B–C · Keep page plans, private annotations and owned output bytes.
  Profile parsing, copying and serialization separately, then reduce peak
  overlap for immutable encoded streams. Use the existing 200-page,
  eight-output split with all 200 chart hashes and repeated logo checks.
  Verify independently rendered PDF pages, cancellation and input ownership.
- [ ] D–I · Check cutout and image fusion, archive and package handling,
  byte-oriented CSV, lazy payloads, worker retention and language scoring.
  Opt-in paths stay opt-in unless parity and timings support a change.
- [ ] J · Run native, WASM, unit, production browser, transport and file
  tests. Record actual scope and unresolved cases. Keep benchmark output
  under ignored directories. Roll back an isolated change by reverting
  its checkpoint, preserving inputs, other stages and all unrelated work.

## 29 December 2026 · local continuation

- [x] Recovered 0664cc3 plus the uncommitted Data, Reliability, Language,
  image, mask, ZIP, Office and PDF changes. The interrupted log had 46/46
  focused tests. The first build failed on PDF stream overloads, the second
  built 83 routes. Fresh `npm run typecheck` and `npm run test:word` passed
  (text and photos in both directions). Preserve the XML and media checks.
- [x] First fresh production build passed all 83 pages with permission for
  Windows junctions. Stdio and HTTP passed outside the sandbox temp folder.
  Five DOCX packages opened in python-docx and Word, 11 rendered pages
  checked, including live PAGE and NUMPAGES fields. See 2730233.
- [x] A gray mask drawn directly or shared after deduplication escaped the
  original two-parent guard. Count all incoming object references. Two
  regressions reproduced, all 18 optimized page renders now match exactly.
- [x] ZIP stored entries now borrow the checked input until the next call.
  Same six-file archive, 12,979,152 fewer scratch bytes copied per pass.
  Fresh WASM contracts passed 5/5. Previous module failed the pointer check.
- [x] Rust now writes alpha into the inference frame and Canvas consumes it
  synchronously. Cargo fmt, 19 tests, native + wasm32 Clippy and the second
  83-page build passed. Fresh Chromium suite running with installed browser.
- [x] 200-page splits opened and matched all image hashes at 10/50/100/250 MB.
  20-part PPTX produced one encode and 19 removals. 100k-row CSV and JSON
  exports matched exact digests. Language holdout 1072/1376, 0 incorrect ready.
- [ ] Active Office package opening through the existing ZIP trial. Reuse
  checked stored bytes for immutable parts, isolate transferable downloads.
  Verify XML, formulas, placements, retries, CRC and independent readers.
  Recheck nested Form timeout (repeated
  under load), worker retirement,
  cancellation, mixed exports, language holdout and real file benchmarks.
- [ ] Preserve registry IDs and downloadable formats. The mask pass will
  reuse ONNX input and alpha storage with a serial worker, checked against
  exact JS pixels and transparent PNG downloads. Keep Canvas and JPEG defaults.
  Check each module separately and keep the existing trial selection for rollback.

## Resumed work from 0664cc3

- [x] Recover the existing working tree. Rebuild image, compression and mask
  with 1.88.0. Run native checks and compare the two mask kernels over 100 frames.
- [ ] Verify cutout exports, exclusive transform buffers, ZIP checks and worker retirement
  through the production assistant. Keep original documents available to retry and undo.
- [ ] Recheck Office and PDF resource identity and independent language decisions.
  See [current evidence](docs/RUST_BENCHMARKS.md#resumed-measurements).

## Phase 4 checkpoint · 28 December 2026

This is a partial migration. Keep both trials off by default. Start from
the [worker guide](docs/RUST.md), [timings](docs/RUST_BENCHMARKS.md) and
[memory results](docs/RUST_MEMORY.md). Use the current branch and check
the latest local commits before continuing. Do not deploy this checkpoint.

- [x] A. Inventory all 73 registry operations at ef819f3. Record unknown
  metrics explicitly. See [engine inventory](docs/ENGINE_INVENTORY.md).
- [x] B. Locked workspace, native tests, worker contracts, two versioned
  WASM modules, asset verification and a CI definition.
- [x] C trial. Implement Lanczos resize and direct crop/turn/flip. Repeat
  the 100-image comparison with 900 checked exports. Measure retained
  capacity and verify all 12 turn and flip combinations in the module.
- [ ] C acceptance. **Resume here.** Profile the JPEG encoder with an
  idle host, alternating the three modes on `resize50` and `resize100`.
  Recheck high-resolution readback and memory after worker release.
  Measure a mixed-size batch of 20, perceptual quality and a matched
  codec comparison. Do not change the resize default on present evidence.
- [ ] D. One PNG resize and JPEG/WebP export can fuse. Verify more
  sequences, alias recovery, cancellation, target-size quality and actual
  byte limits. The sampled target search still runs in TypeScript.
- [ ] E. Raw Deflate, zlib and GZIP are implemented. Only GZIP extraction
  has an assistant trial. TAR.GZ downloads passed with both decoders and
  a blocked module. Test larger archives and memory during cancellation. Evaluate ZIP
  and large CSV/JSON using real exports. Keep current defaults.
- [ ] F–H. PDF resources and mutations, fused PDF compression, Office
  parsing, layout and PDF-to-Word fidelity comparisons have no Rust results.
  Start from [current document evidence](docs/PROFILE_DOCUMENTS.md).
- [ ] I–J. Assess allocator, scheduling and feature-detected SIMD and
  threads. Stress 50–100 consecutive mixed jobs including deletion,
  object URLs, undo/redo, cancellation, uploads and PDF compression.
- [ ] K–L. Finish matched workload matrix, sustained parser fuzzing, full
  browser suite on the final build, WebKit and real mobile verification,
  dependency remediation and remote CI. Require functional, quality,
  memory and latency evidence together before changing any default.
  [Verification record](TOOL_STATUS.md) lists checks already run.

## 2026-12-27 · Processing and language checkpoint

- [x] Profile the existing workspace, document and media fixtures. Repeat
  on the same device. [Timings and caveats](docs/PERFORMANCE.md).
- [x] Bind typed mentions to stable workspace identities, handle missing
  copies and relative page positions, and verify real export signatures.
- [x] Bound concurrent assistant jobs, reuse small image workers, detach
  abort handlers, share document reads and cache encoded layers per command.
- [x] Compare native, JS and Rust/WASM PNG encoding. Evaluate lexical
  retrieval separately from the saved local model evidence.
- [ ] Resume with the 16 incorrect ready decisions on the frozen evaluation.
  Develop independent minimal reproductions. If the actual prompts are
  inspected, retire that matrix and freeze a fresh set before tuning.
- [ ] Repeat 50-file resize on an idle laptop. Profile the 20 MB scan's
  627 MiB RSS and the large JPEG's CPU cost. Collect a natural 10 MB photo
  and physical mobile measurements. Test additional WASM kernels and learned
  embeddings only against measured costs and output quality.
- [ ] Verify decode fusion across consecutive image operations and a
  single-document edit and compression path with intermediate undo. The
  current layer cache still serializes each committed version.
- [ ] Compare editable resume line reconstruction in Word against the
  [rendered baseline](docs/PROFILE_DOCUMENTS.md) before changing layout.

## 2026-12-22 · Premium product brief

Resume here. Phases follow the order in the brief.

- [x] Phase 1, existing work. Confirmed the branch, records and earlier model scores. Added `scripts/bench-web.ts` for page loads and interactions.
- [ ] Phase 1, baseline. Two complete tables exist in `.model-cache/web.before.jsonl`, but other programs were using the computer. Repeat before and after on an idle machine.
- [x] Phase 2, language. Remarks, corrections and partial undo. Reading a request takes 2.3 ms at the median, before 9.9 ms. First-run scores: 67.3% before the work and 73.1% on a new set after it. See [the evaluation](docs/LANGUAGE_EVALUATION.md). The 95% goal isn't met for new wording.
- [ ] Phase 2, still open: everyday wording, 16 of 30 on its first run.
- [ ] Phase 3, loading and workers. Started: the search list renders after the key press and no longer fetches every listed page. At a quarter of the CPU speed on a busy computer, opening search takes 530 to 640 ms of script and the first typed key 310 to 480 ms. Start there. Typing in search takes 70 to 220 ms in total.
- [ ] Phase 4, Rust/WASM decision with measurements.
- [ ] Phase 5, interface. Done: favourite and recent tools, stored on the device, with recent ones cleared in Settings. Search puts tools whose name matches first. The build, 33 layout and interface browser tests (one after a fix) and light, dark and phone screenshots passed. Next: fewer equal suggestions after upload, and plain wording in result notes such as "re-encoded at quality 85".
- [ ] Phase 6, evaluation, full browser suite, MCP checks and file outputs.
- [ ] Phase 7, documents, release and deployment. Deployment needs approval.

## Premium workspace release

- [x] 1. Confirmed premium-workspace at 5e2b01f. Preserved the UI and media changes. Removed the temporary parser diagnostic after inspection.
- [x] 2. Restored navigation, command palette, tool directory, composer and file suggestions. TypeScript and focused lint pass. Checked Chromium at 1366 and 390 px, keyboard filename selection and dark attachments.
- [x] 3. Verified laptop Fit Page before and after an eight-line draft, from 863 px to 739 px at 768 px height. Added source covers and grouped organizer surfaces. Moved live export and history to the toolbar. Full export checks pending.
- [x] 4. Added PDF fit and thumbnail navigation to compression, grouped presets and image quality shortcuts, moved effort under Advanced settings. Inspected 1366x768 PDF and image screens, a 2 KB miss and 749 KB to 110 KB result. Download tests pending.
- [x] 5. Scored saved CPU answers. Parser 82/99 exact and one incorrect ready plan. Rewrites 62/99 and 28 incorrect, structured 38/99 with zero actions, hybrid 74/99 and 22 incorrect. Keep deterministic execution.
- [x] 6. Same-file MP3 cold 3470 ms, repeat 342 ms, mono FLAC 336 ms. Web Locks held and pending, queued and active cancellation, retry, native decoding and idle disposal checked. Busy host and Opus diagnostic detailed in release notes.
- [x] 7. Captured 17 production views at five sizes in both themes. Fixed attachment wrapping and reduced the height of missed-limit recovery on phones. Repeat the recovery capture on the final build.
- [x] 8. Types, lint, language checks, 774 unit tests, both MCP transports, nine media formats, production build, eight native Office files and four local download journeys passed. First Playwright pass 196/204 with seven failures and one fixture skip. Fixed a collapsed inspector row, label selectors and multiline input. All seven reruns passed. Seven final acceptance and layout checks passed. Inspected rebuilt recovery and merge views.
- [x] 9. Updated the [release measurements and screenshot selection](docs/RELEASE_QA.md), capability matrix, README, compression benchmarks and tool status. Full-suite and native Office limits recorded.
- [x] 10. Pushed premium-workspace and reviewed the production diff. After the successful preview, fast-forwarded main from dd5a8e0 to d5027e8 through the GitHub integration. Confirmed the worker and inspector CSS at [FileGPT](https://filegpt-mu.vercel.app/). All four production downloads passed. [Release record](docs/RELEASE_QA.md#production).

## 2026-12-20 · Conversational reliability

- [x] Reproduced the four reported requests on the live site before changing code. A, B and C asked for clarification. D inserted the pictures, showed a 30 KB target first and ended at 1,705,527 bytes against 700 KB.
- [x] Replaced the instruction parser with `src/core/language`, typed plans and one executor. Removed the unused `src/core/instructions.ts`.
- [x] Follow-ups, undo and redo keep stable file identities. Undo takes back the latest change wherever it was made.
- [x] Rebuilt PDF target compression around embedded pictures. Removed the hardcoded 30 KB label.
- [x] One set of states for every operation (`src/core/lifecycle.ts`), shown by `JobCard`.
- [x] Generated capability matrix with one tested phrase for each typed operation.
- [x] Fixed silent mistakes found by that matrix: "Save the slides as a PDF" kept the slides and ignored the PDF.
- [x] Evaluated the saved on-device model outputs in [the CPU comparison](docs/LOCAL_MODEL_EVALUATION.md).
- [x] Deployed and repeated the four reported requests with `tests/e2e/reliability.spec.ts` on the live site.

- [x] Final build: lint, types and 771 unit tests pass. The last full browser run passed 198 of 202 tests in 33.7 minutes with two workers. Of the four others, one looked for a renamed heading and was updated. The live animation and the audio and video tests passed when rerun without other heavy work. After the last compression change, the 74 browser tests for compression, conversations, live editing and Assistant passed, as did 8 Office, audio and video tests. The full suite was not repeated after that change.
- [x] Audio and video conversions took 12 to 16 seconds one at a time and over 75 seconds side by side on a busy machine. The cause was not found. Downloading the engine was ruled out.

## 2026-12-17 · Compression performance

- Profiled 9 Chromium workloads before and after on desktop and with CPU throttling. See [measurements](COMPRESSION_BENCHMARKS.md). Warm desktop JPEG processing fell from 13,998 to 11,689 ms and 56,470 to 36,987 ms with identical hashes. Warm 50-page PDF processing fell from 5,175 to 577 ms. The transparent PNG still needed two lossless encodes and rose from 6,159 to 6,830 ms.
- Added adaptive target bracketing, cached preview samples, bounded media reuse, worker expiry, device-aware image concurrency and compression effort controls. Checked all 53 PDF pages for native text and compared extracted Office parts. Live playback still uses recorded events and never blocks compression.
- Verification passed with 661 unit tests, a final 32-test compression rerun, 13 production Chromium tests, lint, TypeScript and a fresh production build. The MCP HTTP startup check failed during concurrent build work. The standalone rerun passed both stdio and HTTP without timeout changes.
- CPU throttling does not establish physical phone performance. Cold starts, particularly DOCX, remain variable. Benchmark actual mobile hardware before making mobile speed claims.

## 2026-12-17 · FileGPT workspace verification

- [x] Restored the nine file-type colors from e50ea0f. Kept the FileGPT artwork and composer drop target. Attachments, previews, selection and ordering share the composer. The organizer suggests moves appropriate to the current selection and document length.
- [x] Confined the PowerPoint preview to its frame and moved edge insertion buttons inward on narrow screens. The last button previously increased a 390px document to 395px. Verified the slide preview, toolbar, conversion and mobile export controls.
- [x] Resolved numbered image references and one-based final positions. Verified 12 → 13 pages, first, middle, last, multiple inserts, alpha masks, original text streams, rotation, manual placement, cancellation, replay and undo/redo. The final 14-page test export measured 4,194 bytes against a 30 KB target. A separate transparent image insertion produced identical 87,575-byte downloads in Live, Fast and Instant modes. Placement inside page 2 retained 12 pages.
- [x] Fit Page passed on 1366×768, 1920×1080, 820×1180 and 390×844, including mixed dimensions, zoom, navigation, fullscreen and panel collapse.
- [x] Lint, typecheck, final production build (81 pages), 462 affected unit checks including 213 composition cases, and 20 production Chromium checks passed. All 12 checks in the overlapping follow-up Chromium run passed on the final build, including the ambiguity prompt, organizer suggestions, PDF merging, native editing, editable Word output and background removal. Two additional Chromium checks passed for Word preview/export and retaining PDF edit history across tools. The PowerPoint preview and mode comparison probes reported no browser or hydration errors. See qa/live-home.png, qa/live-dark.png, qa/slide-preview.png, qa/slides-desktop.png, qa/insertion-mobile.png and qa/fit-mobile-dark.png.

## 2026-12-15 · Live workspace

- [x] Neutral toolbar, drop surface, attachment selection and ordering, and multiline composer. TypeScript and 210 ingestion / command tests passed.
- [x] 420 parser, resolution and organizer cases passed. Clarify ambiguous after-page placement and unknown actions.
- [x] Registered browser PDF composition and live playback. Chromium reopened a 24,784-byte 12-page PDF with the two expected picture colors on pages 2 and 7 and text operators on every page. Replay preserved every byte. Moving to page 8, shrinking to 23,423 bytes and undo passed. An above-target export and retry preserved the two images.
- [x] Chromium verified offscreen page 7, changed thumbnails, manual placement review, new pages, resize, rotate, delete, zoom, pause, skip, replay, cancellation and retry. The dense 12-page fixture missed 30 KB at 78,086 bytes. A 100 KB retry produced 77,979 bytes with the same two pictures.
- [x] Added typed workflow preflight, scoped filenames, exclusions and recovery. Verified an eight-page intermediate download after a failed size target, mixed DOCX/XLSX/PDF merge and compression, PDF page extraction to editable Word, and editable slide pictures through the browser and both MCP transports.
- [x] Animated committed PDF and PPTX organizer changes. Verified exported order, including the 54-slide case. Unzipped and decoded a 300 × 250 WebP with transparent background and opaque subject after four chained image operations. Checked home widths from 320 to 1440 px and inspected light, dark and mobile captures in `qa/live-*.png`.
- [x] Production build generated 79 pages. Lint, typecheck, 642 Vitest tests, PDF edit and Word integration scripts, MCP stdio and HTTP, and 45 distinct production Chromium cases passed across the main run and reruns. Updated one obsolete Run-button assertion. Node PDF.js reported standard-font configuration warnings. The full browser matrix and independent desktop Office rendering were not rerun.
- [x] 2. Restored navigation, command palette, tool directory, composer and file suggestions. TypeScript and focused lint pass. Checked Chromium at 1366 and 390 px, keyboard filename selection and dark attachments.
- [x] 3. Verified laptop Fit Page before and after an eight-line draft, from 863 px to 739 px at 768 px height. Added source covers and grouped organizer surfaces. Moved live export and history to the toolbar. Full export checks pending.
- [x] 4. Added PDF fit and thumbnail navigation to compression, grouped presets and image quality shortcuts, moved effort under Advanced settings. Inspected 1366x768 PDF and image screens, a 2 KB miss and 749 KB to 110 KB result. Download tests pending.
- [x] 5. Scored saved CPU answers. Parser 82/99 exact and one incorrect ready plan. Rewrites 62/99 and 28 incorrect, structured 38/99 with zero actions, hybrid 74/99 and 22 incorrect. Keep deterministic execution.
- [x] 6. Same-file MP3 cold 3470 ms, repeat 342 ms, mono FLAC 336 ms. Web Locks held and pending, queued and active cancellation, retry, native decoding and idle disposal checked. Busy host and Opus diagnostic detailed in release notes.
- [ ] Next, review production visual QA across five sizes and two themes, then run complete regression checks.

## 2026-12-13 · Unified workspace

- [x] Reproduced automatic WebP selection and rejection of a PDF added after a PNG. Added shared selection, preview, inline actions, per-selection settings and in-memory result history.
- [x] Chromium kept the homepage URL during drop, upload and clipboard imports. A 109,911-byte PNG became a 3,212-byte WebP. A 2 KB target yielded 2,046 bytes at 606 × 455. Removing metadata kept the decoded pixels identical and retained the 2,046-byte size. A photo PDF fell from 4,780,160 to 623,108 bytes and retained both pages.
- [x] Production Chromium transferred 325,875 encoded bytes of scripts on a cold homepage load. No WASM or model downloads were observed before import. A touch-enabled run checked Escape, undo and overflow at 320, 360, 768 and 1024 pixels. No external requests or browser errors were observed in that journey.
- [x] Confirmed native PDF replacement and pixel-identical reopen at 75%, 100%, 150% and 200%. A pre-existing PDF text field retained its new value and field count. Switching to protection and back retained an editor draft and its undo state.
- [x] The local TPSC export opened as 12 pages, 7 tables and 9 pictures in desktop Word. Word and table cell edits survived save and reopen. Inspected pages 1, 2 and 6. OCR mistakes and uneven spacing remain.
- [x] Desktop Word rendered the LaTeX résumé as one page. The second layout pass scored 0.9876 SSIM and survived editing, saving and reopening. The substituted fonts looked heavier in the independent render.
- [x] Homepage Office downloads reopened as PDFs with 1 page from DOCX, 2 from XLSX and 4 from PPTX. Audio output measured 20,682 bytes with a 24 KB cap. Video output measured 61,751 bytes.
- [x] MCP stdio, authenticated loopback HTTP and the local widget passed. The downloaded widget PNG was 120 × 80.
- [x] ESLint and TypeScript passed. Vitest passed 440 tests across 14 files. All 166 production Chromium cases passed in 10.6 minutes, including the private TPSC fixture. The final Next.js build generated 77 pages. All 32 follow-up workspace, typography and organizer tests passed on that build, including two new cases. Screenshots are in [qa](qa/).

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
- The earlier text-only compression path is superseded by the opt-in Extreme mode documented below.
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

## PDF conversion and compression verification, December 2026

The original 389 KB PDF was unavailable. The repository LaTeX fixture yielded five nonblank native runs. Its text passed the previous horizontal filter. A synthetic 90-degree transform reproduced the rejection of valid text. Image-only pages reproduced the other path to the same error. The converter now uses viewport coordinates and local OCR when needed.

- Checked generated Word XML, relationships, headings, list numbering, date tabs, links, tables and running text with `node --import tsx scripts/pdf-regression.ts`. Microsoft Word opened five exported documents, including the two-page fixture with real header and footer parts. The MCP native adapter also exported the LaTeX fixture. The script uses only synthetic files and writes under .model-cache.
- The previous JPEG-only search plus pdf-lib serialization returned 397,107 bytes on a synthetic uncompressed stream with repetitive producer padding. Lossless, Balanced and Extreme without rasterization produced 2,973 bytes (99.3% reduction, 82 ms first pass). The fixture includes a link, native text, a vector line and a form field. PDF.js text and dimensions and the link and form survived. Synthetic file metadata can change the exact size by a few bytes. This deliberately compressible example is not a forecast for resumes.
- The optimized Latin Modern PDF was unchanged at 9,603 bytes (6,231 bytes in font streams). A 1 KB request correctly returned the unchanged PDF above target. All five larger targets were met by both small outputs.
- The two-page photo PDF started at 4,780,160 bytes. The Node adapter measured 4,780,160 lossless (2,316 ms), 713,949 Balanced (1,621 ms) and 109,548 Extreme preserving text (666 ms). Chromium measured 110,745 Extreme preserving text and 18,432 bytes after explicit page rasterization (60 DPI, JPEG quality 32, 99.6% reduction). The latter loses selectable text and vector detail. Browser and Node encoders differ.

| Target KB (1024 bytes) | Node photo output bytes | Reduction | Time ms | Target met |
| --- | ---: | ---: | ---: | --- |
| 20 | 20,229 | 99.6% | 11,902 | Yes |
| 49 | 43,630 | 99.1% | 18,407 | Yes |
| 50 | 50,718 | 98.9% | 17,343 | Yes |
| 100 | 100,433 | 97.9% | 17,259 | Yes |
| 200 | 197,185 | 95.9% | 18,701 | Yes |

79 targeted Vitest checks passed across engines, compression, Assistant and PDF pipelines. 16 production Chromium checks passed across pdf-pipelines.spec.ts and selected document and preset checks. These exercised imports, actual previews and downloads, native and scanned Assistant commands, desktop and mobile, quality changes, target misses, cancellation and retry. Lint, typecheck and the Next.js production build passed. Six focused Chromium checks passed again after preview changes. A second run with `node --import tsx scripts/pdf-photo-benchmark.ts` reproduced every output byte count above and checked each page for identical extracted text, dimensions and presence of image operators. Current limits are recorded in TOOL_STATUS.md.

### Scanned tables in Word

The follow-up run passed 431 unit tests, all 14 Chromium tests in `pdf-pipelines.spec.ts`, type checking, lint and the production build. A separate local 12-page scan passed in Chromium. Word opened the DOCX with 12 pages, seven tables and nine pictures. Word's PDF export stalled, so all 12 pages were checked through Word's print layout previews.

The scan retained the merged total and the serial numbers on pages 6 and 8. Cell OCR now filters thin border fragments and uses a matching parenthetical number word to resolve a few low-confidence glyphs. The page 2 table reads “5(five)” correctly. Proofreading is still needed for Roman numerals, handwriting and narrow headings. The scan is an optional local fixture. Set `FILEFORGE_TEST_ADVERTISEMENT` to its absolute path to run the Chromium regression.

### Editable Word fidelity review

The previous writer measured all fonts with Times Roman, used ink bottoms for OCR baselines, inferred symmetric margins and estimated gaps from preceding flow. A wrapped line or inline signature pushed subsequent material downward. Repeated tab stops and group-wide centering also displaced short labels. A trial demonstrated the failure by wrapping two lines on page 2 and producing 13 pages. Cell padding beside a vertical merge clipped text in a synthetic form. Independent Word renders caught both problems.

The converter now retains original word boxes and line baselines through grouping. It measures style-specific advances, estimates a consistent scan typeface, and assigns separate tab stops. Page-relative frames and anchored media supplement flowing text. Fixed Word grids use explicit geometry and cell paragraph indents. A word and a table cell were edited in copies of the notice and the synthetic form, saved, and confirmed after reopening in Word.

#### Measurement protocol

The original PDF.js render and the Word print-layout page metafiles are compared in grayscale at one sample per point, with no registration step. SSIM is the mean over 8 by 8 point windows. Ink Dice uses intensity below 205. Blank space inflates SSIM on sparse pages. Horizontal band error is the mean distance from source ink-band centers to the nearest output band center, averaged by page. It can match an adjacent line, and signatures, borders and skew also affect it. Local displacement compares ink-envelope centers in the same small window around each expected source region. It excludes windows without measurable ink on both sides. These are proxies for placement, not ground-truth baselines.

The local command flags differences over one point in page dimensions, SSIM under 0.82, ink Dice under 0.50, mean band error above three points, missing local ink, and possible geometry problems. The model audit flags overflow above half a point and overlap exceeding 25% of the smaller non-picture block. Browser section counts do not certify pagination. Inspect complex pages even when these checks pass. The optional CLI uses at most three Word renders for optimization. An additional copy can be used for the edit test. See TOOL_STATUS.md for the command.

| Fixture | PDF / Word pages | SSIM | Mean band error in points | Findings |
| --- | --- | ---: | ---: | --- |
| LaTeX subset résumé | 1 / 1 | 0.987 | 0.50 | Five runs, all 75 normalized non-space characters in order. Previous SSIM 0.984, ink Dice 0.424 to 0.509. Latin Modern subset fallback warning. |
| Native résumé with columns | 1 / 1 | 0.986 | 0.50 | 111 of 112 characters stored literally, one list marker represented by numbering. Previous SSIM 0.980. |
| Synthetic agency form | 1 / 1 | 0.962 | 5.50 | 88 of 88 characters in order, seven logical cells, both merge directions, two PNG objects, one rule and a rectangular background. |
| Synthetic scan and same scan nested in a PDF form | 1 / 1 each | 0.981 | 0.25 | Recognized the two test words. |
| Mixed native and scanned content | 1 / 1 | 0.979 | 3.13 | Heading and recognized text editable. |
| Native PDF with a form field | 1 / 1 | 0.977 | 16.71 | Interactive field behavior is lost. Sparse marks make the band metric unstable. |
| Rotated native page | 1 / 1 | 0.997 | 4.75 | Word retained landscape dimensions of 792 by 612 points. |

All seven synthetic cases and the LaTeX file opened and survived edit/save/reopen checks. The Word adapter measures physical sizes at whole-point resolution. The synthetic column fixture uses aligned columns, not arbitrary newspaper reading order.

#### Alternative engines

- [PDF.js](https://github.com/mozilla/pdf.js) supplies native text, operators and page renders. Its browser runtime and Apache-2.0 license fit the existing app. Tesseract with local language data remains the default scan reader.
- [PyMuPDF](https://pymupdf.readthedocs.io/en/latest/about.html) 2.2 found 86 native characters including whitespace on the résumé and zero on the scan. [pdf2docx](https://github.com/ArtifexSoftware/pdf2docx) 0.5.13 produced a one-page résumé with SSIM 0.975 and ink Dice 0.127. It produced a 12-page notice with 12 pictures, zero editable characters and zero tables. Artifex no longer actively maintains pdf2docx. Its MIT license does not remove PyMuPDF's separate AGPL or commercial terms. See `scripts/word-alternatives.py`.
- [PP-StructureV3](https://paddlepaddle.github.io/PaddleX/latest/en/pipeline_usage/tutorials/ocr_pipelines/PP-StructureV3.html) with PaddleOCR 3.8.0 and PaddlePaddle 3.3.1 detected 19 regions on page one, including both tables. The separate SLANeXt wired recognizer returned three header cells and 14 recruitment cells, including the three-row span. Mobile OCR made three edits in a 434-character normalized excerpt. The CPU run needed oneDNN disabled. The full default pipeline was stopped during optional model downloads. This is a page-one benchmark, not a full-document DOCX engine. The Python runtime and model downloads remain optional. See `scripts/word-paddle.py`.
- [LibreOffice](https://www.libreoffice.org/about-us/licenses/) is a potential MPL-2.0 renderer. No usable bundled installation was present. This review used desktop Word and the independent browser preview. No LibreOffice score is claimed.
