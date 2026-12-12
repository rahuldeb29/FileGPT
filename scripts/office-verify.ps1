# Opens FileForge's Office outputs in Microsoft PowerPoint, Word and Excel with alerts off and
# reports whether each opens and its slide / page / sheet count. A file Office cannot open, or
# can only open after repair, fails.  Usage: powershell -File scripts/office-verify.ps1 [-Only pptx|docx|xlsx]
param([string]$Only = "")
$dir = Join-Path $PSScriptRoot "..\test-results\office" | Resolve-Path
$fail = 0
if (-not $Only -or $Only -eq "pptx") {
  $pp = New-Object -ComObject PowerPoint.Application
  foreach ($f in Get-ChildItem $dir -Filter *.pptx) {
    try { $p = $pp.Presentations.Open($f.FullName, -1, 0, 0); "OK   $($f.Name): $($p.Slides.Count) slides, $($p.Designs.Count) designs"; $p.Close() }
    catch { "FAIL $($f.Name): $($_.Exception.Message)"; $fail++ }
  }
  $pp.Quit()
}
if (-not $Only -or $Only -eq "xlsx") {
  $xl = New-Object -ComObject Excel.Application
  $xl.DisplayAlerts = $false
  foreach ($f in Get-ChildItem $dir -Filter *.xlsx) {
    try { $w = $xl.Workbooks.Open($f.FullName, 0, $true, 5, "", "", $true, 2, "", $false, $false, 0, $false, $true, 0); $names = ($w.Worksheets | ForEach-Object { $_.Name }) -join ", "; "OK   $($f.Name): sheets $names"; $w.Close($false) }
    catch { "FAIL $($f.Name): $($_.Exception.Message)"; $fail++ }
  }
  $xl.Quit()
}
if (-not $Only -or $Only -eq "docx") {
  $wd = New-Object -ComObject Word.Application
  $wd.DisplayAlerts = 0
  foreach ($f in Get-ChildItem $dir -Filter *.docx) {
    try { $d = $wd.Documents.Open($f.FullName, $false, $true, $false); "OK   $($f.Name): $($d.ComputeStatistics(2)) pages, $($d.Paragraphs.Count) paragraphs, $($d.Tables.Count) tables, $($d.InlineShapes.Count) images"; $d.Close(0) }
    catch { "FAIL $($f.Name): $($_.Exception.Message)"; $fail++ }
  }
  $wd.Quit()
}
exit $fail
