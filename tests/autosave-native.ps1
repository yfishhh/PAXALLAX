$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$source=(Resolve-Path 'build\testapp').Path
$folder=Join-Path (Resolve-Path 'build').Path ('autosave-test-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $folder | Out-Null
Copy-Item -Path "$source\*.dll","$source\StudioTest.exe","$source\ui" -Destination $folder -Recurse
Copy-Item -LiteralPath 'tests\autosave-native.js' -Destination "$folder\native.js"
$proc=Start-Process -FilePath "$folder\StudioTest.exe" -WorkingDirectory $folder -WindowStyle Hidden -PassThru
$external=$false
$report="$folder\report.log"
$result="$folder\result.pvx"
$until=[datetime]::UtcNow.AddSeconds(100)
while(!$proc.WaitForExit(180)){
  if([datetime]::UtcNow -gt $until){throw 'Auto-save test timeout'}
  if(!$external -and (Test-Path -LiteralPath $report) -and (Select-String -LiteralPath $report -Pattern '"external"' -Quiet)){
    if(([IO.File]::ReadAllText($result)|ConvertFrom-Json).title -ne 'automatic'){throw 'Auto-save file differs'}
    [IO.File]::AppendAllText($result,'   ')
    $external=$true
  }
}
Get-Content -LiteralPath $report -Encoding UTF8 -Tail 6
if(!(Select-String -LiteralPath $report -Pattern 'SUCCESS' -Quiet)){throw 'Auto-save test failed'}
if(!$external -or !([IO.File]::ReadAllText($result)).EndsWith('   ')){throw 'Overwrote external edit'}
Write-Output 'PASS preferences, 60s timer, recovery, save in place, external edits and disable'
