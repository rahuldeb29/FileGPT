"""Make the PDFs that scripts/bench-pdf.ts compresses, the way common producers write them.

    python scripts/pdf-bench-fixtures.py <folder>

Every file is built from text written here and from pictures already in this repository, so the
same input gives the same document. PyMuPDF renders the pages that stand for scans.
"""
from pathlib import Path
import io
import sys
import zlib

import numpy as np
from PIL import Image, ImageFilter

sys.path.insert(0, str(Path(".model-cache/bench-libs").resolve()))
import pymupdf

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(20261224)

PARAGRAPHS = [
    "The committee met on 14 March to review the applications received for the post of junior "
    "engineer. Of the 312 candidates, 47 were invited to the written test and 18 were called for "
    "interview. Travel receipts must reach the accounts office before the end of the month.",
    "Applicants should attach a photocopy of the degree certificate, the category certificate "
    "where it applies, and one photograph taken within the last three months. Forms without a "
    "signature are not considered. The fee is 250 rupees and cannot be refunded.",
    "Table 3 lists the readings taken at stations 4 to 11. The mean discharge was 18.6 cubic "
    "metres per second, about 7% lower than last year, and the silt load fell from 0.42 to 0.37 "
    "grams per litre. Station 9 was closed between 2 and 6 June for repairs.",
    "Keep the original safe. A copy signed by a gazetted officer is accepted for verification, "
    "but the original must be shown at the time of joining. Changes of address have to be sent in "
    "writing to the registrar, quoting reference number AGT/2026/1187.",
]
CSS = (
    "body{font-family:serif;font-size:11pt;line-height:1.35} h1{font-size:17pt} "
    "td{border:0.6pt solid #444;padding:2pt 5pt;font-size:9.5pt}"
)


def html(n):
    rows = "".join(
        f"<tr><td>{4 + i}</td><td>{18.6 + i * 0.37:.2f}</td><td>{0.42 - i * 0.013:.3f}</td>"
        f"<td>AGT/{1180 + i * 7}</td></tr>"
        for i in range(8)
    )
    body = "".join(f"<p>{PARAGRAPHS[(n + i) % 4]}</p>" for i in range(5))
    return (
        f"<h1>Report of the selection committee, part {n + 1}</h1>{body}"
        f"<table>{rows}</table><p>{PARAGRAPHS[n % 4]}</p>"
    )


def text_page(n, dpi, size=(595, 842)):
    doc = pymupdf.open()
    page = doc.new_page(width=size[0], height=size[1])
    page.insert_htmlbox(pymupdf.Rect(56, 50, size[0] - 56, size[1] - 50), html(n), css=CSS)
    pix = page.get_pixmap(dpi=dpi)
    return np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, 3).copy()


def scanned(pixels, noise=3.0, tint=(250, 247, 238)):
    """Paper colour, uneven light, a little blur and sensor noise."""
    h, w, _ = pixels.shape
    paper = pixels.astype(np.float32) / 255 * np.array(tint, np.float32)
    light = 1 - 0.05 * np.linspace(0, 1, w)[None, :, None] - 0.03 * np.linspace(0, 1, h)[:, None, None]
    flat = Image.fromarray(np.clip(paper * light, 0, 255).astype(np.uint8))
    soft = np.asarray(flat.filter(ImageFilter.GaussianBlur(0.7)))
    grain = rng.normal(0, noise, (h, w, 1)).astype(np.float32)
    return np.clip(soft + grain, 0, 255).astype(np.uint8)


def jpeg(pixels, quality):
    buffer = io.BytesIO()
    Image.fromarray(pixels).save(buffer, "JPEG", quality=quality)
    return buffer.getvalue()


def add_flate(doc, page, rect, pixels, bits=8):
    """A picture kept as deflated samples without a row filter, as browsers and scanners write it."""
    h, w = pixels.shape[:2]
    data = np.packbits(pixels > 127, axis=1).tobytes() if bits == 1 else pixels.tobytes()
    space = "/DeviceGray" if pixels.ndim == 2 else "/DeviceRGB"
    image = doc.get_new_xref()
    doc.update_object(
        image,
        f"<</Type/XObject/Subtype/Image/Width {w}/Height {h}/BitsPerComponent {bits}/ColorSpace {space}>>",
    )
    doc.update_stream(image, zlib.compress(data, 6), new=True, compress=False)
    doc.xref_set_key(image, "Filter", "/FlateDecode")
    # A page without resources of its own needs the dictionary before a name can be added to it.
    if doc.xref_get_key(page.xref, "Resources")[0] == "null":
        doc.xref_set_key(page.xref, "Resources", "<<>>")
    kind, value = doc.xref_get_key(page.xref, "Resources")
    owner, prefix = (int(value.split()[0]), "") if kind == "xref" else (page.xref, "Resources/")
    if doc.xref_get_key(owner, prefix + "XObject")[0] == "null":
        doc.xref_set_key(owner, prefix + "XObject", "<<>>")
    doc.xref_set_key(owner, f"{prefix}XObject/Bench{image}", f"{image} 0 R")
    x0, y0, x1, y1 = rect
    draw = f"\nq {x1 - x0:.3f} 0 0 {y1 - y0:.3f} {x0:.3f} {page.rect.height - y1:.3f} cm /Bench{image} Do Q\n"
    content = doc.get_new_xref()
    doc.update_object(content, "<<>>")
    doc.update_stream(content, draw.encode(), new=True)
    parts = [f"{x} 0 R" for x in page.get_contents()] + [f"{content} 0 R"]
    doc.xref_set_key(page.xref, "Contents", "[" + " ".join(parts) + "]")


