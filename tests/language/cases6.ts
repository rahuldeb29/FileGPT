/**
 * Development cases for the sixth round: missing punctuation, limits set by another service,
 * relative moves and short corrections. Worded differently from the frozen `unseen6.json`.
 * The "ask" cases matter as much as the others: they are near misses that must not run.
 */
import type { Case } from "./workspaces";

const small = ["compress it to 500 kb"];
const gone = ["delete page 7"];

export const SIXTH: readonly Case[] = [
  // The comma between the remark and the request is missing.
  ["pdf", "page 6 is blank delete it", "remove thesis.pdf pages=6"],
  ["pdf", "pages 2 and 9 are mixed up swap them", "swap thesis.pdf a=2 b=9"],
  [
    "pic",
    "its tilted, rotate it clockwise",
    "rotate holiday-photo.jpg angle=90",
  ],
  [
    "pdf",
    "shrink this its way too large for the form, max 1mb",
    "compress thesis.pdf kb=1024",
  ],
  // What someone says not to do is never a request.
  ["pdf", "page 6 is fine don't delete it", "ask"],
  ["pdf", "page 6 is important never remove it", "ask"],
  // Limits by any other name.
  ["pdf", "reduce this upto 900 kb", "compress thesis.pdf kb=900"],
  [
    "video",
    "gmail accepts max 25 mb, compress this video",
    "compress clip.mp4 kb=25600",
  ],
  [
    "pdf",
    "the college portal takes only 2 mb so shrink the pdf",
    "compress thesis.pdf kb=2048",
  ],
  // Wanting a format.
  ["pic", "want this in webp", "convert holiday-photo.jpg to=webp"],
  ["word", "need pdf of this doc", "convert letter.docx to=pdf"],
  // Pictures that already are PNG stay as they are.
  ["pics", "make all these photos png", "convert red-car.jpg to=png"],
  // Lists without commas.
  ["pdf", "delete pages 3 8 and 11", "remove thesis.pdf pages=3,8,11"],
  ["pdf", "extract pages 2 4 6", "keep thesis.pdf pages=2,4,6"],
  // Positions as sentences.
  ["deck", "slide 9 should be the first slide", "move pitch.pptx from=9 to=1"],
  ["pdf", "page 12 should be page 2", "move thesis.pdf from=12 to=2"],
  ["pdf", "move page 5 to before page 2", "move thesis.pdf from=5 to=2"],
  ["pdf", "move page 5 two pages forward", "move thesis.pdf from=5 to=7"],
  ["pdf", "move page 5 back by 3 pages", "move thesis.pdf from=5 to=2"],
  ["pdf", "move page 2 back by 3 pages", "ask"],
  // Joining.
  [
    "pdfs",
    "combine both, the contract should be last",
    "merge appendix.pdf,contract-v2.pdf",
  ],
  [
    "pdfs3",
    "make one pdf out of these three",
    "merge alpha.pdf,beta.pdf,gamma.pdf",
  ],
  ["pdfs3", "merge these and skip gamma", "merge alpha.pdf,beta.pdf"],
  // Small words with a job.
  ["pdf", "put page nos on this", "numbers thesis.pdf"],
  ["pdf", "delete page no 4", "remove thesis.pdf pages=4"],
  [
    "pdf",
    "stamp CONFIDENTIAL across all pages",
    "watermark thesis.pdf text=confidential",
  ],
  ["pdf", "write the logo across every page", "ask"],
  ["pdf", "lock this with pin 90210", "protect thesis.pdf password=90210"],
  ["pdf", "lock it with password", "ask"],
  [
    "pdf",
    "delete pages 1 to 5 and convert what's left to word",
    "remove thesis.pdf pages=1-5 ; convert thesis.pdf to=docx",
  ],
  // Search phrases and calls for help.
  ["pic", "image size reduce to 40 kb", "compress holiday-photo.jpg kb=40"],
  ["pdf", "compress this pdf to 300 kb online", "compress thesis.pdf kb=300"],
  ["pdf", "this file is too big to upload", "compress thesis.pdf level=auto"],
  // The only picture in the document, moved by a distance.
  [
    "camera",
    "shift the image two pages back",
    "move-image IMG_0413.jpg page=4",
    ["insert IMG_0413.jpg as page 6"],
  ],
  // Corrections.
  ["pdf", "a bit smaller, 300", "compress thesis.pdf kb=300", small],
  ["pdf", "wrong page, 9", "remove thesis.pdf pages=9", gone],
  ["pdf", "oops wrong page i meant page 9", "remove thesis.pdf pages=9", gone],
];
