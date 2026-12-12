# Invoked only by the local Office adapter with a private staging directory.
param([Parameter(Mandatory)][string]$Directory,
  [ValidateSet('docx','xlsx','pptx')][string]$Kind,
  [int]$Sheet=1,[string]$Range='', [int]$Orientation=1,[int]$Paper=9,[int]$Scale=0)
$ErrorActionPreference='Stop'
$source=Join-Path $Directory "input.$Kind"
$target=Join-Path $Directory 'result.pdf'
$apps=@{docx='Word';pptx='PowerPoint';xlsx='Excel'}
$processes=@{docx='WINWORD';pptx='POWERPNT';xlsx='EXCEL'}
if(Get-Process -Name $processes[$Kind] -ErrorAction SilentlyContinue){throw 'Close the corresponding Office application before using this adapter.'}
$app=$null
$item=$null
try {
  $app=New-Object -ComObject ($apps[$Kind]+'.Application')
  $app.AutomationSecurity=3
  switch($Kind) {
    'docx' {
      $app.DisplayAlerts=0
      $item=$app.Documents.OpenNoRepairDialog($source,$false,$true,$false)
      $item.SaveAs2($target,17)
    }
    'pptx' {
      $app.DisplayAlerts=1
      $item=$app.Presentations.Open($source,-1,0,0)
      $item.SaveAs($target,32)
    }
    'xlsx' {
      $app.DisplayAlerts=$false
      $item=$app.Workbooks.Open($source,0,$true)
      $page=$item.Worksheets.Item($Sheet)
      if($Range){$page.PageSetup.PrintArea=$page.Range($Range).Address()}
      $page.PageSetup.Orientation=$Orientation
      $page.PageSetup.PaperSize=$Paper
      if($Scale -gt 0){$page.PageSetup.Zoom=$Scale}
      else {
        $page.PageSetup.Zoom=$false
        $page.PageSetup.FitToPagesWide=1
        $page.PageSetup.FitToPagesTall=$false
      }
      $page.ExportAsFixedFormat(0,$target)
    }
  }
} finally {
  if($item){
    if($Kind -eq 'pptx'){$item.Close()}
    elseif($Kind -eq 'docx'){$item.Close(0)}
    else{$item.Close($false)}
  }
  if($app){
    $count=switch($Kind){'docx'{$app.Documents.Count} 'xlsx'{$app.Workbooks.Count} 'pptx'{$app.Presentations.Count}}
    if($count -eq 0){$app.Quit()}
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
  }
}