def save(doc, name):
    doc.save(out / name, garbage=0, deflate=False)
    print(name, (out / name).stat().st_size)


photo = Image.open("tests/fixtures/photo.jpg").convert("RGB")


def variant(i, width):
    """A different picture with real photo detail."""
    w, h = photo.size
    left, top = int(w * 0.07 * (i * 3 % 5)), int(h * 0.07 * (i * 2 % 5))
    crop = photo.crop((left, top, left + int(w * 0.68), top + int(h * 0.68)))
    if i % 2:
        crop = crop.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    hsv = np.asarray(crop.convert("HSV")).copy()
    hsv[..., 0] = (hsv[..., 0].astype(int) + i * 18) % 256
    tinted = Image.merge("HSV", [Image.fromarray(hsv[..., c]) for c in range(3)]).convert("RGB")
    return tinted.resize((width, int(width * crop.height / crop.width)), Image.Resampling.LANCZOS)


# Colour scans of text pages, as a flatbed or a phone app stores them.
doc = pymupdf.open()
for n in range(3):
    page = doc.new_page(width=595, height=842)
    page.insert_image(page.rect, stream=jpeg(scanned(text_page(n, 300)), 90))
save(doc, "scan-colour.pdf")

# One-bit scans kept as deflated samples.
doc = pymupdf.open()
for n in range(4):
    page = doc.new_page(width=595, height=842)
    gray = text_page(n, 300).mean(axis=2)
    noisy = gray + rng.normal(0, 26, gray.shape)
    add_flate(doc, page, (0, 0, 595, 842), np.where(noisy > 140, 255, 0).astype(np.uint8), bits=1)
save(doc, "scan-1bit.pdf")

# A certificate: text, a portrait and a round seal in one picture.
doc = pymupdf.open()
for n in range(2):
    base = Image.fromarray(text_page(n, 300, (842, 595)))
    face = variant(n + 1, 620).crop((90, 0, 470, 400)).resize((520, 547), Image.Resampling.LANCZOS)
    base.paste(face, (base.width - 760, base.height - 760))
    yy, xx = np.mgrid[0:460, 0:460]
    ring = np.hypot(yy - 230, xx - 230)
    seal = np.full((460, 460, 3), 255, np.uint8)
    seal[(ring < 222) & (ring > 196)] = (150, 24, 32)
    seal[(ring < 160) & ((xx // 9 + yy // 9) % 2 == 0)] = (184, 62, 60)
    mask = Image.fromarray(((ring < 222) * 255).astype(np.uint8))
    base.paste(Image.fromarray(seal), (240, base.height - 700), mask)
    page = doc.new_page(width=842, height=595)
    page.insert_image(page.rect, stream=jpeg(scanned(np.asarray(base), 2.2), 92))
save(doc, "certificate.pdf")

# Photos with captions in real text.
doc = pymupdf.open()
for n in range(6):
    page = doc.new_page(width=595, height=842)
    page.insert_text((48, 60), f"Site visit, photo {n + 1}", fontsize=15)
    page.insert_image(pymupdf.Rect(48, 90, 547, 430), stream=jpeg(np.asarray(variant(n, 2400)), 93))
    page.insert_htmlbox(pymupdf.Rect(48, 450, 547, 780), "<p>" + PARAGRAPHS[n % 4] + "</p>", css=CSS)
save(doc, "photo-report.pdf")

# Pictures that carry far more pixels than the space they are shown in.
doc = pymupdf.open()
for n in range(3):
    page = doc.new_page(width=595, height=842)
    page.insert_htmlbox(pymupdf.Rect(56, 50, 360, 790), html(n), css=CSS)
    for k in range(3):
        box = pymupdf.Rect(390, 60 + k * 170, 540, 160 + k * 170)
        page.insert_image(box, stream=jpeg(np.asarray(variant(n * 3 + k, 2200)), 92))
save(doc, "newsletter.pdf")

# Screens of an application in a manual, stored as plain deflated pixels.
doc = pymupdf.open()
for n, name in enumerate(["desktop-home.png", "desktop-word.png", "desktop-editor.png"]):
    page = doc.new_page(width=595, height=842)
    page.insert_htmlbox(pymupdf.Rect(48, 400, 547, 800), html(n), css=CSS)
    screen = Image.open(Path("qa") / name).convert("RGB")
    high = 499 * screen.height / screen.width
    add_flate(doc, page, (48, 60, 547, 60 + min(330, high)), np.asarray(screen))
save(doc, "screens.pdf")

# A plan on a large sheet. Its small lettering is what people open it for.
sheet = text_page(0, 144, (1684, 1191))
for i in range(1, 12):
    sheet[:, i * sheet.shape[1] // 12, :] = (70, 90, 160)
    sheet[i * sheet.shape[0] // 12, :, :] = (70, 90, 160)
plan = Image.fromarray(sheet)
for i in range(6):
    part = Image.fromarray(text_page(i, 96)).resize((520, 736), Image.Resampling.LANCZOS)
    plan.paste(part, (1500 + (i % 3) * 560, 200 + (i // 3) * 800))
plan = plan.resize((int(plan.width * 1.5), int(plan.height * 1.5)), Image.Resampling.LANCZOS)
doc = pymupdf.open()
page = doc.new_page(width=2384, height=1684)
page.insert_image(page.rect, stream=jpeg(scanned(np.asarray(plan), 1.6), 90))
save(doc, "large-plan.pdf")
