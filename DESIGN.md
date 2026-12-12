# FileForge design system

This file describes the interface as it ships. Tokens live in `src/app/globals.css`, and components live in `src/app/components/`.

## Principles

- **The drop zone comes first.** Every page that processes files opens with a large universal drop zone directly under a compact heading. Files can also be dropped anywhere on the page or pasted with Ctrl+V.
- **Detect, then suggest.** After a file is read, its real format, found from its bytes, decides which actions appear. Only operations that are implemented and accept that format can be chosen.
- **Honest catalogue.** Available tools are generated from the operation registry (`src/app/catalog.ts`). Planned tools always say "Coming soon". They are never links, they have no page, and their cards use a dashed border and a faded icon.
- **No fabricated numbers.** Every size, percentage, dimension and check in a result comes from the actual output bytes, after validation.
- **Familiar, not flashy.** The design follows iLovePDF's simplicity and Jellykit's universal drop. It avoids gradients, glass effects, decorative backgrounds and oversized radii.

## Tokens

| Token                             | Light                             | Dark                              | Use                                                  |
| --------------------------------- | --------------------------------- | --------------------------------- | ---------------------------------------------------- |
| `paper`                           | `#f4f5f7`                         | `#111215`                         | Page background                                      |
| `surface`                         | `#ffffff`                         | `#1b1c21`                         | Cards, panels, header                                |
| `ink` / `ink-soft` / `muted`      | `#17181c` / `#3b3d45` / `#5f626b` | `#f3f4f6` / `#d3d5db` / `#a0a3ad` | Text (AA on paper and surface)                       |
| `line` / `line-strong`            | `#e3e5ea` / `#cdd0d7`             | `#2a2c33` / `#3b3e47`             | Borders                                              |
| `ember`                           | `#c2410c`                         | `#c2410c`                         | The single accent: primary buttons, focus, selection |
| `ember-text`                      | `#b13a0a`                         | `#fb8f5f`                         | Accent-coloured text                                 |
| `ok` / `bad` / `warn` (+ `-soft`) |                                   |                                   | Status                                               |

Dark mode is class-based (`<html class="dark">`). An inline script in `layout.tsx` applies the saved or system theme before first paint, and `ThemeToggle` switches it and remembers the choice in `localStorage`.

**Category colours** (`--color-cat-*`) are used only for tool icon tiles, which carry white glyphs at a contrast of 3:1 or more:

| Category   | Colour           |
| ---------- | ---------------- |
| PDF        | red `#d92d20`    |
| Word       | blue `#2160d8`   |
| PowerPoint | orange `#e2570f` |
| Excel      | green `#14833f`  |
| Images     | violet `#7a3fe0` |
| Video      | indigo `#4b45d6` |
| Audio      | pink `#d42a78`   |
| Archives   | amber `#c27006`  |
| Data       | teal `#0b8478`   |

## Type and shape

- **Typefaces:** Geist for all text. Geist Mono only for format labels, keyboard keys and the MCP manifest.
- **Headings:** bold with tight tracking. Hero headings are 32 px on mobile and 48 px from `sm`. Section headings are 30–36 px.
- **Radii:** 8–12 px for controls and cards, 16 px for workspace panels.
- **Shadows:** `shadow-card` at rest and `shadow-lift` on hover or for overlays.
- **Motion:** a 150–250 ms fade or lift. All motion is disabled under `prefers-reduced-motion`.

## Layout

- **Container:** max 1600 px, with 16 px padding on mobile and 24 px from `sm`. The hero and workspace are max 1152 px.
- **Tool grid columns:**

  | Width     | Columns |
  | --------- | ------- |
  | < 480 px  | 1       |
  | ≥ 480 px  | 2       |
  | ≥ 768 px  | 3       |
  | ≥ 1280 px | 4       |
  | ≥ 1600 px | 5       |
  | ≥ 1800 px | 6       |

- **Workspace:** the preview sits on the left and a 400 px configuration panel on the right from `lg`. Below `lg` they stack, and the run button sticks to the bottom of the viewport.
- **Navigation:** the full menu shows from 1280 px. Below that, a drawer holds it. **MCP Integrations** and search stay in the bar at every width. Below 440 px the brand word hides to make room; the logo mark stays.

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
| `MCPIntegrationCard`, `McpManifest`                             | The MCP page. Each card shows its status; the manifest is generated from the registry.                                                                                                                 |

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

Presets are real targets for the compress-to-size engine, as a share of the original size:

| Preset       | Target             | Dimensions  |
| ------------ | ------------------ | ----------- |
| High quality | ≈ 80%              | Kept        |
| Balanced     | ≈ 50%              | May reduce  |
| Maximum      | ≈ 25%              | May reduce  |
| Custom       | KB or MB you enter | Your choice |

If a target can't be reached, the engine reports the closest size it achieved, and no download is offered.

## Accessibility

- A skip link, landmarks, and one `h1` per page.
- Pressed state on toggle buttons, and `aria-expanded` on menu triggers. Escape and an outside click close menus.
- Native dialogs for search and the mobile menu.
- Labelled inputs; the compare slider is a labelled range input.
- A progress bar with an accessible name and live status text.
- A visible ember focus ring everywhere.
- Text colours meet WCAG AA in both themes.
