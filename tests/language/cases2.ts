/**
 * Second development batch, written after the first one passed and before it was ever run.
 * Its first score is recorded in TOOL_STATUS.md; later scores only show that fixes held.
 */
import type { Case } from "./workspaces";

export const MORE: readonly Case[] = [
  // Placement and insertion.
  [
    "qa",
    "I'd like the blue photo to be page 2 and the red photo to be page 5",
    "insert qa-blue.jpg page=2 ; insert qa-red.jpg page=5",
  ],
  ["qa", "Open the PDF with the red image, i.e. make it the first page", "ask"],
  ["qa", "Stick qa-blue.jpg in as the third page", "insert qa-blue.jpg page=3"],
  [
    "qa",
    "make qa-red.jpg the last page of the pdf",
    "insert qa-red.jpg page=5",
  ],
  [
    "qa",
    "The blue image should go on page 1, top right",
    "place qa-blue.jpg page=1 anchor=top-right",
  ],
  [
    "qa",
    "Can you pop the red picture in after the first page?",
    "insert qa-red.jpg after=1",
  ],
  [
    "qa",
    "add qa-blue.jpg to the PDF as a new page at the start",
    "insert qa-blue.jpg page=1",
  ],
  [
    "qa",
    "Insert both pictures at the beginning of the PDF",
    "insert qa-blue.jpg page=1 ; insert qa-red.jpg page=2",
  ],
  [
    "qa",
    "Insert qa-blue.jpg as page 2, qa-red.jpg as page 5 and then shrink it all to 700kb max",
    "insert qa-blue.jpg page=2 ; insert qa-red.jpg page=5 ; compress qa-A.pdf kb=700",
  ],
  [
    "camera",
    "The green one goes before page 4",
    "insert IMG_0412.jpg before=4",
  ],
  [
    "camera",
    "Put IMG_0413 on the last page, bottom left",
    "place IMG_0413.jpg page=12 anchor=bottom-left",
  ],
  ["deckimg", "Insert the logo on the second slide", "place logo.png page=2"],

  // Compression.
  [
    "pdf",
    "Please get this document down to 800 KB, I have to upload it to a portal",
    "compress thesis.pdf kb=800",
  ],
  ["pdf", "It has to be smaller than 2MB", "compress thesis.pdf kb=2048"],
  ["pdf", "Email limit is 5 MB, make it fit", "compress thesis.pdf kb=5120"],
  ["pdf", "Optimize this PDF", "compress thesis.pdf level=auto"],
  ["pdf", "Make this PDF lighter", "compress thesis.pdf level=auto"],
  [
    "pdf",
    "Lower the file size to 1 MB but keep the images clear",
    "compress thesis.pdf kb=1024",
  ],
  ["pdf", "max 600kb", "compress thesis.pdf kb=600"],
  ["pdf", "600 KB", "compress thesis.pdf kb=600"],
  ["pdf", "compress to <1MB", "compress thesis.pdf kb=1024"],
  ["pdf", "bring the size down to 750 kb", "compress thesis.pdf kb=750"],
  ["pdf", "Can this PDF be under 3 MB?", "compress thesis.pdf kb=3072"],
  [
    "pdf",
    "Compress this with minimal quality loss",
    "compress thesis.pdf level=light|lossless",
  ],
  ["pdf", "Squash this pdf hard", "compress thesis.pdf level=strong"],
  [
    "pic",
    "Shrink the photo, but don't ruin the quality, to under 350 KB",
    "compress holiday-photo.jpg kb=350",
  ],
  [
    "pic",
    "under 200 KB please, still sharp",
    "compress holiday-photo.jpg kb=200",
  ],
  ["pic", "this photo is too heavy", "compress holiday-photo.jpg level=auto"],
  [
    "pics",
    "Every picture needs to be under 90 KB",
    "compress sky.png,red-car.jpg,logo.png kb=90",
  ],
  [
    "pics",
    "Squeeze sky.png and logo.png to 40 KB each",
    "compress sky.png,logo.png kb=40",
  ],
  [
    "pdfs",
    "Shrink only the appendix to 100 KB",
    "compress appendix.pdf kb=100",
  ],
  [
    "pdfs",
    "Compress the smaller file to 150kb",
    "compress appendix.pdf kb=150",
  ],
  ["mixed", "Compress the scan below 1 MB", "compress scan.pdf kb=1024"],
  ["sheet", "make the workbook smaller", "compress budget.xlsx level=auto"],

  // Conversion.
  ["pdf", "Can I get this in Word format?", "convert thesis.pdf to=docx"],
  ["pdf", "PDF to Word", "convert thesis.pdf to=docx"],
  ["pdf", "turn page 1 into a png", "convert thesis.pdf to=png pages=1"],
  ["pdf", "Give me every page as a separate JPG", "convert thesis.pdf to=jpeg"],
  ["pdf", "Export the PDF as plain text", "convert thesis.pdf to=txt"],
  [
    "pics",
    "Change logo.png to jpg and make it 400 px wide",
    "convert logo.png to=jpeg ; resize logo.png width=400",
  ],
  [
    "pics",
    "Combine the images into a single PDF",
    "convert sky.png,red-car.jpg,logo.png to=pdf",
  ],
  [
    "pics",
    "webp versions of all images please",
    "convert sky.png,red-car.jpg,logo.png to=webp",
  ],
  ["word", "I need a PDF of this letter", "convert letter.docx to=pdf"],
  [
    "word",
    'Save as PDF, then password protect it with "abc123"',
    "convert letter.docx to=pdf ; protect letter.docx password=abc123",
  ],
  ["mixed", "Make a PDF out of the Excel file", "convert budget.xlsx to=pdf"],
  [
    "mixed",
    "convert report.docx and budget.xlsx to pdf",
    "convert report.docx,budget.xlsx to=pdf",
  ],
  ["csv", "open this in excel format", "convert people.csv to=xlsx"],
  ["csv", "csv to excel", "convert people.csv to=xlsx"],
  ["json", "Convert the JSON into a CSV", "convert data.json to=csv"],
  ["video", "Extract the audio from the video as mp3", "no"],
  ["video", "turn the clip into an mp3", "no"],
  [
    "words",
    "convert both word documents to pdf and combine them",
    "convert chapter1.docx,chapter2.docx to=pdf ; merge chapter1.docx,chapter2.docx",
  ],

  // Merging.
  ["pdfs3", "Merge all three PDFs", "merge alpha.pdf,beta.pdf,gamma.pdf"],
  ["pdfs3", "Put gamma before alpha and merge them all", "ask"],
  [
    "pdfs3",
    "Merge all the PDFs with gamma first",
    "merge gamma.pdf,alpha.pdf,beta.pdf",
  ],
  ["pdfs3", "combine beta with alpha", "merge beta.pdf,alpha.pdf"],
  [
    "pdfs",
    "Add the appendix to the end of the contract",
    "merge contract-v2.pdf,appendix.pdf",
  ],
  [
    "pdfs",
    "Merge both, then add page numbers",
    "merge contract-v2.pdf,appendix.pdf ; numbers *",
  ],
  [
    "pdfs",
    "Glue these two files together",
    "merge contract-v2.pdf,appendix.pdf",
  ],
  [
    "decks",
    "Make one presentation out of these two",
    "merge intro.pptx,results.pptx",
  ],
  [
    "decks",
    "Merge the decks and delete the last slide",
    "merge intro.pptx,results.pptx ; remove * pages=20",
  ],
  [
    "mixed",
    "Merge the Word file and the scan into one PDF",
    "convert report.docx to=pdf ; merge report.docx,scan.pdf",
  ],

  // Pages.
  ["pdf", "I don't need page 6, remove it", "remove thesis.pdf pages=6"],
  ["pdf", "Take out page 6", "remove thesis.pdf pages=6"],
  ["pdf", "remove page 1 and the last page", "remove thesis.pdf pages=1,20"],
  ["pdf", "Remove pages 3-5 and 12", "remove thesis.pdf pages=3-5,12"],
  ["pdf", "Delete every page after the tenth", "remove thesis.pdf pages=11-20"],
  [
    "pdf",
    "Remove the odd pages",
    "remove thesis.pdf pages=1,3,5,7,9,11,13,15,17,19",
  ],
  ["pdf", "I only want pages 5 to 9", "keep thesis.pdf pages=5-9"],
  ["pdf", "Just the first page please", "keep thesis.pdf pages=1"],
  ["pdf", "Save pages 1, 3 and 5 as a new PDF", "keep thesis.pdf pages=1,3,5"],
  [
    "pdf",
    "Trim the document to the first 8 pages",
    "keep thesis.pdf pages=1-8",
  ],
  ["pdf", "Bring page 9 to the front", "move thesis.pdf from=9 to=1"],
  ["pdf", "page 4 should be the second page", "move thesis.pdf from=4 to=2"],
  [
    "pdf",
    "Move page 10 to the end and delete page 1",
    "move thesis.pdf from=10 to=20 ; remove thesis.pdf pages=1",
  ],
  ["pdf", "flip the order of the pages", "reverse thesis.pdf"],
  [
    "pdf",
    "Page 3 is sideways, rotate it to the right",
    "rotate thesis.pdf angle=90 pages=3",
  ],
  ["pdf", "rotate pages 2 and 4 left", "rotate thesis.pdf angle=270 pages=2,4"],
  [
    "pdf",
    "Put an empty page before page 2",
    "blank thesis.pdf count=1 after=1",
  ],
  [
    "deck",
    "Remove the first slide and the last slide",
    "remove pitch.pptx pages=1,15",
  ],
  [
    "deck",
    "Duplicate slide 3 and put it at the end",
    "copy pitch.pptx from=3 to=16",
  ],
  ["deck", "reorder: move slide 5 to the top", "ask"],

  // Split, zip, pictures, tools.
  [
    "pdf",
    "Break this into separate one-page PDFs",
    "split thesis.pdf mode=each",
  ],
  [
    "pdf",
    "cut the pdf in half",
    "split thesis.pdf mode=ranges pages=1-10,11-20",
  ],
  [
    "pdf",
    "Split it into files of 4 pages",
    "split thesis.pdf mode=every every=4",
  ],
  ["pics", "Pack the images into a zip", "zip sky.png,red-car.jpg,logo.png"],
  ["pic", "scale down to 1024px width", "resize holiday-photo.jpg width=1024"],
  ["pic", "Make it half the size", "ask"],
  [
    "pic",
    "resize to 1920 x 1080 and save as webp",
    "resize holiday-photo.jpg width=1920 height=1080 ; convert holiday-photo.jpg to=webp",
  ],
  ["pic", "cut out the background", "background holiday-photo.jpg"],
  [
    "pic",
    "Get rid of the background and make it a PNG",
    "background holiday-photo.jpg ; convert holiday-photo.jpg to=png",
  ],
  ["pic", "strip location data from my photo", "metadata holiday-photo.jpg"],
  [
    "pic",
    "turn it 90 degrees counterclockwise",
    "rotate holiday-photo.jpg angle=270",
  ],
  ["pic", "crop it to 1:1", "crop holiday-photo.jpg width=3000 height=3000"],
  ["pdf", "Put page numbers on this PDF", "numbers thesis.pdf"],
  [
    "pdf",
    'Stamp it with "CONFIDENTIAL"',
    "watermark thesis.pdf text=confidential",
  ],
  [
    "pdf",
    "Lock the PDF with password 'river-7'",
    "protect thesis.pdf password=river-7",
  ],
  [
    "word",
    'swap the word "cat" for "dog"',
    "replace letter.docx find=cat replace=dog",
  ],

  // Follow-ups.
  [
    "pdf",
    "that's still too big",
    "compress thesis.pdf kb=700",
    ["Compress this PDF under 1000 KB"],
  ],
  ["pdf", "no, go back", "undo", ["Remove page 3"]],
  [
    "pdf",
    "also delete the new last page",
    "remove thesis.pdf pages=19",
    ["Remove page 3"],
  ],
  [
    "qa",
    "move it to page 3 instead",
    "move-image qa-blue.jpg page=3",
    ["Insert qa-blue.jpg as page 2"],
  ],
  [
    "qa",
    "remove that image again",
    "delete-image qa-blue.jpg",
    ["Insert qa-blue.jpg as page 2"],
  ],
  [
    "qa",
    "make the final version less than 500 KB",
    "compress qa-A.pdf kb=500",
    ["Insert qa-blue.jpg as page 2"],
  ],
  [
    "pics",
    "do the same for the logo",
    "convert logo.png to=webp",
    ["Convert sky.png to webp"],
  ],
  [
    "pdfs",
    "split it after page 4",
    "split * mode=ranges pages=1-4,5-13",
    ["Merge these PDFs"],
  ],

  // Not possible or unclear.
  ["pdf", "Who wrote this document?", "no"],
  ["pdf", "Make it better", "no"],
  ["pic", "Remove the person on the left", "no"],
  ["pic", "upscale this to 4k", "no"],
  ["pdf", "Sign the PDF", "no"],
  ["pdf", "don't compress it", "no"],
  ["pdfs", "Delete contract-v2.pdf", "no"],
  ["word", "fix the grammar in this letter", "no"],
  ["pdf", "Compress to 500", "ask"],
];
