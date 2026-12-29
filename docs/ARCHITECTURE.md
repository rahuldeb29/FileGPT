# FileForge architecture

The website processes documents, images and media in the browser. Optional local tools run in Node.
The model route serves verified weights and never accepts user files. See [MCP setup](MCP.md)
for the separate folder-scoped service and the isolated image widget.

## Additional processing engines

The [Rust worker guide](RUST.md) tracks five lazy browser modules.
The segmentation worker retains local ONNX inference and selects a
fixed-size pixel workspace per request. The document worker can choose
bounded Rust GZIP or ZIP32 extraction before the normal name and output checks.

The ZIP trial also opens eligible DOCX, PPTX and XLSX sources for compression.
Estimates and final compression share immutable package preparation. Each
quality level gets its own part map. Equal lengths and fingerprints select
candidates, followed by a full byte comparison. Relationship rewriting
requires the same content type and preserves external targets, fragments,
slide placement, drawing transforms and formulas. Package writing and
independent validation still use the established OOXML tools.

PDF page operations share one parsed donor per call. Repeated annotated
pages keep their own mutable annotations. Compression trials serialize
writes to the selected graph and restore original streams after each
attempt. Before resizing a soft mask, inspect all incoming references in
the selected graph, including visible grayscale XObjects and nested
resources. Multiple references or opaque objects prevent mask resizing.
Eligible RGB streams can use a smaller lossless indexed PDF representation.
The parser, object writer, PDF.js renderer and qpdf are unchanged.

The CSV converter decodes the input once and feeds Papa Parse chunks of
262,144 UTF-16 code units for conversion, delimiter changes and cleaning.
Partial records carry across chunks, including quoted newlines. Global
duplicate detection and complete encoded blocks survive until the final join.
JSON parsing and the ordered column union still require the full input.

The organizer replays versioned edits between periodic checkpoints. The
workspace retains exact output Files and reopens inactive byte arrays on
demand. See [history storage](STRUCTURE_HISTORY.md) and the
[representation measurements](STRUCTURE.md).

- `src/core/docs/ops.ts` drives the web catalog. `src/core/docs/native.ts` limits the MCP list to implemented adapters. `mcp/worker.ts` runs jobs in a separate Node process.
- `npm run assets` copies the installed qpdf, Tesseract, ONNX and FFmpeg runtime files to ignored public folders. The predev and prebuild hooks run it automatically. Serve these files from the same origin. Generated worker modules share the TypeScript mask and transcode functions with Node.
- `src/engines/pdfEdit.ts` restricts replacements to known content streams. The editor cross-checks PDF.js text coordinates. It rewrites matching text instructions and places standard-font replacements. Unsupported content stays read-only. This is not a redaction engine. MuPDF was evaluated but its AGPL or commercial terms require a separate distribution decision.
- `src/engines/security.ts` builds qpdf operations and checks encryption state. A dedicated browser worker holds the virtual files until termination. PDF.js reopens the browser output. Password fields are transient and excluded from workflow history.
- `src/lib/ocr.ts` skips pages with existing text, recognizes upright scans with local Tesseract workers and writes invisible positioned words. `src/engines/pdfWord.ts` rebuilds editable paragraphs, aligned table rows and direct JPEGs. Reading order and pagination are approximate.
- `src/engines/model.ts` checks the U²-Net small model against a pinned SHA-256 digest and caches it locally on first use. The selected file never enters the GET handler. The browser caches the response and performs inference in a worker.
- The media worker uses FFmpeg in a private WASM filesystem. FFprobe checks stream type, pixel count and duration. Video size targets are verified against actual bytes and retried at lower bitrates.

### Distribution notes

