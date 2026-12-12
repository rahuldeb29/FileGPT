# Builds DOCX and PPTX test fixtures with Microsoft Office (COM automation), so engine tests
# run against genuine Office output: themes, masters, notes, charts, tables, lists, headers.
# Usage: powershell -ExecutionPolicy Bypass -File scripts/office-fixtures.ps1 [-Part decks|docs]  (run separately: Word can stall when started right after PowerPoint)
param([ValidateSet('all','decks','docs','organizer')][string]$Part = 'all')
$ErrorActionPreference = "Stop"
$dir = Join-Path $PSScriptRoot "..\tests\fixtures\docs" | Resolve-Path
$photo = Join-Path $dir "photo.jpg"
$themes = "C:\Program Files\Microsoft Office\root\Document Themes 16"

function New-Deck($path, $theme, $title, [bool]$fourThree, [bool]$chart) {
  $pp = New-Object -ComObject PowerPoint.Application
  try {
    $p = $pp.Presentations.Add(0)
    if ($fourThree) { $p.PageSetup.SlideSize = 1 }   # ppSlideSizeOnScreen (4:3)
    $p.ApplyTheme((Join-Path $themes $theme))
    $s1 = $p.Slides.AddSlide(1, $p.SlideMaster.CustomLayouts.Item(1))
    $s1.Shapes.Item(1).TextFrame.TextRange.Text = $title
    $s1.Shapes.Item(2).TextFrame.TextRange.Text = "Subtitle of $title"
    $s1.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = "Speaker notes for $title slide 1"
    $s2 = $p.Slides.AddSlide(2, $p.SlideMaster.CustomLayouts.Item(2))
    $s2.Shapes.Item(1).TextFrame.TextRange.Text = "$title picture"
    $null = $s2.Shapes.AddPicture($photo, 0, -1, 80, 140, 320, 213)
    $s2.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = "Notes about the picture"
    $s3 = $p.Slides.AddSlide(3, $p.SlideMaster.CustomLayouts.Item(2))
    $s3.Shapes.Item(1).TextFrame.TextRange.Text = "$title bullets"
    $s3.Shapes.Item(2).TextFrame.TextRange.Text = "First point`rSecond point`rThird point"
    if ($chart) {
      $s4 = $p.Slides.AddSlide(4, $p.SlideMaster.CustomLayouts.Item(6))
      # Charts need an interactive Excel session over COM; skip quietly when unavailable.
      try { $c = $s4.Shapes.AddChart2(-1, 51, 60, 60, 480, 300); $c.Chart.ChartData.Workbook.Close() }
      catch { $s4.Shapes.Item(1).TextFrame.TextRange.Text = "Chart unavailable on this machine" }
    }
    $p.SaveAs($path, 24)   # ppSaveAsOpenXMLPresentation
    $p.Close()
  } finally { $pp.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($pp) }
}

# 12-slide decks for the organizer acceptance tests: every slide is uniquely identifiable
# ("A01".."A12") by its title, a coloured shape, notes and, on some slides, a picture or table.
function New-NumberedDeck($path, $theme, $letter, [bool]$fourThree) {
  $pp = New-Object -ComObject PowerPoint.Application
  try {
    $p = $pp.Presentations.Add(0)
    if ($fourThree) { $p.PageSetup.SlideSize = 1 }
    $p.ApplyTheme((Join-Path $themes $theme))
    for ($i = 1; $i -le 12; $i++) {
      $id = "$letter{0:D2}" -f $i
      $s = $p.Slides.AddSlide($i, $p.SlideMaster.CustomLayouts.Item(2))
      $s.Shapes.Item(1).TextFrame.TextRange.Text = "Slide $id"
      $s.Shapes.Item(2).TextFrame.TextRange.Text = "Body of $id`rSecond line of $id"
      $box = $s.Shapes.AddShape(1, 520, 40, 120, 60)
      $box.Fill.ForeColor.RGB = (40 * $i) + (256 * (20 * $i % 256)) + 65536 * 120
      $box.TextFrame.TextRange.Text = $id
      $s.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = "Notes for $id"
      if ($i -eq 5) { $null = $s.Shapes.AddPicture($photo, 0, -1, 380, 200, 240, 160) }
      if ($i -eq 9) {
        $t = $s.Shapes.AddTable(2, 2, 380, 200, 260, 80).Table
        $t.Cell(1, 1).Shape.TextFrame.TextRange.Text = "$id r1c1"
        $t.Cell(2, 2).Shape.TextFrame.TextRange.Text = "$id r2c2"
      }
    }
    $p.SaveAs($path, 24)
    $p.Close()
  } finally { $pp.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($pp) }
}

