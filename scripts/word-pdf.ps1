# Export every generated DOCX in a folder to PDF with one Microsoft Word instance.
# Used by scripts/word-bench.ts. Only open trusted, generated files.
param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference='Stop'
if (Get-Process -Name WINWORD -ErrorAction SilentlyContinue) { throw 'Close Microsoft Word first.' }
$base=(Resolve-Path -LiteralPath $Directory).Path
$word=New-Object -ComObject Word.Application
try {
  $word.Visible=$false
  $word.DisplayAlerts=0
  $word.AutomationSecurity=3
  foreach ($file in Get-ChildItem -LiteralPath $base -Filter *.docx -File) {
    $clock=[Diagnostics.Stopwatch]::StartNew()
    try {
      $doc=$word.Documents.OpenNoRepairDialog($file.FullName,$false,$true,$false)
      try {
        $doc.ExportAsFixedFormat([IO.Path]::ChangeExtension($file.FullName,'.word.pdf'),17,$false,0)
        Write-Output "$($file.BaseName) $($clock.ElapsedMilliseconds) ms"
      } finally { $doc.Close(0) }
    } catch { Write-Output "FAILED $($file.BaseName): $($_.Exception.Message)" }
  }
} finally {
  if (!$word.Documents.Count) { $word.Quit() }
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word)
}
