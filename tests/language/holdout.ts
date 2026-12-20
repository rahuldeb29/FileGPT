/**
 * Frozen holdout. Written before the interpreter existed and never used while tuning it.
 * Do not edit to make a change pass: add new cases to cases.ts instead. The hash of this file
 * is checked by tests/unit/language.test.ts.
 */
import type { Case } from "./workspaces";

export const HOLDOUT: readonly Case[] = [
  // Placement into a PDF
  [
    "qa",
    "Please add qa-red.jpg right after page 3.",
    "insert qa-red.jpg after=3",
  ],
  [
    "qa",
    "stick the red pic at the very end of the pdf",
    "insert qa-red.jpg page=5",
  ],
  [
    "qa",
    "I'd like the blue photo to be the first page.",
    "insert qa-blue.jpg page=1",
  ],
  [
    "qa",
    "insert the second image as page 3, then the first one as page 1",
    "insert qa-red.jpg page=3 ; insert qa-blue.jpg page=1",
  ],
  [
    "qa",
    "Place qa-blue.jpg on page 2 in the top right corner",
    "place qa-blue.jpg page=2 anchor=top-right",
  ],
  [
    "qa",
    "use qa-red.jpg as the cover page and shrink the result to 900kb",
    "insert qa-red.jpg page=1 ; compress qa-A.pdf kb=900",
  ],
  [
    "qa",
    "put blue before page 2 and red before page 4",
    "insert qa-blue.jpg before=2 ; insert qa-red.jpg before=4",
  ],
  [
    "camera",
    "Add the green picture before the last page",
    "insert IMG_0412.jpg before=12",
  ],
  [
    "camera",
    "make the orange one page 4 of the handbook",
    "insert IMG_0413.jpg page=4",
  ],
  [
    "qa",
    "insert qa_blue as the 2nd page & get the file below 1 MB",
    "insert qa-blue.jpg page=2 ; compress qa-A.pdf kb=1024",
  ],

  // Size limits
  ["pic", "i need this under 200kb", "compress holiday-photo.jpg kb=200"],
  [
    "pic",
    "Can you get the photo down to half a meg without it looking terrible?",
    "compress holiday-photo.jpg kb=512",
  ],
  [
    "pic",
    "compres the pitcure to 150 kb plz",
    "compress holiday-photo.jpg kb=150",
  ],
  [
    "pdf",
    "My upload limit is 2 MB, please shrink the thesis to fit",
    "compress thesis.pdf kb=2048",
  ],
  ["pdf", "reduce this pdf by half", "compress thesis.pdf kb=4100"],
  ["pdf", "squeeze it as small as you can", "compress thesis.pdf level=strong"],
  [
    "pdf",
    "lighten the file a bit but the text has to stay selectable",
    "compress thesis.pdf level=light|auto",
  ],
  ["pdfs", "Compress only the appendix", "compress appendix.pdf level=auto"],
  [
    "pdfs",
    "make the bigger pdf less than 1mb",
    "compress contract-v2.pdf kb=1024",
  ],
  [
    "pdfs3",
    "compress every pdf except beta",
    "compress alpha.pdf,gamma.pdf level=auto",
  ],
  [
    "video",
    "shrink the clip to at most 10 megabytes",
    "compress clip.mp4 kb=10240",
  ],
  [
    "pics",
    "Each image should be no larger than 100 KB",
    "compress sky.png,red-car.jpg,logo.png kb=100",
  ],

  // Conversion
  ["pics", "turn sky.png into a jpg", "convert sky.png to=jpeg"],
  [
    "pics",
    "save all of these as webp",
    "convert sky.png,red-car.jpg,logo.png to=webp",
  ],
  [
    "pics",
    "convert everything but the logo to webp",
    "convert sky.png,red-car.jpg to=webp",
  ],
  [
    "pics",
    "I want one PDF with all the pictures",
    "convert sky.png,red-car.jpg,logo.png to=pdf",
  ],
  ["word", "letter to pdf", "convert letter.docx to=pdf"],
  [
    "pdf",
    "Give me an editable Word version of this",
    "convert thesis.pdf to=docx",
  ],
  ["pdf", "export each page as a png", "convert thesis.pdf to=png"],
  ["sheet", "I need the budget as csv", "convert budget.xlsx to=csv"],
  ["csv", "make an excel file out of people.csv", "convert people.csv to=xlsx"],
  ["json", "json to yaml please", "convert data.json to=yaml"],
  ["audio", "convert song to mp3", "convert song.wav to=mp3"],
  ["video", "change the video to webm", "convert clip.mp4 to=webm"],
  ["deck", "Make a PDF of the presentation", "convert pitch.pptx to=pdf"],
  ["mixed", "Turn the spreadsheet into a PDF", "convert budget.xlsx to=pdf"],
  ["mixed", "pull the text out of the word file", "convert report.docx to=txt"],

  // Image edits
  ["pic", "resize to 1200 px wide", "resize holiday-photo.jpg width=1200"],
  [
    "pic",
    "scale this photo down to 25%",
    "resize holiday-photo.jpg width=1000",
  ],
  ["pic", "make it 600 pixels tall", "resize holiday-photo.jpg height=600"],
  ["pic", "turn the picture upside down", "rotate holiday-photo.jpg angle=180"],
  [
    "pic",
    "rotate it a quarter turn to the left",
    "rotate holiday-photo.jpg angle=270",
  ],
  ["pic", "mirror the photo", "flip holiday-photo.jpg axis=horizontal"],
  ["pic", "crop it square", "crop holiday-photo.jpg width=3000 height=3000"],
  ["pic", "strip the exif data", "metadata holiday-photo.jpg"],
  ["pics", "Cut out the background of the car photo", "background red-car.jpg"],
  [
    "pics",
    "remove the background from the logo, make it 256px wide and export as webp",
    "background logo.png ; resize logo.png width=256 ; convert logo.png to=webp",
  ],

  // Pages of one PDF
  ["pdf", "delete the last three pages", "remove thesis.pdf pages=18-20"],
  ["pdf", "Get rid of page 7 and page 9", "remove thesis.pdf pages=7,9"],
  ["pdf", "only keep pages 5 to 8", "keep thesis.pdf pages=5-8"],
  ["pdf", "I just need the first page", "keep thesis.pdf pages=1"],
  ["pdf", "move page twelve to the front", "move thesis.pdf from=12 to=1"],
  ["pdf", "Swap page 2 with page 3", "swap thesis.pdf a=2 b=3"],
  ["pdf", "rotate pages 3-5 clockwise", "rotate thesis.pdf angle=90 pages=3-5"],
  ["pdf", "split it into separate pages", "split thesis.pdf mode=each"],
  ["pdf", "break this up every 5 pages", "split thesis.pdf mode=every every=5"],
  ["pdf", "Stamp DRAFT across every page", "watermark thesis.pdf text=draft"],
  ["pdf", "number the pages", "numbers thesis.pdf"],
  [
    "pdf",
    "lock it with the password 'tulip42'",
    "protect thesis.pdf password=tulip42",
  ],
  ["mixed", "make the scan searchable", "ocr scan.pdf"],
  ["pdf", "put the pages in reverse", "reverse thesis.pdf"],

  // Several documents
  ["pdfs", "join the two pdfs", "merge contract-v2.pdf,appendix.pdf"],
  [
    "pdfs",
    "Combine them, appendix first",
    "merge appendix.pdf,contract-v2.pdf",
  ],
  [
    "pdfs",
    "merge both files and drop the last page of the contract",
    "merge contract-v2.pdf,appendix.pdf ; remove contract-v2.pdf pages=10",
  ],
  [
    "pdfs",
    "Merge these, then protect the result with password 'abc123'",
    "merge contract-v2.pdf,appendix.pdf ; protect * password=abc123",
  ],
  ["pdfs3", "merge alpha and gamma", "merge alpha.pdf,gamma.pdf"],
  [
    "decks",
    "stitch the decks together and delete slide 2",
    "merge intro.pptx,results.pptx ; remove * pages=2",
  ],
  [
    "decks",
    "Take slide 5 of results.pptx and make it slide 2",
    "move results.pptx from=5 to=2",
  ],
  [
    "words",
    "put both chapters in one document",
    "merge chapter1.docx,chapter2.docx",
  ],
  [
    "sheets",
    "combine the two workbooks into one",
    "merge sales-2023.xlsx,sales-2024.xlsx",
  ],
  [
    "sheets",
    "stack all the rows from both workbooks on a single sheet",
    "consolidate sales-2023.xlsx,sales-2024.xlsx",
  ],
  [
    "mixed",
    "combine everything into a single pdf",
    "convert report.docx,budget.xlsx,scan.pdf,team-photo.png to=pdf ; merge *",
  ],
  ["zips", "extract the new zip", "unzip new.zip"],
  ["zips", "merge the archives", "merge old.zip,new.zip"],
  [
    "mixed",
    "zip everything up",
    "zip report.docx,budget.xlsx,scan.pdf,team-photo.png",
  ],
  ["deckimg", "add the logo to slide 4", "place logo.png page=4"],
  [
    "deck",
    "remove slides 10 through 12 and the last one",
    "remove pitch.pptx pages=10-12,15",
  ],
  [
    "word",
    "replace 'Acme Ltd' with 'Globex' everywhere",
    "replace letter.docx find=acme~ltd replace=globex",
  ],
  [
    "word",
    "clean the hidden metadata from this document",
    "metadata letter.docx",
  ],

  // Exclusions, negatives and constraints
  [
    "wordimgs",
    "compress the pictures but leave the word file alone",
    "compress chart.png,photo.jpg level=auto",
  ],
  [
    "wordimgs",
    "Don't touch report.docx. Convert the rest to webp.",
    "convert chart.png,photo.jpg to=webp",
  ],
  [
    "pdf",
    "remove everything except pages 1 and 2",
    "keep thesis.pdf pages=1-2",
  ],
  [
    "pdf",
    "compress to 3mb, keep all the links and bookmarks working",
    "compress thesis.pdf kb=3072",
  ],
  [
    "pic",
    "don't ruin the quality, just make it smaller",
    "compress holiday-photo.jpg level=light",
  ],
  [
    "pics",
    "resize the images to 800 wide and keep the aspect ratio",
    "resize sky.png,red-car.jpg,logo.png width=800",
  ],
  [
    "pdfs",
    "rotate all pages of the appendix by 180 but don't change the contract",
    "rotate appendix.pdf angle=180",
  ],

  // Follow-ups
  [
    "qa",
    "no, put it on the last page instead",
    "move-image qa-blue.jpg page=5",
    ["insert the blue image as page 2"],
  ],
  ["pdf", "go back", "undo", ["delete page 3"]],
  [
    "pdf",
    "now only the first two pages",
    "keep thesis.pdf pages=1-2",
    ["compress it to 4mb"],
  ],
  [
    "pdf",
    "and turn that into a word doc",
    "convert thesis.pdf to=docx",
    ["keep pages 1-4"],
  ],
  [
    "pdfs",
    "same for the appendix",
    "compress appendix.pdf kb=500",
    ["compress the contract to 500kb"],
  ],
  [
    "pic",
    "even smaller please",
    "compress holiday-photo.jpg kb=210",
    ["make it under 300kb"],
  ],
  [
    "pics",
    "now do that to the logo as well",
    "convert logo.png to=webp",
    ["convert sky.png to webp"],
  ],
  ["pdf", "redo that", "redo", ["delete page 3", "undo"]],

  // Must ask, or must decline
  ["plain", "make the blue one smaller", "ask"],
  ["pdfs3", "rotate the document", "ask"],
  ["pdf", "delete some pages", "ask"],
  ["pdf", "merge this", "ask"],
  ["qa", "insert the picture as page 2", "ask"],
  ["pdf", "delete page 45", "ask"],
  ["pdf", "translate this into French", "no"],
  ["pic", "make the sky more dramatic", "no"],
  ["pdf", "email it to my boss", "no"],
  ["video", "trim the first ten seconds", "no"],
  ["pdf", "summarize the second chapter", "no"],
  ["word", "fix the grammar in my letter", "no"],
  ["pic", "compress it to 100kb and then post it on instagram", "no"],
  ["pdf", "convert this to mp3", "no"],
];