function New-Doc($path, $title, $font, [bool]$comment) {
  $w = New-Object -ComObject Word.Application
  $w.Visible = $false
  $w.DisplayAlerts = 0
  try {
    $d = $w.Documents.Add()
    $d.Styles.Item("Normal").Font.Name = $font
    $r = $d.Content
    $r.Text = $title
    $r.Style = "Heading 1"
    $r.InsertParagraphAfter()
    $p = $d.Paragraphs.Last.Range
    $p.Text = "Body text of $title with a link."
    $p.Style = "Normal"
    $null = $d.Hyperlinks.Add($d.Paragraphs.Last.Range.Words.Item(6), "https://example.com")
    $d.Paragraphs.Last.Range.InsertParagraphAfter()
    foreach ($item in @("Alpha item", "Beta item", "Gamma item")) {
      $li = $d.Paragraphs.Last.Range
      $li.Text = $item
      $li.ListFormat.ApplyNumberDefault()
      $li.InsertParagraphAfter()
    }
    $d.Paragraphs.Last.Range.ListFormat.RemoveNumbers()
    $t = $d.Tables.Add($d.Paragraphs.Last.Range, 2, 3)
    $t.Borders.Enable = $true
    for ($i = 1; $i -le 3; $i++) { $t.Cell(1, $i).Range.Text = "H$i"; $t.Cell(2, $i).Range.Text = "v$i" }
    $d.Content.InsertParagraphAfter()
    $null = $d.InlineShapes.AddPicture($photo, $false, $true, $d.Paragraphs.Last.Range)
    $d.Sections.Item(1).Headers.Item(1).Range.Text = "Header of $title"
    # Office document properties are only reachable through late-bound InvokeMember from PowerShell.
    $props = $d.BuiltInDocumentProperties
    [void][System.__ComObject].InvokeMember("Item", "SetProperty", $null, $props, @("Author", "Jane Example"))
    [void][System.__ComObject].InvokeMember("Item", "SetProperty", $null, $props, @("Company", "Example Corp"))
    if ($comment) { $null = $d.Comments.Add($d.Paragraphs.Item(2).Range, "Please review") }
    # Word can stall saving straight into some synced/Downloads folders; save to TEMP, then move.
    $tmp = Join-Path $env:TEMP ([IO.Path]::GetFileName($path))
    $d.SaveAs2($tmp, 16)   # wdFormatXMLDocument
    $d.Close()
    Move-Item -Force $tmp $path
  } finally { $w.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($w) }
}

if ($Part -eq 'organizer') {
  New-NumberedDeck (Join-Path $dir "deck-12a.pptx") "Facet.thmx" "A" $false
  New-NumberedDeck (Join-Path $dir "deck-12b.pptx") "Ion.thmx" "B" $true
  Write-Output "organizer decks written"
  exit 0
}
if ($Part -ne 'docs') {
  New-Deck (Join-Path $dir "deck-a.pptx") "Facet.thmx" "Deck A" $false $true
New-Deck (Join-Path $dir "deck-b.pptx") "Ion.thmx" "Deck B" $true $false
}
if ($Part -ne 'decks') {
  New-Doc (Join-Path $dir "report-a.docx") "Report A" "Calibri" $true
  New-Doc (Join-Path $dir "report-b.docx") "Report B" "Georgia" $false
}
Write-Output "office fixtures written"

