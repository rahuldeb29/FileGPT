"""Build the Word-ready Latin Modern faces in public/latin-modern/word.

Word only loads TrueType outlines from a document, and the official fonts use
PostScript outlines. This converts them, keeps Latin text, punctuation, kerning
and ligatures, and renames them because the GUST licence asks for modified fonts
to be recognisable as such.

    python scripts/latin-modern-ttf.py <lm.zip from CTAN>
"""
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile
import json
import sys

sys.path.insert(0, str(Path(".model-cache/bench-libs").resolve()))
from fontTools import subset
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont, newTable

FAMILIES = {
    "LMRoman8 TT": ("lmroman8-regular", "lmroman8-bold", "lmroman8-italic", None),
    "LMRoman9 TT": ("lmroman9-regular", "lmroman9-bold", "lmroman9-italic", None),
    "LMRoman10 TT": ("lmroman10-regular", "lmroman10-bold", "lmroman10-italic", "lmroman10-bolditalic"),
    "LMRoman12 TT": ("lmroman12-regular", "lmroman12-bold", "lmroman12-italic", None),
    "LMRoman17 TT": ("lmroman17-regular", None, None, None),
    "LMRomanSlant10 TT": ("lmromanslant10-regular", "lmromanslant10-bold", None, None),
    "LMRomanCaps10 TT": ("lmromancaps10-regular", None, "lmromancaps10-oblique", None),
    "LMSans10 TT": ("lmsans10-regular", "lmsans10-bold", "lmsans10-oblique", "lmsans10-boldoblique"),
    "LMMono10 TT": ("lmmono10-regular", "lmmonolt10-bold", "lmmono10-italic", "lmmonolt10-boldoblique"),
}
STYLES = ("Regular", "Bold", "Italic", "BoldItalic")
KEEP = [*range(0x20, 0x7F), *range(0xA0, 0x180), 0x218, 0x219, 0x21A, 0x21B, 0x2C6, 0x2C7, 0x2DA, 0x2DC,
        0x391, 0x392, 0x393, 0x394, 0x398, 0x39B, 0x3A0, 0x3A3, 0x3A6, 0x3A8, 0x3A9, 0xB5, 0x3BC,
        *range(0x2010, 0x2016), *range(0x2018, 0x201F), 0x2020, 0x2021, 0x2022, 0x2026, 0x2030, 0x2032,
        0x2039, 0x203A, 0x2044, 0x2052, 0x20AC, 0x2116, 0x2117, 0x2120, 0x2122, 0x2190, 0x2191, 0x2192,
        0x2193, 0x2212, 0x2215, 0x2219, 0x221A, 0x221E, 0x2248, 0x2260, 0x2264, 0x2265, 0x25CB, 0x25E6,
        0x25CF, 0x266A, *range(0xFB00, 0xFB05)]


def build(data, family, style):
    font = TTFont(BytesIO(data))
    options = subset.Options()
    options.layout_features = ["kern", "liga", "mark", "ccmp"]
    options.name_IDs = ["*"]
    options.notdef_outline = True
    options.hinting = False
    cut = subset.Subsetter(options)
    cut.populate(unicodes=KEEP)
    cut.subset(font)
    order, source, glyphs = font.getGlyphOrder(), font.getGlyphSet(), {}
    for name in order:
        pen = TTGlyphPen(source)
        source[name].draw(Cu2QuPen(pen, 0.8, reverse_direction=True))
        glyphs[name] = pen.glyph()
    font["loca"] = newTable("loca")
    glyf = font["glyf"] = newTable("glyf")
    glyf.glyphOrder, glyf.glyphs = order, glyphs
    for tag in ("CFF ", "VORG", "DSIG"):
        if tag in font:
            del font[tag]
    glyf.compile(font)
    maxp = font["maxp"]
    maxp.tableVersion = 0x00010000
    maxp.maxZones = 1
    for key in ("maxTwilightPoints", "maxStorage", "maxFunctionDefs", "maxInstructionDefs",
                "maxStackElements", "maxSizeOfInstructions", "maxComponentElements"):
        setattr(maxp, key, 0)
    maxp.compile(font)
    post = font["post"]
    post.formatType, post.extraNames, post.mapping, post.glyphOrder = 3.0, [], {}, None
    font.sfntVersion = "\x00\x01\x00\x00"
    # The official values reserve room for tall maths. Text needs about 1.2 lines.
    head, os2 = font["hhea"], font["OS/2"]
    head.ascent, head.descent, head.lineGap = 950, -250, 0
    os2.sTypoAscender, os2.sTypoDescender, os2.sTypoLineGap = 950, -250, 0
    os2.usWinAscent, os2.usWinDescent, os2.fsType = 950, 250, 0
    label = style.replace("BoldItalic", "Bold Italic")
    bold, italic = "Bold" in style, "Italic" in style
    os2.usWeightClass = 700 if bold else 400
    os2.fsSelection = (0x20 if bold else 0) | (0x01 if italic else 0) or 0x40
    font["head"].macStyle = (1 if bold else 0) | (2 if italic else 0)
    names = font["name"]
    credit = "".join(str(n) for n in [names.getDebugName(0) or ""])
    names.names = []
    for name_id, text in {
        0: credit, 1: family, 2: label, 3: f"FileForge:{family} {label}", 4: f"{family} {label}",
        5: "Version 2.005; TrueType conversion of Latin Modern", 6: family.replace(" ", "") + "-" + style,
        13: "GUST Font License. Modified from the Latin Modern fonts by B. Jackowski and J. M. Nowacki.",
    }.items():
        names.setName(text, name_id, 3, 1, 0x409)
    out = BytesIO()
    font.save(out)
    return out.getvalue(), len(order)


archive = ZipFile(sys.argv[1])
target = Path("public/latin-modern/word")
target.mkdir(parents=True, exist_ok=True)
total = 0
for family, members in FAMILIES.items():
    for style, member in zip(STYLES, members):
        if not member:
            continue
        data, count = build(archive.read(f"lm/fonts/opentype/public/lm/{member}.otf"), family, style)
        file = family.replace(" TT", "").lower() + "-" + style.lower() + ".ttf"
        (target / file).write_bytes(data)
        total += len(data)
        print(f"{file:34}{len(data):8}{count:5} glyphs")
print("total", total)
