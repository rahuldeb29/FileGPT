# FileForge

Private, in-browser file tools: 56 of them, for PDF, Word, PowerPoint, Excel, images, archives
and data. Merge, split, organise and compress PDFs; merge PowerPoint decks, Word documents and
Excel workbooks; convert images and data; create and safely extract archives. Files never leave
the device, and every output is validated before it can be downloaded.

- Merge PDF, Organize PDF and Merge PowerPoint open a visual page/slide organizer: drag individual
  pages or slides across files (mouse, touch long-press or keyboard), multi-select, insert blanks,
  import, replace, rotate (PDF), undo/redo, then export one editable file in exactly that order.
- [TOOL_STATUS.md](TOOL_STATUS.md): what works, how it's tested, what's partial or planned
- [SUPPORTED_FORMATS.md](SUPPORTED_FORMATS.md): detection, read/write matrix, limits, safety

## Quick start

Requires Node 22+.

```bash
npm install
npm run dev          # http://localhost:3000
```

## Scripts

| Script                    | What it does                                                                              |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run dev`             | Development server                                                                        |
| `npm run build`           | Production build                                                                          |
| `npm start`               | Serve the production build                                                                |
| `npm run lint`            | ESLint                                                                                    |
| `npm run typecheck`       | `tsc --noEmit`                                                                            |
| `npm test`                | Vitest unit tests                                                                         |
| `npm run test:coverage`   | Unit tests with coverage thresholds (80% lines/functions)                                 |
| `npm run test:e2e`        | Playwright journeys against the production build (build first)                            |
| `npm run fixtures`        | Regenerate e2e fixtures into `tests/fixtures/`                                            |
| `npm run verify`          | All gates in order: lint → typecheck → test → build → e2e                                 |
| `npm run fixtures:docs`   | Regenerate PDF, data and archive fixtures (`tests/fixtures/docs`)                         |
| `npm run fixtures:office` | Regenerate PPTX/DOCX fixtures (needs Windows + Microsoft Office, Python with python-docx) |
| `npm run verify:office`   | Open FileForge's Office outputs in PowerPoint, Word and Excel                             |
| `npm run bench:docs`      | Time the main document operations                                                         |

The first e2e run needs a browser: `npx playwright install chromium`.

## Layout

```
src/core     pure contracts, detection, image registry, document registry (core/docs), validation
src/engines  DOM-free document engines: PDF, OOXML (Word/PowerPoint), Excel, archives, data, image metadata
src/worker   image worker (jSquash WASM) and document worker (runs src/engines)
src/lib      worker clients (progress, cancel, timeout), PDF.js rendering, detection, blob URLs
src/app      Next.js App Router UI: home, /tools/[slug], /mcp, catalog, image and document workspaces,
             components/organizer (the page/slide organizer)
tests/unit   Vitest
tests/e2e    Playwright
docs/        ARCHITECTURE · DECISIONS · OPERATIONS
TASKS.md     phase plan, acceptance criteria and verified results
CLAUDE.md    notes for coding agents
DESIGN.md    design system: tokens, layout, components, accessibility
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it fits together.
