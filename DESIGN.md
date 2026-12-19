# FileGPT design system

This file describes the interface as it ships. Tokens live in `src/app/globals.css`, and components live in `src/app/components/`.

## Principles

- **The drop zone comes first.** Every page that processes files opens with a large universal drop zone directly under a compact heading. Files can also be dropped anywhere on the page or pasted with Ctrl+V.
- **Detect, then suggest.** After a file is read, its real format, found from its bytes, decides which actions appear. Only operations that are implemented and accept that format can be chosen.
- **Honest catalogue.** Available tools are generated from the operation registry (`src/app/catalog.ts`). Planned tools always say "Coming soon". They are never links, they have no page, and their cards use a dashed border and a faded icon.
- **No fabricated numbers.** Every size, percentage, dimension and check in a result comes from the actual output bytes, after validation.
- **Files stay local.** Explain when work happens in the browser and when a separately configured MCP client can access its dedicated folder.

## Tokens

The source of truth is [globals.css](src/app/globals.css). [workspace.css](src/app/workspace.css) sets layout rules for the composer, attachments, toolbar and directory. The original token name `ember` remains in use for the blue brand accent.

| Purpose | Light | Dark |
| --- | --- | --- |
| Page | `#f8f8f6` | `#191b20` |
| Surface | `#ffffff` | `#23262d` |
| Text | `#191d26` | `#f3f4f6` |
| Supporting text | `#596477` | `#afb6c4` |
| Primary action | `#165ee0` | `#2963d9` |
| Accent text | `#1556c2` | `#91baff` |
| Focus | `#155ee2` | `#90bbff` |

Apply the saved or system theme before first paint via the class on the root element. Use red for PDF, blue for Word, green for Excel, coral for PowerPoint, violet for images, teal for media and blue-grey for archives. Include the file type or task name alongside each icon. Use explicit status text with the success, warning and error colours.

## Typography and movement

Use the platform system font and 14–16px controls. Align sizes and percentages with tabular numerals. Keep a 4px spacing scale, 9px control and 16px panel radii, and a visible 2px focus indicator. Use 135ms for controls and 190ms for panel transitions. Respect reduced motion. The live cursor follows actual operations.

## Workspace

- **CommandBar** keeps attachments and the current prompt together. Enter submits and Shift+Enter inserts a line break. On the home page, a draft without files opens the picker. The Workflows menu inserts editable commands.
- **Attachments** separates selection from inspection. Generate thumbnails near the visible portion of the strip and use a file-type label if rendering fails.
- **PdfEditor** uses real pages with a thumbnail rail, contextual tools and a fitted canvas. **DocumentOrganizer** exports the editable slide or page order and explains preview limits.
- **ProcessingStatus** uses a native progress indicator with a textual update. Display a percentage only when work is measurable.
- **SizeComparison** uses validated output bytes. Show a miss in absolute units and keep the useful output available. Never opt into rasterization on retry.
- See the [implementation checklist](docs/REDESIGN.md) for coverage and testing notes.

## Components

