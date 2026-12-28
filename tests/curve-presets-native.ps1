# Always isolate from existing projects, real WebView2 profiles and other runs.
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$tag=(Get-Date -Format 'yyyyMMdd-HHmmss-fff')
$folder=Join-Path (Get-Location) "build\curve-presets-native\$tag"
$profile=Join-Path $folder 'test-profile'
New-Item -ItemType Directory -Path $profile | Out-Null
foreach($part in @('StudioTest.exe','ui','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll')){
  Copy-Item -LiteralPath "build\testapp\$part" -Destination $folder -Recurse -Force
}
$results=@()
$source=[IO.File]::ReadAllText((Resolve-Path -LiteralPath 'tests/curve-presets-native.js'))
foreach($stage in @(1,2,3)){
  $code=if($stage -eq 2){'en'}else{'zh-CN'}
  [IO.File]::WriteAllText("$profile\language.txt",$code)
  [IO.File]::WriteAllText("$folder\native.js","window.curveStage=$stage;"+$source)
  [IO.File]::WriteAllText("$folder\report.log",'')
  $proc=Start-Process -FilePath "$folder\StudioTest.exe" -WorkingDirectory $folder -PassThru -WindowStyle Hidden
  if(!$proc.WaitForExit(45000)){throw 'Preset check timed out'}
  Copy-Item -LiteralPath "$folder\report.log" -Destination "$folder\report-$stage.log" -Force
  $log=[IO.File]::ReadAllLines("$folder\report.log")
  if(!($log -match 'SUCCESS$')){
    $log | Select-Object -Last 7
    throw "Native check $stage failed at $folder"
  }
  $result=($log | Where-Object { $_ -match '"Preset pass ' } | Select-Object -Last 1) -replace '^[^"]*',''
  $row=(($result|ConvertFrom-Json) -replace '^Preset pass ','') | ConvertFrom-Json
  if($row.stage -ne $stage -or $row.language -ne $code -or $row.tracks -ne 2 -or $row.points -ne 6 -or $row.checks -ne @(0,252,84)[$stage-1]){
    throw "Incomplete result $result"
  }
  $results+=$row
  Write-Output $result
}
$report=[ordered]@{host=(Get-FileHash -LiteralPath "$folder\StudioTest.exe").Hash;ui=(Get-FileHash -LiteralPath "$folder\ui\studio.js").Hash;script=(Get-FileHash -LiteralPath 'tests\curve-presets-native.js').Hash;results=$results}
[IO.File]::WriteAllText("$folder\results.json",($report|ConvertTo-Json -Depth 6))
Write-Output "PASS $folder"
