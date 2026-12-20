/** Development cases for the sentence shapes in src/core/language/reword.ts. */
import type { Case } from "./workspaces";

export const FOURTH: readonly Case[] = [
  // Questions and manner
  ["pdf", "How do I get this pdf under 1 mb?", "compress thesis.pdf kb=1024"],
  ["pdf", "is there a way to remove page 3", "remove thesis.pdf pages=3"],
  [
    "pdfs",
    "what's the easiest way to merge these",
    "merge contract-v2.pdf,appendix.pdf",
  ],
  [
    "pics",
    "bulk resize images to 800px wide",
    "resize sky.png,red-car.jpg,logo.png width=800",
  ],
  ["pdf", "how many pages does it have", "ask"],
  ["plain", "turn jpg into pdf for free", "convert IMG_1.jpg,IMG_2.jpg to=pdf"],
  // Parts that aren't wanted
  [
    "pdf",
    "pages 3 and 4 aren't needed anymore, delete them",
    "remove thesis.pdf pages=3,4",
  ],
  ["pdf", "The last page is not required", "remove thesis.pdf pages=20"],
  ["deck", "we don't need slide 6 anymore", "remove pitch.pptx pages=6"],
  ["pdf", "take the first page out", "remove thesis.pdf pages=1"],
  ["pic", "take the background off", "background holiday-photo.jpg"],
  ["pdf", "I don't need it to be perfect", "ask"],
  // What something should become
  ["deck", "this deck should be a pdf", "convert pitch.pptx to=pdf"],
  ["pics", "the logo needs to be a webp", "convert logo.png to=webp"],
  [
    "pdf",
    "page 9 and page 12 should switch places",
    "swap thesis.pdf a=9 b=12",
  ],
  ["deck", "Slides 4 and 5 need to swap positions", "swap pitch.pptx a=4 b=5"],
  [
    "pdf",
    "page 2 and page 3 should go to the end",
    "move thesis.pdf from=2-3 to=20",
  ],
  // Purpose
  [
    "pdf",
    "I need to email this, so make it smaller than 2 MB",
    "compress thesis.pdf kb=2048",
  ],
  [
    "pdf",
    "this has to be uploaded to the portal, make it smaller than 500 kb",
    "compress thesis.pdf kb=500",
  ],
  ["pdf", "I want to send this to my boss", "no"],
  ["pdf", "this has to go on page 3", "ask"],
  ["pic", "remove the metadata before I post it", "metadata holiday-photo.jpg"],
  // Limits and quality
  ["pdf", "it shouldn't be bigger than 3 mb", "compress thesis.pdf kb=3072"],
  ["pdf", "bring this down to 900 kb", "compress thesis.pdf kb=900"],
  [
    "pdf",
    "compress it, quality doesn't matter",
    "compress thesis.pdf level=strong",
  ],
  [
    "pic",
    "make it under 150kb, I don't want it to look pixelated",
    "compress holiday-photo.jpg kb=150",
  ],
  [
    "pic",
    "compress this without recompressing",
    "compress holiday-photo.jpg level=lossless",
  ],
  // Exceptions first
  [
    "pics",
    "Apart from the red car, convert everything to webp",
    "convert sky.png,logo.png to=webp",
  ],
  [
    "mixed",
    "other than the photo, compress everything",
    "compress report.docx,budget.xlsx,scan.pdf level=auto",
  ],
  // Order
  ["pdfs3", "merge them alphabetically", "merge alpha.pdf,beta.pdf,gamma.pdf"],
  [
    "pdfs",
    "combine the pdfs in order of file name",
    "merge appendix.pdf,contract-v2.pdf",
  ],
  ["pdf", "put the pages in reverse order", "reverse thesis.pdf"],
  [
    "pdf",
    "turn the pages around so that the last one comes first",
    "reverse thesis.pdf",
  ],
  // Contradictions
  ["pdf", "remove pages 2-4 and move page 3 to the end", "ask"],
  [
    "pdf",
    "remove page 2, then move page 2 to the end",
    "remove thesis.pdf pages=2 ; move thesis.pdf from=2 to=19",
  ],
  // Other shapes
  ["pdf", "make a new pdf with only pages 3-6", "keep thesis.pdf pages=3-6"],
  [
    "pdf",
    "from this pdf I just want the last page",
    "keep thesis.pdf pages=20",
  ],
  ["qa", "end the pdf with the red picture", "insert qa-red.jpg page=5"],
  [
    "pdf",
    "chop this into 4 equal parts",
    "split thesis.pdf mode=ranges pages=1-5,6-10,11-15,16-20",
  ],
  ["pic", "turn it a half turn", "rotate holiday-photo.jpg angle=180"],
  ["pic", "make it a square", "crop holiday-photo.jpg width=3000 height=3000"],
  [
    "word",
    "change Draft to Final everywhere",
    "replace letter.docx find=draft replace=final",
  ],
  ["word", "change it to pdf", "convert letter.docx to=pdf"],
  ["pdf", "word to pdf converter", "ask"],
  ["deckimg", "Put the logo in a zip", "zip logo.png"],
  // Typing slips
  ["pdf", "delette the lasst page", "remove thesis.pdf pages=20"],
  ["pdf", "comppress thsi pdf", "compress thesis.pdf level=auto"],
  ["pdfs", "mergge these togehter", "merge contract-v2.pdf,appendix.pdf"],
  // Formats as names of files
  ["flac", "turn flac into wav", "convert song.flac to=wav"],
  [
    "m4a",
    "Convert this m4a audio file to mp3 please",
    "convert memo.m4a to=mp3",
  ],
  ["ogg", "change my recording from ogg to wav", "convert voice.ogg to=wav"],
  ["mkv", "mkv to mp4", "convert film.mkv to=mp4"],
  [
    "mkv",
    "convert mkv videos to iphone compatible mp4",
    "convert film.mkv to=mp4",
  ],
  ["video", "make the video an avi", "no"],
  ["pics", "images in png to webp", "convert sky.png,logo.png to=webp"],
  ["plain", "jpeg to png", "convert IMG_1.jpg,IMG_2.jpg to=png"],
  [
    "mixed",
    "convert the ms office files to pdf",
    "convert report.docx,budget.xlsx to=pdf",
  ],
  ["sheet", "export as csv from excel", "convert budget.xlsx to=csv"],
  ["json", "transform this json into yaml", "convert data.json to=yaml"],
  // Nouns for the work
  ["pdfs", "merging of pdf files", "merge contract-v2.pdf,appendix.pdf"],
  ["pdf", "Compressing a pdf", "compress thesis.pdf level=auto"],
  [
    "pics",
    "batch converting images to webp",
    "convert sky.png,red-car.jpg,logo.png to=webp",
  ],
  ["pdf", "maximally compress the pdf", "compress thesis.pdf level=strong"],
  [
    "webps",
    "losslessly turn the webp images into png",
    "convert hero.webp,thumb.webp to=png",
  ],
  [
    "pdfs",
    "join the pdfs in the right order",
    "merge contract-v2.pdf,appendix.pdf",
  ],
  [
    "pdf",
    "delete pages 4 and 5 and stitch the rest back together",
    "remove thesis.pdf pages=4,5",
  ],
  [
    "word",
    "convert to pdf without losing the hyperlinks",
    "convert letter.docx to=pdf",
  ],
];
