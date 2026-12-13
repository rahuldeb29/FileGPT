# Local test adapter. Only open trusted, generated OOXML. No print driver required.
param([Parameter(Mandatory)][string]$Directory,[switch]$EditCheck)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$base = (Resolve-Path -LiteralPath $Directory).Path
$word = New-Object -ComObject Word.Application
try {
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $word.AutomationSecurity = 3
  foreach ($file in Get-ChildItem -LiteralPath $base -Filter *.docx -File) {
    $out = New-Item -ItemType Directory -Force -Path (Join-Path $base $file.BaseName)
    $testPath=Join-Path $out.FullName 'edited.docx'
    if ($EditCheck) {
      Copy-Item -LiteralPath $file.FullName -Destination $testPath
      $doc=$word.Documents.OpenNoRepairDialog($testPath,$false,$false,$false)
    } else { $doc = $word.Documents.OpenNoRepairDialog($file.FullName,$false,$true,$false) }
    try {
      $doc.ActiveWindow.View.Type = 3
      $pages = $doc.ActiveWindow.Panes.Item(1).Pages
      $sizes = @()
      if ($pages.Count -gt 60) {throw 'Too many Word pages'}
      for ($i=1; $i -le $pages.Count; $i++) {
        $p=$pages.Item($i)
        $sizes+=@(@{width=[double]$p.Width;height=[double]$p.Height})
        $ms=[System.IO.MemoryStream]::new([byte[]]$p.EnhMetaFileBits)
        $emf=[System.Drawing.Imaging.Metafile]::new($ms)
        $w=[int]($p.Width*3)
        $h=[int]($p.Height*3)
        if ($w*$h -gt 12000000) {throw 'Word page exceeds render budget'}
        $bitmap=[System.Drawing.Bitmap]::new($w,$h)
        $graphics=[System.Drawing.Graphics]::FromImage($bitmap)
        try {
          $graphics.Clear([System.Drawing.Color]::White)
          $graphics.DrawImage($emf,0,0,$w,$h)
          $bitmap.Save((Join-Path $out.FullName "$i.png"), [System.Drawing.Imaging.ImageFormat]::Png)
        } finally {
          $graphics.Dispose()
          $bitmap.Dispose()
          $emf.Dispose()
          $ms.Dispose()
        }
      }
      $info=@{sizes=$sizes;tables=$doc.Tables.Count;pictures=$doc.InlineShapes.Count+$doc.Shapes.Count;paragraphs=$doc.Paragraphs.Count;editable=$false}
      if ($EditCheck) {
        $range=$doc.Content.Duplicate
        $token=[regex]::Match($range.Text,'[a-zA-Z]{3,}').Value
        if (!$token -or !$range.Find.Execute($token,$false,$false,$false)) {throw 'Missing editable word'}
        $range.Text='EditProbe'
        if ($doc.Tables.Count) {
          $cell=$doc.Tables.Item(1).Cell(1,1).Range
          $cell.InsertBefore('CellProbe')
        }
        $doc.Save()
        $doc.Close(0)
        $doc=$word.Documents.OpenNoRepairDialog($testPath,$false,$true,$false)
        $info.editable=$doc.Content.Text.Contains('EditProbe') -and (!$info.tables -or $doc.Content.Text.Contains('CellProbe'))
        if (!$info.editable) {throw 'Word changes did not survive save and reopen'}
      }
      $info | ConvertTo-Json -Depth 4 | Set-Content -Encoding ascii -LiteralPath (Join-Path $out.FullName 'word.json')
      Write-Output "$($file.Name) $($sizes.Count) pages, $($info.tables) tables"
    } finally { $doc.Close(0) }
  }
} finally { if (!$word.Documents.Count) { $word.Quit() } }
