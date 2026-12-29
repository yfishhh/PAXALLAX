# Run after tools/desktop.ps1 -Test. No capture device, active
# project, user profile or recorded media is needed.
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$root=(Get-Location).Path
$folder=Join-Path $root ('build\monitor-native\'+(Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
New-Item -ItemType Directory -Path $folder | Out-Null
foreach($part in @('Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll')){
  Copy-Item -LiteralPath "build\testapp\$part" -Destination $folder
}
Copy-Item -LiteralPath 'build\test-ui' -Destination "$folder\ui" -Recurse
$code=[IO.File]::ReadAllText("$root\tests\Native.cs")
if(!$code.Contains('Log("Started");')){throw 'Mute guard missing'}
$code=$code.Replace('Log("Started");','web.IsMuted=true;if(!web.IsMuted)throw new Exception("Test mute unavailable");Log("Started");')
[IO.File]::WriteAllText("$folder\Test.cs",$code)
$flags=@('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/win32manifest:native\app.manifest','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll','/reference:System.Windows.Forms.dll',"/out:$folder\MonitorTest.exe","/reference:$folder\Microsoft.Web.WebView2.Core.dll","/reference:$folder\Microsoft.Web.WebView2.WinForms.dll",'/define:TEST',"$folder\Test.cs")
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" @flags /reference:System.Security.dll native\App.cs native\Tripo.cs native\MediaShelf.cs native\Encoder.cs native\Speech.cs native\Retiming.cs native\Matte.cs native\Motion.cs native\Depth.cs native\ProjectTransfer.cs native\ProjectPackage.cs native\ShotLibrary.cs native\RenderQueue.cs native\NativePreview.cs native\PreviewCache.cs
if($LASTEXITCODE){throw 'Test host compile failed'}
& node --input-type=module -e "import fs from 'node:fs';import {signal,testWave} from './tests/beat-fixtures.mjs';fs.writeFileSync(process.argv[1],testWave(signal(6,[],'tone')))" "$folder\monitor-qa.wav"
if($LASTEXITCODE){throw 'No test source'}
$script=[IO.File]::ReadAllText("$root\tests\audio-monitor-native.js")
if((Test-Path -LiteralPath 'build\testapp\encoder\ffmpeg.exe') -and (Test-Path -LiteralPath 'build\testapp\encoder\ffprobe.exe')){
  Copy-Item -LiteralPath 'build\testapp\encoder' -Destination "$folder\encoder" -Recurse
  & "$folder\encoder\ffmpeg.exe" -nostdin -hide_banner -loglevel error -f lavfi -i color=c=black:s=320x180:r=30:d=6 -i "$folder\monitor-qa.wav" -c:v libx264 -pix_fmt yuv420p -bf 0 -g 15 -c:a aac -ar 48000 -ac 2 -use_editlist 0 -movflags +faststart "$folder\monitor-mix.mp4"
  if($LASTEXITCODE){throw 'Test carrier failed'}
  $script="window.testMix=true;"+$script
}
[IO.File]::WriteAllText("$folder\native.js",$script)
$proc=Start-Process -FilePath "$folder\MonitorTest.exe" -WorkingDirectory $folder -PassThru -WindowStyle Hidden
if(!$proc.WaitForExit(40000)){throw 'Signal check timed out'}
$log=[IO.File]::ReadAllLines("$folder\report.log")
if(!($log -match 'SUCCESS$') -or !($log -match 'Signal pass')){
  $log | Select-Object -Last 6
  throw "Signal check failed at $folder"
}
$log | Where-Object {$_ -match 'Signal pass'}|Select-Object -First 1
Write-Output "PASS $folder"
