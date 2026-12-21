# FileGPT workspace release checks

## Production

On 21 December 2026, [release d5027e8](https://github.com/rahuldeb29/FileGPT/commit/d5027e86898712f36f0bd6a93d60c177faa53c93) passed the branch preview. GitHub main advanced from dd5a8e0 and [Vercel completed production deployment](https://vercel.com/rahul-debs-projects/filegpt/8K7JaKsRJPA878uoA1f3q3AYFvur). The [public site](https://filegpt-mu.vercel.app/) responded with HTTP 200, the updated inspector stylesheet and the same media worker as the verified checkout.

Chromium repeated the four reported instructions on the public site using synthetic fixtures. All four passed in 1.6 minutes with one worker. A, B and D each downloaded 670,165 bytes and reached download availability in 15,605, 15,636 and 23,699 ms respectively. Each PDF retained native text markers 1, 2, 3 and 4 in sequence with the blue picture at page 2 and red at page 5. Processing displayed the 700 KB target, completion status and matching final size. C completed and downloaded a 288,447-byte JPEG in 11,022 ms. It decoded fully at the original 4:3 ratio. The complete browser suite ran locally.

## Visual review

Chromium ran the local production build at 1920×1080, 1440×900, 1366×768, 820×1180 and 390×844 in light and dark modes. The 17 views covered home, multiple attachments, expanded input, search, filename suggestions, an active workflow, a live PDF, compression settings, comparison, results, a missed limit, PDF to Word, the PowerPoint organizer, image tools, media tools, MCP and settings. The upload harness originally mixed paths and memory buffers. It was corrected to supply all seven files as buffers and those views were repeated.

| View | Saved screenshot |
| --- | --- |
| Desktop | [Home](../qa/release/home-desk.png) · [PowerPoint in dark mode](../qa/release/organizer-desk-dark.png) |
| Laptop | [PDF with an inserted image](../qa/release/live-lap.png) · [Compression comparison in dark mode](../qa/release/compressdone-lap-dark.png) |
| Tablet | [Filename suggestions](../qa/release/autocomplete-tab.png) |
| Phone | [Home in dark mode](../qa/release/home-phone-dark.png) · [Attachments](../qa/release/attached-phone.png) · [Live document in dark mode](../qa/release/live-phone-dark.png) |
| Rebuilt release | [Six-page result at 1280×720](../qa/release/trim-rebuilt.png) · [Missed target on phone](../qa/release/miss-phone.png) · [Dark mode](../qa/release/miss-phone-dark.png) |

The final missed-target check repeated all ten viewport and theme combinations without horizontal overflow or browser errors. The 390×844 preview previously extended to y=965.5. Its bottom now sits at y=832, with the warning and download visible.

The header controls and search overlay were misaligned. The composer split its send controls across lines, and file suggestions could overlap a draft. The updated layout groups those controls and positions the suggestions beside the input. At 1366×768 an eight-line draft previously pushed the fitted PDF bottom to y=863. With the available height measured again on layout changes it ended at y=739. The phone uses a horizontal thumbnail strip. Touch and viewport emulation do not establish how a physical phone keyboard or a different browser will behave.

## Language

The current exact-plan scores are 99.2% on human (127), 100% on plain (72), 100% on typed (72), 98.7% on human2 (155) and 82.8% on human3 (99). These sets have already been evaluated. The human3 scorer recorded 41% unnecessary clarifications and 1% incorrect operations. These figures concern interpretation only. See [the saved CPU comparison](LOCAL_MODEL_EVALUATION.md) for denominators, invented limits and why Enhanced AI remains unimplemented.

## Functional checks

TypeScript, ESLint, all 774 unit tests in 21 files, both MCP transports and all nine media format checks passed. The unit suite includes typed capability coverage, workflow execution and target compression. MCP used a temporary workspace with stdio and authenticated HTTP on loopback. It exercised real conversions, inspection, workflow execution, input validation and cancellation.

The first complete Playwright run used one Chromium worker for 48.8 minutes. It recorded 196 passes, seven failures and one skip. The optional twelve-page recruitment table case requires a local PDF supplied through `FILEFORGE_TEST_ADVERTISEMENT`. That fixture was unavailable.

Four failures came from matching both the custom preset and the target input. The selectors now require the exact field label. A multiline test had assumed three lines would overflow a 116 px editor. It now checks the starting height, verifies the first two newlines and continues to six lines. The image chain timed out while resizing after WebP conversion. On the merge, trim and compress path at 1280×720 the inspector shrank the download row to zero pixels. Its rows now retain their content height, with the 46 px download immediately after the status. The test requires a fully visible download before clicking.

The production rebuild generated all 81 pages. The seven failed test IDs passed in 2.1 minutes, including the unchanged WebP test in 6.7 seconds. A separate 2.6-minute run passed all four reported requests, both missed-limit checks and the growing draft test. That gives 203 distinct passes and one unavailable fixture across runs. The complete suite was not repeated after the inspector fix.

The suite also exercised the [four reported instructions and downloaded bytes](../COMPRESSION_BENCHMARKS.md), follow-ups, byte-exact undo, redo, replay, cancellation, direct PDF and OCR editing, background removal, mixed-size PDF page order, PowerPoint slide ordering and mobile long-press dragging. The home compression test reopened a two-page PDF reduced from 4,780,160 to 623,108 bytes.

### Native Office

Microsoft Office opened these synthetic Chromium downloads read-only using COM. Counts are structural checks. Font substitution, repositioned objects, OCR errors and complex layouts can still affect fidelity.

| Application | Download | Observation |
| --- | --- | --- |
| PowerPoint | Combined deck.pptx | 25 slides, two designs |
| PowerPoint | deck-12a-merged-selection.pptx, deck-12a-merged.pptx | 2 and 24 slides, two designs each |
| PowerPoint | deck-31-merged.pptx, deck-a-merged.pptx | 54 and 7 slides, two designs each |
| Word | report-a-merged.docx | 2 pages, 31 paragraphs |
| Word | text-3p.docx from PDF | 3 pages, 14 paragraphs |
| Excel | sales-merged.xlsx | 3 worksheets |

## Media

Run `node_modules/.bin/tsx scripts/bench-media.ts http://127.0.0.1:3146` against a local production server with native FFmpeg and ffprobe on PATH. The browser inputs are two-second synthetic clips. The first run had no same-format repeat. The second added that check. The Windows host had substantial background activity during both runs. Treat these as individual measurements.

| Browser job | First run ms | Second run ms | Verified output |
| --- | ---: | ---: | --- |
| Cold MP3 | 4,846 | 3,470 | 33,062 bytes, 44.1 kHz stereo |
| Same MP3 again | — | 342 | Identical SHA-256 |
| Warm FLAC with changed settings | 491 | 336 | 32,436 bytes, 44.1 kHz mono |
| Two tabs, video | 4,029 | 4,089 | 81,646 bytes, 2.028 s, VP8 and Opus |
| Two tabs, audio | 3,949 | 4,505 | Same FLAC size and stream properties |

The cross-tab times include waiting. Chromium showed one held lock and one pending lock. Cancelling a queued job and an active job allowed new work to complete. The sequential audio conversions fetched the module once. Each conversion had a fresh FFmpeg instance. A separate check found no residual job files across four instances including a failed input.

An isolated repeat on the final build followed CPU samples of 4%, 40% and 22%, with no other test suites running. The cold MP3 took 4,039 ms, the byte-identical repeat 332 ms and the mono FLAC 315 ms. Cross-tab WebM took 5,142 ms (81,767 bytes) and FLAC took 5,085 ms. Cancellation recovery and idle disposal passed again. The four Chromium memory samples were 406, 648, 694 and 552 MiB. The same Opus diagnostic appeared, with zero video or audio decode errors.

Summed Chromium working sets before work, after warm conversion, after the jobs and after idle disposal were 436/614/783/518 MiB and 446/689/818/575 MiB. These samples include browser overhead and can double-count shared memory. They do not measure peak engine use. Idle workers exited.

Native decoding completed with 30 video frames and 102 audio frames and zero reported decoding failures. FFmpeg also logged an Opus packet-header diagnostic. The same diagnostic appeared with a native-encoded control, and libopus independently decoded all 102 frames. This covers short fixtures only.
