/**
 * Named workspaces shared by the development and holdout language cases. Sizes, page counts and
 * colours are what the app measures when files are added; colours come from sampled pixels.
 */
import type { UKind } from "@/core/docs/kinds";

export interface CaseFile {
  name: string;
  kind: UKind;
  kb: number;
  /** Pages, slides or sheets. */
  pages?: number;
  size?: [number, number];
  color?: string;
}
const f = (
  name: string,
  kind: UKind,
  kb: number,
  extra: Partial<CaseFile> = {},
): CaseFile => ({ name, kind, kb, ...extra });

export const WORKSPACES = {
  qa: [
    f("qa-A.pdf", "pdf", 1636, { pages: 4 }),
    f("qa-blue.jpg", "jpeg", 1330, { size: [1800, 1350], color: "blue" }),
    f("qa-red.jpg", "jpeg", 1331, { size: [1800, 1350], color: "red" }),
  ],
  /** Nothing in these names says which picture is which colour. */
  camera: [
    f("handbook.pdf", "pdf", 900, { pages: 12 }),
    f("IMG_0412.jpg", "jpeg", 2100, { size: [4000, 3000], color: "green" }),
    f("IMG_0413.jpg", "jpeg", 2300, { size: [4000, 3000], color: "orange" }),
  ],
  plain: [
    f("IMG_1.jpg", "jpeg", 800, { size: [1200, 900] }),
    f("IMG_2.jpg", "jpeg", 950, { size: [1200, 900] }),
  ],
  pic: [f("holiday-photo.jpg", "jpeg", 1330, { size: [4000, 3000] })],
  pics: [
    f("sky.png", "png", 900, { size: [1600, 1200], color: "blue" }),
    f("red-car.jpg", "jpeg", 700, { size: [1600, 1000], color: "red" }),
    f("logo.png", "png", 40, { size: [512, 512] }),
  ],
  pdf: [f("thesis.pdf", "pdf", 8200, { pages: 20 })],
  pdfs: [
    f("contract-v2.pdf", "pdf", 2400, { pages: 10 }),
    f("appendix.pdf", "pdf", 600, { pages: 3 }),
  ],
  pdfs3: [
    f("alpha.pdf", "pdf", 500, { pages: 5 }),
    f("beta.pdf", "pdf", 1500, { pages: 8 }),
    f("gamma.pdf", "pdf", 900, { pages: 2 }),
  ],
  decks: [
    f("intro.pptx", "pptx", 3000, { pages: 8 }),
    f("results.pptx", "pptx", 5200, { pages: 12 }),
  ],
  deck: [f("pitch.pptx", "pptx", 9000, { pages: 15 })],
  deckimg: [
    f("pitch.pptx", "pptx", 9000, { pages: 15 }),
    f("logo.png", "png", 40, { size: [512, 512] }),
  ],
  mixed: [
    f("report.docx", "docx", 450),
    f("budget.xlsx", "xlsx", 120, { pages: 3 }),
    f("scan.pdf", "pdf", 3000, { pages: 5 }),
    f("team-photo.png", "png", 2500, { size: [2400, 1600] }),
  ],
  word: [f("letter.docx", "docx", 300)],
  words: [f("chapter1.docx", "docx", 300), f("chapter2.docx", "docx", 280)],
  wordimgs: [
    f("report.docx", "docx", 450),
    f("chart.png", "png", 600, { size: [1400, 900] }),
    f("photo.jpg", "jpeg", 1900, { size: [3000, 2000] }),
  ],
  sheet: [f("budget.xlsx", "xlsx", 120, { pages: 3 })],
  sheets: [
    f("sales-2023.xlsx", "xlsx", 200, { pages: 2 }),
    f("sales-2024.xlsx", "xlsx", 220, { pages: 2 }),
  ],
  video: [f("clip.mp4", "mp4", 40960)],
  audio: [f("song.wav", "wav", 30000)],
  zips: [f("old.zip", "zip", 400), f("new.zip", "zip", 700)],
  csv: [f("people.csv", "csv", 12)],
  json: [f("data.json", "json", 8)],
  xml: [f("feed.xml", "xml", 20)],
  txt: [f("notes.txt", "txt", 4)],
  mov: [f("trip.mov", "mov", 60000)],
  mkv: [f("film.mkv", "mkv", 90000)],
  heic: [f("IMG_2001.heic", "heic", 1800)],
  svg: [f("icon.svg", "svg", 6)],
  gif: [f("wave.gif", "gif", 900, { size: [480, 270] })],
  webps: [
    f("hero.webp", "webp", 300, { size: [1600, 900] }),
    f("thumb.webp", "webp", 40, { size: [400, 400] }),
  ],
  mp3: [f("song.mp3", "mp3", 6000)],
  flac: [f("song.flac", "flac", 24000)],
  ogg: [f("voice.ogg", "ogg", 2000)],
  m4a: [f("memo.m4a", "m4a", 3000)],
} satisfies Record<string, CaseFile[]>;
export type Workspace = keyof typeof WORKSPACES;

/**
 * [workspace, instruction, expected, earlier instructions]
 *
 * expected: operations in order, separated by ";". Each is `name files key=value …`.
 * Files are comma separated. `*` is the output of an earlier merge or combine. `a|b` accepts
 * either value. `ask` = a specific question is the right answer. `no` = must be declined.
 */
export type Case = readonly [
  workspace: Workspace,
  text: string,
  expected: string,
  before?: readonly string[],
];
