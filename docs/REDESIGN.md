# FileGPT redesign checklist

## Scope and baseline

People working with local files should be able to start with a file or an instruction, inspect exactly what will change, and keep working with verified output. Preserve file detection, the registries, Next App Router, worker isolation, validation, original bytes, local processing, MCP contracts, the logo and all editor interactions. No hosted processing or simulated results. No product decisions pending.

The existing home action is a plus inside the prompt. The tool route has a separate drop area. Home duplicates actions in a horizontally clipped row, document and editor controls compete with the page, and measurement labels crowd compression presets. The running palette already uses blue despite the older design guide. The current architecture supports client-only thumbnails, undo, drag sorting, real worker progress, and validated PDF recovery. Reuse them.

## Direction and sources

- [iLovePDF](https://www.ilovepdf.com/) and [iHatePDF](https://ihatepdf.cv/) inform task-first ordering, concise descriptions, and privacy at the point of selection.
- [Preview](https://support.apple.com/guide/preview/get-started-prvw846b61d3/mac) and [Finder](https://support.apple.com/guide/mac-help/organize-your-files-in-the-finder-mchle9f0a1b2/mac) inform thumbnail selection, file metadata and the central preview.
- [PDF Expert](https://pdfexpert.com/how-to-modify-pdf) informs contextual text editing. Its /mac page was inaccessible, so the official editing walkthrough was used.
- [Raycast](https://manual.raycast.com/quickstart) informs keyboard actions. [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/sidebars) informs compact navigation when horizontal space is limited. These are website and documentation references, not trials of the native apps.

## Design and build order

Use warm paper, white elevated controls, graphite dark surfaces, a blue selection and action palette, and semantic file colors. Use system fonts, 14–16px controls, subdued captions and tabular sizes. Use 4px spacing increments, 8–16px radii, restrained shadows, 2px focus and 120–200ms transitions. New attachments and results enter by 4px. Preserve live operation choreography. Remove movement when requested. Use a centered input and wider tool directory, switching to a full-width canvas once files are present.

- [x] Foundation. Consolidate color, motion, focus and control tokens in globals.css. Verify light and dark root styles against the baseline.
- [x] Primary workspace. Restore file picking, paste and drop, integrate the expandable composer, visible file selection, contextual suggestions and registry-backed tool search. Check duplicate names, removal, mobile and keyboard submission.
- [x] Documents. Keep true previews, add compact navigation and collapsible controls. Verify field editing, undo and page or slide order in exported files.
- [x] Processing. Share real status feedback, surface target misses and alternative downloads, simplify presets and results. Verify original vs actual bytes and that compressed PDFs reopen.
- [x] Polish. Inspect light and dark, reduced motion, mobile touch controls and keyboard focus. Capture 390, 768, 1024, 1440 and 1920 widths. Keep scrolling inside the attachment and action strips.
- [x] Verification. Run npm run lint, npm run typecheck, npm test, npm run build, npm run test:e2e and npm run test:mcp. Inspect browser issues and screenshots, review git diff and record remaining limits.

Risks include losing file selection when navigating, stale previews after removal, unmeasured progress, cancelled jobs writing late results, unintended lossy conversion, and test selectors for previous UI versions. Verify in Chromium with generated fixtures. Save evidence separately from tracked QA files.

## Visual review

| Check | What changed after inspection | How to repeat |
| --- | --- | --- |
| Home hierarchy | Enlarged the file illustration, tightened the space above the picker and emphasized the main heading. Preserved the existing wordmark. | Compare the workspace before and after at 1440px. |
| Action clarity | Replaced a small format label with a recognizable image icon. Added a focus outline inside search and made Escape dismiss a populated query. | Open search from the composer, type a query and close it. |
| File strip | Kept separate preview, selection and removal controls. Expanded the thumbnail buffer for the mobile live cursor. | Attach a PDF and two images at 390px. Scroll and remove a file. |
| Document fit | A desktop page stayed zoomed in on a phone after rotation. Fit now follows the canvas size until the user chooses manual zoom. | Change the viewport with page two open. Zoom in manually and resize again. |
| Size recovery | Grouped validated byte counts, the shortfall, suggested limit and retry with the result. | Compress the synthetic two-page photo PDF to 1 KB, download and retry at 1000 KB. |
| Motion | Inspected the search transition at 0, 80 and 190ms. The panel moves 4px. Reduced motion shortens the same transition to 0.01ms. | Compare the open dialog with reduced motion enabled and disabled. |

## Reproduce

Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:mcp` and `npm run build` from the project root. Run `npm run test:e2e -- --workers=1` after building. Set `FILEGPT_QA` to a local directory for the optional browser screenshots in `tests/e2e/redesign.spec.ts`. Keep synthetic files and traces separate from production data. The test server listens on 127.0.0.1.

## Verification record

- The production build generated 81 routes. TypeScript, lint and the Git whitespace check passed. All 663 unit tests passed in the serial run with default timeouts. Concurrent jobs had previously timed out on this machine.
- A separate saved-workflow check exposed a stale picker after saving. The Assistant and picker now subscribe to the same local list. The final production run passed all eight redesign tests, including retrieval immediately after saving and after returning home. The full broad suite was not repeated after this last change.
- The local review gallery contains 40 captures. Chromium loaded every image. The workspace was inspected at widths of 390, 768, 1024, 1440 and 1920 pixels. File selection, the command picker, recovery, active compression, results and the comparison view were inspected separately.

- The initial broad Chromium run had 175 passes, 12 failures and one skip. A subsequent 20-case run on the updated production build passed all 20, covering every prior failure, the new editor fit and workflow tests and related mobile/Assistant journeys. These are separate runs.
- The downloaded merge reopened with eight pages. Both the compressed photo PDF and the recovered 1 KB target miss reopened with two pages. The tests compared file lengths against the displayed data, checked the excess in bytes, and verified that a 1000 KB retry succeeded without enabling rasterization.
- The live tests verified placement in exported PDF streams, cancellation and undo. Other checks covered OCR, local FFmpeg audio and video, slide order and embedded presentation images. Both MCP transports passed local tests.
- Sampled 18 theme colour combinations in each mode. The lowest ratios were 5.41 to 1 in light mode and 4.99 to 1 in dark mode. This check covers common text, actions and semantic surfaces. It does not certify WCAG compliance.
- Native Safari, physical touch devices, screen readers and live third-party MCP clients remain untested. PowerPoint previews simplify some objects. The optional twelve-page advertisement test requires a separate local fixture via `FILEFORGE_TEST_ADVERTISEMENT` and was skipped.
