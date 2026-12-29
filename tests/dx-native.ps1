param([string]$Script='dx-native.js',[int]$Seconds=140,[string]$Parameters='',[switch]$Media)
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$source=(Resolve-Path 'build\testapp').Path
$folder=Join-Path (Resolve-Path 'build').Path ('dx-test-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
Write-Output $folder
New-Item -ItemType Directory -Path $folder|Out-Null
Copy-Item -Path "$source\*.dll","$source\StudioTest.exe","$source\ui" -Destination $folder -Recurse
if($Media){Copy-Item -LiteralPath "$source\encoder" -Destination $folder -Recurse}
$body=[IO.File]::ReadAllText((Resolve-Path (Join-Path 'tests' $Script)))
[IO.File]::WriteAllText("$folder\native.js",$Parameters+";"+$body)
$proc=Start-Process -FilePath "$folder\StudioTest.exe" -WorkingDirectory $folder -WindowStyle Hidden -PassThru
if(!$proc.WaitForExit($Seconds*1000)){throw 'DirectX test timeout'}
Get-Content -LiteralPath "$folder\report.log" -Encoding UTF8 -Tail 7
if(!(Select-String -LiteralPath "$folder\report.log" -Pattern 'SUCCESS' -Quiet)){throw 'DirectX test failed'}
