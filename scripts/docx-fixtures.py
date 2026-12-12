"""DOCX fixtures built with python-docx (independent of FileForge's own OOXML code).
Each document has a heading, styled body text, a numbered list, a table, an image, a header,
author/company properties and (report A) a comment. Run: python -I scripts/docx-fixtures.py"""
import pathlib
from docx import Document
from docx.shared import Inches, Pt

DIR = pathlib.Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "docs"

def build(name, title, font, comment, custom_style):
    d = Document()
    d.styles["Normal"].font.name = font
    d.styles["Normal"].font.size = Pt(11 if font == "Calibri" else 12)
    if custom_style:
        s = d.styles.add_style("Callout", 1)  # paragraph style
        s.font.italic = True
        s.font.size = Pt(14)
    d.sections[0].header.paragraphs[0].text = f"Header of {title}"
    d.add_heading(title, level=1)
    p = d.add_paragraph(f"Body text of {title}. ")
    run = p.add_run("Bold part.")
    run.bold = True
    for item in ("Alpha item", "Beta item", "Gamma item"):
        d.add_paragraph(item, style="List Number")
    t = d.add_table(rows=2, cols=3)
    t.style = "Table Grid"
    for i in range(3):
        t.cell(0, i).text = f"H{i + 1}"
        t.cell(1, i).text = f"v{i + 1}"
    d.add_picture(str(DIR.parent / "alpha.png"), width=Inches(3))
    if custom_style:
        d.add_paragraph(f"A callout in {title}", style="Callout")
    if comment:
        d.add_comment(p.runs[0], text="Please review", author="Reviewer")
    d.core_properties.author = "Jane Example"
    d.core_properties.title = title
    d.save(DIR / name)

build("report-a.docx", "Report A", "Calibri", True, True)
build("report-b.docx", "Report B", "Georgia", False, True)
print("docx fixtures written")
