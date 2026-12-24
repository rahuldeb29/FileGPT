/**
 * Development cases for src/core/language/clauses.ts and revise.ts: a remark followed by a
 * request, and corrections to the request before.
 */
import type { Case } from "./workspaces";

const small = ["compress it to 500 kb"];
const wide = ["resize it to 800 px wide"];
const both = ["remove page 2 and compress it to 500 kb"];

export const FIFTH: readonly Case[] = [
  // The remark says what the pronoun means.
  [
    "pdf",
    "this file is huge, get it under 3 mb",
    "compress thesis.pdf kb=3072",
  ],
  [
    "pdf",
    "the last 2 pages are blank, delete them",
    "remove thesis.pdf pages=19-20|19,20",
  ],
  [
    "pdf",
    "page 7 is upside down, fix it",
    "rotate thesis.pdf angle=180 pages=7",
  ],
  [
    "pdf",
    "rotate page 6 by 180 degrees",
    "rotate thesis.pdf angle=180 pages=6",
  ],
  ["pdf", "don't touch the size, just rotate page 4 left", "ask"],
  ["pdf", "don't split it, just delete page 9", "remove thesis.pdf pages=9"],
  // Where it is going isn't part of the request.
  [
    "pdf",
    "compress this to 900 kb for my visa application",
    "compress thesis.pdf kb=900",
  ],
  [
    "pic",
    "resize it to 600 wide for our school website",
    "resize holiday-photo.jpg width=600",
  ],
  // Unless it could be a part of the file.
  ["pdfs", "compress it for the appendix", "ask"],
  // Everyday words
  ["pdfs", "bro club these pdfs", "merge contract-v2.pdf,appendix.pdf"],
  ["pdf", "interchange page 3 and page 8", "swap thesis.pdf a=3 b=8"],
  ["pdf", "delete the cover page", "remove thesis.pdf pages=1"],
  [
    "sheets",
    "combine the two sales spreadsheets",
    "merge sales-2023.xlsx,sales-2024.xlsx",
  ],
  ["pics", "zip these, not the logo", "zip sky.png,red-car.jpg"],
  // Choosing, numbering and joining said in everyday words
  ["pdf", "just send me pages 2 to 6", "keep thesis.pdf pages=2-6"],
  ["pdf", "give me page 12 only", "keep thesis.pdf pages=12"],
  ["pdf", "send page 5 to the end", "move thesis.pdf from=5 to=20"],
  ["pdf", "remove pages 2, 5 n 8", "remove thesis.pdf pages=2,5,8"],
  ["pdf", "i want it under 700 kb", "compress thesis.pdf kb=700"],
  [
    "pdf",
    "shrink this file, gmail doesn't accept it",
    "compress thesis.pdf level=auto",
  ],
  [
    "pdf",
    "add SAMPLE on every page as watermark",
    "watermark thesis.pdf text=sample",
  ],
  ["pdf", "put a number on each page", "numbers thesis.pdf"],
  [
    "pdf",
    "create files of 4 pages each",
    "split thesis.pdf mode=every every=4",
  ],
  [
    "pdfs",
    "turn these into a single pdf",
    "merge contract-v2.pdf,appendix.pdf",
  ],
  ["pics", "png for everything", "convert red-car.jpg to=png"],
  [
    "mixed",
    "put the whole lot in a zip",
    "zip report.docx,budget.xlsx,scan.pdf,team-photo.png",
  ],
  [
    "pdf",
    "software that can rotate page 2 left",
    "rotate thesis.pdf angle=270 pages=2",
  ],
  // Corrections start from the files before the last request.
  ["pdf", "no, 800 kb", "compress thesis.pdf kb=800", small],
  ["pdf", "make it 700 instead", "compress thesis.pdf kb=700", small],
  ["pic", "too wide, make it 640", "resize holiday-photo.jpg width=640", wide],
  [
    "pdf",
    "sorry i meant page 9",
    "remove thesis.pdf pages=9",
    ["delete page 5"],
  ],
  [
    "pdf",
    "the other way",
    "rotate thesis.pdf angle=270 pages=3",
    ["rotate page 3 right"],
  ],
  [
    "pdf",
    "same for page 8",
    "rotate thesis.pdf angle=90 pages=8",
    ["rotate page 3 right"],
  ],
  [
    "pic",
    "png instead",
    "convert holiday-photo.jpg to=png",
    ["convert it to webp"],
  ],
  [
    "pics",
    "but not the logo",
    "convert sky.png,red-car.jpg to=webp",
    ["convert all images to webp"],
  ],
  // Undoing one part keeps the others.
  ["pdf", "undo the compression", "remove thesis.pdf pages=2", both],
  ["pdf", "undo only the deletion", "compress thesis.pdf kb=500", both],
  ["pdf", "undo the compression", "undo", small],
  ["pdf", "undo the watermark", "ask", small],
  ["pdf", "bring that page back", "undo", ["delete page 5"]],
  // A new request after another one is not a correction.
  ["pdf", "remove page 3", "remove thesis.pdf pages=3", small],
  [
    "pdf",
    "compress it to 300 kb",
    "compress thesis.pdf kb=300",
    ["delete page 5"],
  ],
];
