param([string]$Script='dx-native.js',[int]$Seconds=140,[string]$Parameters='',[switch]$Media)
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$source=(Resolve-Path 'build\testapp').Path
$folder=Join-Path (Resolve-Path 'build').Path ('dx-test-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
Write-Output $folder
New-Item -ItemType Directory -Path $folder|Out-Null
Copy-Item -Path "$source\*.dll","$source\StudioTest.exe","$source\ui" -Destination $folder -Recurse
if($Media){Copy-Item -LiteralPath "$source\encoder" -Destination $folder -Recurse}
if($Script -eq 'native31-video.js'){
    & "$folder\encoder\ffmpeg.exe" -nostdin -hide_banner -loglevel error -f lavfi -i 'testsrc2=size=640x360:rate=24:duration=1' -pix_fmt yuv420p -c:v libx264 "$folder\probe.mp4"
    if($LASTEXITCODE -ne 0){throw 'Cannot prepare moving video'}
}
if($Script -eq 'native31.js'){
    & node 'tests/native31-prepare.mjs' $folder
    if($LASTEXITCODE -ne 0){throw 'Cannot prepare PSD fixtures'}
}
$body=[IO.File]::ReadAllText((Resolve-Path (Join-Path 'tests' $Script)))
[IO.File]::WriteAllText("$folder\native.js",$Parameters+";"+$body)
$proc=Start-Process -FilePath "$folder\StudioTest.exe" -WorkingDirectory $folder -WindowStyle Hidden -PassThru
if(!$proc.WaitForExit($Seconds*1000)){throw 'DirectX test timeout'}
Get-Content -LiteralPath "$folder\report.log" -Encoding UTF8 -Tail 7
if(!(Select-String -LiteralPath "$folder\report.log" -Pattern 'SUCCESS' -Quiet)){throw 'DirectX test failed'}
