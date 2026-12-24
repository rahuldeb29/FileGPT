Modified copies of the Latin Modern fonts, for embedding in Word documents
==========================================================================

These files are derived from Latin Modern 2.005 (21 III 2021), by B. Jackowski
and J.M. Nowacki on behalf of TeX Users Groups, and are released under the same
GUST Font License. See ../GUST-FONT-LICENSE.TXT and ../README-Latin-Modern.TXT.
The original, unmodified fonts are available from
http://www.gust.org.pl/projects/e-foundry/latin-modern/

They are not the official fonts, so their family names were changed. For
example, "LM Roman 10" became "LMRoman10 TT".

What was changed, by scripts/latin-modern-ttf.py:
- PostScript outlines were converted to TrueType, because Word does not load
  embedded fonts with PostScript outlines.
- The character set was reduced to Latin text, punctuation and common symbols.
- Kerning, ligature and accent-placement tables were kept, other layout
  features were removed.
- Line heights were set to one common value.