The MCP SDK and ONNX Runtime are MIT licensed. Tesseract.js and U²-Net use Apache 2.0.
The qpdf WASM wrapper declares ISC. The underlying qpdf project uses Apache 2.0.
The single-thread @ffmpeg/core package declares GPL-2.0-or-later. Before distributing a build,
review the bundled codecs, supply the relevant notices and corresponding source, and review the
[FFmpeg licensing guidance](https://ffmpeg.org/legal.html). No hosted release was made.

## Original image pipeline
There is no upload endpoint and no server-side processing.

Decisions behind this design are recorded in [DECISIONS.md](DECISIONS.md). Operation details are in
[OPERATIONS.md](OPERATIONS.md).

## Layers

```
┌──────────────────────────────────────────────────────────────────────┐
│ UI (src/app)                                                         │
│   page.tsx ─ Hero · Workbench · ToolGrid · How it works · Privacy    │
│   hooks/useWorkbench.ts ─ state machine                              │
│   components/ParamsForm ─ renders FieldSpec from the registry        │
├──────────────────────────────────────────────────────────────────────┤
│ Worker adapter (src/lib/workerClient.ts)                             │
│   promise API · request ids · progress · cancel · timeout · crash    │
├───────────────── postMessage (protocol v1, transferables) ───────────┤
│ Processing worker (src/worker)                                       │
│   processing.worker.ts → runJob → RUNNERS[op] → codecs               │
│   codecs: createImageBitmap · OffscreenCanvas · jSquash WASM         │
├──────────────────────────────────────────────────────────────────────┤
│ Core (src/core) — pure TypeScript, no DOM, fully unit-tested         │
│   contracts/  file · job · operation · protocol                      │
│   detect/     signatures (magic bytes) · dimensions (header parse)   │
│   registry/   operations (zod schemas + FieldSpec) · registry        │
│   compress/   targetSize (codec-agnostic search)                     │
│   validate/   validateOutput                                         │
│   naming.ts · limits.ts                                              │
└──────────────────────────────────────────────────────────────────────┘
```

Dependency rule: `core` imports nothing outside `core` (except `zod`). `worker` and `lib` import
`core`. `app` imports everything. Nothing imports `app`.

## Data flow (one job)

1. **Select.** `DropZone` hands a `File` to `useWorkbench.selectFile`.
2. **Detect.** `detectBlob` reads the first 1 MB and calls `detectFile`:
   - `sniffKind` identifies the format from magic bytes (the file name is never trusted).
   - Unsupported kinds (GIF, PDF, HEIC, …) → `UNSUPPORTED_FORMAT`.
   - `readDimensions` parses the PNG IHDR, the JPEG SOFn or the WebP VP8/VP8L/VP8X header. A failure → `CORRUPT_FILE`.
   - Limits: 50 MB, 40 MP and 16 384 px per side → `FILE_TOO_LARGE` / `IMAGE_TOO_LARGE`.
   - The extension is compared with the detected format → `EXTENSION_MISMATCH` warning (non-fatal).
3. **Configure.** The tool picker and the form come from `registry.list()`. The form is built from each
   operation's `fields` (UI hints) and validated against its zod `params` schema before submit.
4. **Run.** `WorkerClient.run` posts `{v:1, type:"run", id, job}` and **transfers** the input buffer.
5. **Process (worker).** `runJob`:
   1. `registry.parseParams` (validated again: the worker never trusts the UI)
   2. `decode` → `ImageBitmap` (EXIF orientation applied by the browser)
   3. `RUNNERS[op]` → `render` (OffscreenCanvas, stepwise halving) → `encode` (jSquash)
   4. `validateOutput` (non-empty, signature, header dimensions, byte budget) plus a real decode check
   5. A failing check → `VALIDATION_FAILED`, and no result is returned
6. **Result.** The worker posts the `result` (transferring the output buffer). The UI creates a blob URL,
   shows the stats and the validation checks, and offers `<a download>` with the computed file name.

## Worker protocol (v1)

Defined in `src/core/contracts/protocol.ts`.

| Direction | Message                                                 |
| --------- | ------------------------------------------------------- |
| UI → W    | `{ v: 1, type: "run", id, job: JobRequest }`            |
| W → UI    | `{ v: 1, type: "progress", id, progress: JobProgress }` |
| W → UI    | `{ v: 1, type: "result", id, result: JobResult }`       |
| W → UI    | `{ v: 1, type: "error", id, error: JobError }`          |

There is no cancel message. Cancelling **terminates** the worker, because that is the only reliable way to
stop a WASM encode partway through. The client rejects pending jobs with `CANCELLED` and creates a fresh
worker on the next run. Timeouts (120 s) and worker crashes are handled the same way, with `TIMEOUT` and
`WORKER_CRASHED`.

## Errors

Every failure is a `JobError { code, message, details? }`. The codes are listed in `JOB_ERROR_CODES`.
Messages are written for end users. The UI and the e2e tests key off `code`.

## Target-size compression

`core/compress/targetSize.ts` is codec-agnostic. The caller supplies `encode(quality, scale)`.

- **Lossy (JPEG/WebP):** binary search over integer quality from 30 to 95, at most 8 encodes per round,
  keeping the highest quality that fits.
- If even quality 30 is too large, and resizing is allowed: `scale *= clamp(√(target/smallest) × 0.95, 0.1, 0.95)`,
  then search again. At most 4 extra rounds, and never below 16 px on the short side.
- **Lossless (PNG):** one OxiPNG encode per round. Only the scale changes.
- If the target is still out of reach → `TARGET_UNREACHABLE`, with the closest size achieved.

The worker caches rendered pixels per scale, so quality probes only re-encode.

## File ingestion

Every way in (page-wide drop, paste, the drop zone, the picker, "Add files") calls
`ingestFiles(files, source, event?)` in `src/lib/ingest.ts`. The active `Workbench` registers the
handler; with none registered (e.g. `/mcp`), files are held and the page navigates home.
The same event is never imported twice (a `WeakSet` of events).

`GlobalFileDrop` (root layout) listens on `window` in the **capture** phase, so no component can
swallow a drop. The overlay shows only for external file drags: a `dragstart` in the document
marks the drag as internal (slides, pages, file rows, images, which Chromium reports as "Files").
It hides on drop, `dragend`, leaving the window (`dragleave` with no related target at the
edge), window blur, and after 900 ms without `dragover`.

**The original bug:** `UniversalDropzone` called `stopPropagation()` in its React `onDrop`.
React dispatches from the root, so the native drop stopped before reaching the `window`
listener that reset the overlay; it stayed up after every drop on the drop zone. The
enter/leave depth counter also drifted when elements re-rendered mid-drag.

## Compression estimates

- **Images** (`estimate.worker.ts`): the file is decoded once per worker. A _curve_ encodes at
  8 qualities; a _probe_ encodes the chosen setting plus a 1:1 centre crop for the before/after
  preview. Outputs up to ~1 MP (JPEG; 0.6 MP WebP, 0.4 MP PNG) are encoded whole, so the probe is
  the exact output size. Larger ones encode five full-resolution tiles and extrapolate
  (bytes/pixel × pixels + measured header). In target mode the probe runs the compressor's own
  search on small images, or verifies the curve's guess on tiles. Requests are debounced
  (200/280 ms); the worker skips superseded jobs and results carry the settings key they were
  measured for, so an older answer can't overwrite a newer one.
- **PDF and Office** (`measureLevels`): a document worker runs the real single-pass compressor at
  each preset and at the strongest search step (the "smallest achievable" figure), reporting each
  as it finishes. A custom quality is measured 450 ms after the slider settles; a new request
  terminates the previous worker.
- The UI labels sizes "trial encode" (a whole-output measurement) or "estimate" (sampled or
  interpolated). The final size is always measured from the output bytes.

## Document operations

A second registry, `src/core/docs/ops.ts`, describes 51 document, Office, archive and data
operations as data: id, slug, accepted kinds, file counts, zod params, form fields, runtime,
MCP verb. The flow:

```
drop / pick ─► detectDoc (sniffUniversal: signatures, ZIP structure, text shape)
            ─► opsForFiles(kinds) suggests operations ─► DocWorkbench form (ParamsForm)
            ─► runDocJob ─┬─ runtime "worker": new doc.worker per job ─► runDocOp
                          └─ runtime "main":   pdfRender.runMainOp (PDF.js, canvas)
runDocOp: zod parse ─► engine (lazy import) ─► validateOutputs ─► ValidatedResult
```

- Engines (`src/engines`) are DOM-free and run unchanged in Node, which is how the unit tests exercise them. Image capabilities are injected through `Platform`: canvas + MozJPEG in the worker, sharp in tests.
- `validateOutputs` re-checks every output (signature against extension, PDFs re-open with pdf-lib, OOXML relationship targets and content types, JSON parses) and throws `VALIDATION_FAILED` rather than offer a bad file.
- Cancel terminates the job's worker; PDF.js jobs observe an `AbortSignal` between pages.
- Office merging works on the package as strings: parts are copied with relationship-id remapping, content types merged, unreachable parts pruned, then `checkPackage` must pass.

## Page/slide organizer

Merge PDF, Organize PDF and Merge PowerPoint share one visual organizer. Reordering is never
visual-only: the organizer's state is the plan the engine executes.

```
src/core/organizer   pure, DOM-free, unit-tested
  types.ts           OrgState { kind, sources[], items{id→OrgItem}, order[] }   ← single source of truth
  commands.ts        moveItems · removeItems · insertItems · duplicateItems · rotateItems · replaceItem
                     addSource · removeSource · itemsForSource · dropPosition   (all return new state)
  selection.ts       single / toggle / range / all, pruned after every change
  history.ts         undo/redo of whole states (200 steps; removed sources stay restorable)
  plan.ts            state → { sourceIds, entries[] } for pdf-organize / pptx-merge
src/lib/organizer/adapters.ts   OrganizerAdapter: load (dims + metadata), preview (cached, lazy,
                                2 at a time), plan, defaultBlank, dispose
  PDF  adapter       PDF.js on the page, at most 3 open documents (LRU), JPEG object URLs
  PPTX adapter       pptxPreview.worker → engines/pptxPreview (model of shapes, text, media)
src/app/components/organizer    DocumentOrganizer (state, commands, dnd-kit), Thumbnail,
                                SlideView, Menu, Modal, dialogs, SourcePanel, ExportPanel
```

- **Export:** `adapter.plan(state, only?)` produces only the used sources (in source order) and
  one entry per item. PDF: `{file, page, rotate}` or `{blank:{width,height}}` → `organizePdf`
  copies pages with pdf-lib (`copyPages`, never rasterised) and adds blank pages. PowerPoint:
  `{file, slide}` or `{blank:true}` → `mergePptx` copies slide parts with their layouts, masters,
  themes, media and notes, and adds blank slides on the destination master's blank layout.
  The output goes through `validateOutputs` like every other job.
- **Drag and drop:** dnd-kit `SortableContext` with mouse (6 px), touch (300 ms hold, 8 px
  tolerance, so a swipe scrolls) and keyboard sensors. `dropPosition` converts the drop target
  into a final index; a multi-selection moves as a block to the first item's final position.
- **PPTX previews** are simplified drawings, not PowerPoint rendering: theme colours and fonts,
  placeholder inheritance (slide → layout → master), shapes, custom geometry as SVG paths,
  pictures (PNG/JPEG/GIF/BMP/WebP), tables and text. Charts, SmartArt, OLE objects, EMF/WMF, video
  and effects are shown as labelled placeholders and listed in the preview dialog. The parser
  refuses a DOCTYPE, never expands entities, and never fetches external targets.
- **Not virtualised:** every card is in the DOM; thumbnails render lazily
  (IntersectionObserver, 400 px margin) and are cached. 2,000-item state changes are unit-tested
  to stay fast; very large grids have not been profiled on low-end devices.

## Extension points for Phase 2+

- **New operation:** add an `OperationDefinition` in `core/registry/operations.ts`, its id to
  `OPERATION_IDS`, and a runner in `worker/runners.ts`. The UI picks it up automatically.
- **New input format:** add a signature to `FORMATS`/`sniffKind`, a header parser to `dimensions.ts`,
  and the format to `IMAGE_FORMATS` once the worker can decode and encode it.
- **Non-image files (PDF, etc.):** add a new `FileKind` family with its own contracts. The worker
  protocol already carries arbitrary `JobRequest`s.
- **Batch:** `WorkerClient` already supports multiple pending ids. A queue/pool would sit on top of it.
