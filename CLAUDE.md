# FileForge — notes for coding agents

Read AGENTS.md first (Next.js 16 is not the version you know; read `node_modules/next/dist/docs/`).

## What this is

Private file tools that run in the browser. Nothing is uploaded and there is no server-side
processing. Two operation registries feed everything: cards, tool pages, drop-zone suggestions,
search and the MCP manifest.

- `src/core/registry`: 5 pixel image operations (worker: `src/worker/processing.worker.ts`).
- `src/core/docs/ops.ts`: 68 document, Office, archive and data operations. Each has an id, slug, zod params, form fields, accepted kinds, file counts, runtime, MCP verb and adapter class.
- `src/engines/*`: pure, DOM-free engines (pdf-lib, fflate, ExcelJS, OOXML string tooling), dispatched by `runDocOp` in `src/engines/run.ts`, which parses params and **validates every output** before returning it.
- `src/worker/doc.worker.ts`: runs `runDocOp` with a browser `Platform` (canvas + MozJPEG). `src/lib/docClient.ts` creates one worker per job, so cancel terminates it.
- `src/lib/pdfRender.ts`: PDF.js on the page (`runtime: "main"` ops and thumbnails), one PDF.js worker per document.
- `src/core/organizer` + `src/lib/organizer/adapters.ts` + `src/app/components/organizer`: the visual page/slide organizer for ops with `editor: "organizer"` (pdf-merge, pdf-organize, pptx-merge). Its state (`OrgState.order` of item ids) is exported as the `plan` param; never reorder visually only. Opens only when the tool was chosen (tool page or picked), not for auto-suggested ops.
- `src/core/language` (tokens → parse → interpret) turns a typed request into a `Plan` (`src/core/plan.ts`) or a question. `src/core/workflow.ts` compiles plans to registered operations, `runPlan` in `src/lib/assistant.ts` runs them. Labels come from `describePlan`, never from the raw text. A request that is only partly understood must not run. Never edit `tests/language/holdout.ts`. Every operation needs an entry in `src/core/language/examples.ts`; then run `npx tsx scripts/capabilities.ts`.
- `src/lib/findPages.ts`: finds blank, repeated or titled pages and slides from their content. The plan step is `found`; `runPlan` resolves it on the real file, notes the page numbers and reuses the organizer export. Never remove a page that couldn't be fully drawn.
- `src/engines/sheetRows.ts`: removes workbook rows in place and moves every reference with them. Refuse what can't be adjusted (pivot tables, data tables).
- `src/lib/ingest.ts` + `src/app/components/GlobalFileDrop.tsx`: the one way files come in. Page-wide drop and paste (capture-phase window listeners, mounted once in the layout), the drop zone, the picker and "Add files" all call `ingestFiles`; the active `Workbench` registers with `setIngestHandler`. Drags that start on the page (`dragstart` fired) never show the import overlay. Never `stopPropagation` a file drop to "own" it.
- Compression estimates: `src/core/compress/estimate.ts` (pure), `src/worker/estimate.worker.ts` + `src/lib/estimateClient.ts` + `src/app/hooks/useImageEstimate.ts` (images: real trial encodes, tiles for large images, latest-wins), `measureLevels` in `src/lib/docClient.ts` (PDF/Office: real trial runs per level). Levels live in `src/core/compress/levels.ts`. Every number shown must come from a measurement.
- `src/engines/officeCompress.ts`: PPTX/DOCX/XLSX compression (media re-encode in place, lossless PNG, dedupe, level-9 deflate). Never flatten slides or pages.
- `src/app/catalog.ts`: tools shown on the site, built from both registries plus a short planned list. A planned slug that becomes available is filtered out of "Coming soon" automatically.

## Rules that matter here

- Real processing only. Never fake output, rename extensions or simulate progress. If something can't be done, fail with a typed `JobError` code (`src/core/contracts/job.ts`).
- A tool is available only when its engine exists and is tested. Otherwise it stays in `PLANNED` in the catalog.
- Never overwrite inputs. Engines copy bytes. Never add a remote conversion fallback.
- Office XML is handled as strings in workers. Never resolve entities or fetch external targets.
- Add an operation by: engine function → case in `execute` (`run.ts`) → entry in `DOC_OPS` → engine test in `tests/unit/engines.test.ts` → a journey in `tests/e2e/documents.spec.ts` if it has UI behaviour of its own. Update TOOL_STATUS.md.

## Commands

|                           |                                                                                                          |
| ------------------------- | -------------------------------------------------------------------------------------------------------- |
| `npm run verify`          | lint → typecheck → unit → build → e2e                                                                    |
| `npm run fixtures:docs`   | regenerate PDF/data/archive fixtures (`tests/fixtures/docs`)                                             |
| `npm run fixtures:office` | regenerate PPTX (Microsoft PowerPoint via COM) and DOCX (python-docx) fixtures. Windows with Office only |
| `npm run verify:office`   | write Office outputs to `test-results/office` and open each in PowerPoint, Word and Excel                |
| `npm run bench:docs`      | timings for the main document operations (Node)                                                          |

E2E runs against `next start`, so **build before `npm run test:e2e`**. Playwright clears
`test-results/` on each run.

## Gotchas

- TypeScript target is ES2017: no regex `s` flag.
- Word automation via COM can stall when started right after PowerPoint. The fixture script has `-Part decks|docs`, and DOCX fixtures come from python-docx.
- PDF.js: never share one worker port across documents (destroying one document kills the port).
- Organizer e2e (`tests/e2e/organizer.spec.ts`) emulates touch with CDP `Input.dispatchTouchEvent`; `synthesizeScrollGesture` doesn't scroll in this setup. The first e2e run right after a build can load slowly; `open()` waits up to 60 s.
- Workers don't hot-reload in `next dev`: reload the page after changing a worker.
- Drop e2e: wait for `html[data-drop-ready]` before dispatching DragEvents (listeners attach after hydration).
- React Compiler lint: no `Date.now()` in render paths, and avoid `useMemo` with derived string keys.
