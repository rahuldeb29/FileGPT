# Render trusted benchmark copies only. Never save a visibility change.
param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference = 'Stop'
if (Get-Process -Name EXCEL -ErrorAction SilentlyContinue) {
  throw 'Excel is already running. The test requires its own instance.'
}
$dir = (Resolve-Path -LiteralPath $Directory).Path
$app = New-Object -ComObject Excel.Application
try {
  $app.AutomationSecurity = 3
  $app.DisplayAlerts = $false
  $app.EnableEvents = $false
  $app.AskToUpdateLinks = $false
  foreach ($name in 'sales','sales-east','placements') {
    foreach ($version in 'before','after') {
      $base = Join-Path $dir "$name-$version"
      $book = $app.Workbooks.Open("$base.xlsx", 0, $true)
      try {
        $app.CalculateFull()
        $sheets = @()
        foreach ($sheet in $book.Worksheets) {
          $visibility = [int]$sheet.Visible
          $used = $sheet.UsedRange
          $sheets += [pscustomobject]@{
            name = $sheet.Name
            visible = $visibility
            range = $used.Address()
            shapes = $sheet.Shapes.Count
            formulas = @($used.Formula)
            values = @($used.Value2)
          }
          try {
            if ($visibility -ne -1) { $sheet.Visible = -1 }
            $sheet.ExportAsFixedFormat(0, "$base-$($sheet.Index).pdf")
          } finally {
            if ($visibility -ne -1) { $sheet.Visible = $visibility }
          }
        }
        $snapshot = ConvertTo-Json -InputObject $sheets -Depth 6 -Compress
        if ($version -eq 'before') {
          $expected = $snapshot
        } elseif ($expected -cne $snapshot) {
          throw "Native values, formulas, visibility or drawing counts changed in $name"
        }
        [IO.File]::WriteAllText("$base.json", $snapshot)
        if ($version -eq 'after') {
          $book.Worksheets.Item(1).Range('A1').Value2 = 'Edit proof'
          $book.SaveCopyAs((Join-Path $dir "$name-edited.xlsx"))
        }
      } finally { $book.Close($false) }
    }
    Write-Output "$name $($sheets.Count) worksheets matched"
  }
} finally {
  if (!$app.Workbooks.Count) { $app.Quit() }
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}