| Component                                                       | Role                                                                                                                                                                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Navbar`, `MegaMenu`, `SearchDialog`, `ThemeToggle`, `HashLink` | Navigation. Mega menus group tools by file type. Search opens with Ctrl/⌘ K in a native `<dialog>`.                                                                                                    |
| `UniversalDropzone`                                             | Drop, choose or paste one or more files. Shows supported formats and the privacy statement.                                                                                                            |
| `FileQueue`                                                     | Selected files, with detected format or "Not supported yet". Pick one to work on, remove, or add more.                                                                                                 |
| `FilePreview`                                                   | Large preview with format, dimensions, size and detection warnings.                                                                                                                                    |
| `OperationSelector`                                             | "What do you want to do?": the compatible, implemented operations. Names planned ones as coming soon.                                                                                                  |
| `ConfigurationPanel`                                            | Settings from the registry's field specs, compression presets (High quality, Balanced, Maximum, Custom KB/MB), optional output file name, and the run button.                                          |
| `ProcessingProgress`                                            | Real worker stages (Read, Resize, Encode, Check), percentage and Cancel.                                                                                                                               |
| `DownloadResult`                                                | Success message, original vs result size, change in percent, dimensions, format, quality, time, validation checks, Download, Process another file, Adjust settings, and "Keep working on this result". |
| `CompareSlider`                                                 | Before/after slider built on a native range input, so keyboard and touch work.                                                                                                                         |
| `CategoryFilter`, `ToolGrid`, `ToolCard`, `ToolIcon`            | The directory. Whole cards are links; planned cards are not interactive.                                                                                                                               |
| MCP setup and manifest | Connection details, workspace boundaries and a registry-backed operation list. |

### Document workspace

`DocWorkbench` keeps the image workspace's two-panel layout (files left, a 400px sticky action
panel right) so every tool feels the same:

- **File list**: numbered and reorderable (drag, or the up/down buttons) when order matters; each row shows the detected format, not the extension.
- Merge PDF, Organize PDF and Merge PowerPoint open the **page/slide organizer** instead (below).
- **Action panel**: tools that fit the selection (up to 8, then "Show all"), a requirement hint when the selection doesn't fit (for example "needs at least 2 PDF files"), the form, then progress with Cancel.
- **Results**: one Download button for a single file. For several files, icon download buttons per file plus a primary "Download all as ZIP". Facts, checks passed and plain-language notes explain what changed and what wasn't kept. "Use these files in another tool" chains the outputs into the next step.

### Page/slide organizer

`organizer/DocumentOrganizer` is a full-width workspace (up to 1560 px) shared by Merge PDF,
Organize PDF and Merge PowerPoint:

- **Layout:** sticky toolbar under the header; desktop is three columns (220 px files, the grid,
  290 px sticky export panel). Below 1024 px the file list collapses into a "2 files · 24 slides"
  toggle and a fixed export bar sits at the bottom (`env(safe-area-inset-bottom)` padding).
- **Grid:** every page or slide is a card on a uniform stage (0.78 for PDF, 1.45 for slides);
  the picture keeps its true aspect ratio inside it. 2 columns on phones, 3 / 4 / 5 automatically
  above, or 2, 3, 4, 6 chosen by the user. Cards show the global position (dark badge), the
  source colour dot (8 colours, also the source card's left border), the file name and the
  original page number, which never truncates.
- **Selection:** ember 2 px ring plus a checkbox badge. On phones, "Select" mode turns taps into
  toggles and a selection bar (Move, Duplicate, Rotate, Delete, All, None) sticks under the toolbar.
- **Quick actions:** preview, rotate (PDF), duplicate, delete and ⋯ appear on hover/focus;
  on touch screens delete and ⋯ are always visible. "+" insert buttons sit between cards.
- **Menus:** a popover on desktop, a bottom sheet below 640 px. Dialogs are native `<dialog>`.
- **Drag:** the lifted card (with a count badge for several) follows the pointer; the gap opens
  where it will land. Under `prefers-reduced-motion` the drop animation is off.
- **Feedback:** a toast with Undo after deletes and source removal; a polite live region
  announces every change, drag pick-up, position and drop.

## Compression presets

For PDF, choose High quality, Balanced or Smallest file. Set target accepts a limit in KB or MB. Show trial sizes only after measuring the selected document. Keep advanced preservation settings collapsed and require an explicit choice before rasterizing pages.

Show original and result sizes using the actual bytes. If the requested size is unreachable, explain how far over the limit the result is, offer a retry and keep any validated alternative available to download. An interrupted workflow can also offer its last completed step. A failed validation never produces a download.

## Accessibility

- A skip link, landmarks, and one `h1` per page.
- Pressed state on toggle buttons, and `aria-expanded` on menu triggers. Escape and an outside click close menus.
- Native dialogs for search and the mobile menu.
- Labelled inputs; the compare slider is a labelled range input.
- A progress bar with an accessible name and live status text.
- Use the focus token for keyboard navigation and a second cue alongside colour.
- Target WCAG AA contrast in both themes. Verify text over tinted surfaces separately.
