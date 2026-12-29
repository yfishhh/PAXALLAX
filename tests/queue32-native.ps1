param([switch]$NoBuild,[switch]$NoRun,[string]$Target=('build\32\native-'+[Guid]::NewGuid().ToString('N').Substring(0,8)))
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if(!$NoBuild){
    & "$PSScriptRoot\..\tools\desktop.ps1" -Test
}
$root=[IO.Path]::GetFullPath((Join-Path (Get-Location) 'build\32'))+'\'
$folder=[IO.Path]::GetFullPath((Join-Path (Get-Location) $Target))
if(!$folder.StartsWith($root,[StringComparison]::OrdinalIgnoreCase)){throw 'Expected an isolated 3.2 test directory'}
if(Test-Path -LiteralPath "$folder\test-profile"){throw 'Use a fresh folder for this test session'}
New-Item -ItemType Directory -Path $folder -Force | Out-Null
Write-Output $folder
foreach($file in @('StudioTest.exe','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll','PaxRender.dll','ui')){
  Copy-Item -LiteralPath "build\testapp\$file" -Destination $folder -Force -Recurse
}
if(!(Test-Path "$folder\encoder\ffmpeg.exe")){Copy-Item -LiteralPath 'build\testapp\encoder' -Destination $folder -Recurse -Force}
Copy-Item -LiteralPath "$folder\ui\icon.png" -Destination "$folder\still.png" -Force
Copy-Item -LiteralPath 'tests\queue32-native.js' -Destination "$folder\native.js" -Force
if($NoRun){return}
& "$folder\encoder\ffmpeg.exe" -v error -nostdin -y -f lavfi -i 'testsrc2=size=480x270:rate=30:duration=2' -f lavfi -i 'sine=frequency=300:duration=2' -pix_fmt yuv420p -c:v libx264 -c:a aac "$folder\ocean.mp4"
if($LASTEXITCODE -ne 0){throw 'Fixture creation failed'}
function Invoke-QueueCheck([string]$stage) {
  [IO.File]::WriteAllText("$folder\report.log",'')
  $proc=Start-Process -FilePath "$folder\StudioTest.exe" -WorkingDirectory $folder -WindowStyle Hidden -PassThru
  if(!$proc.WaitForExit(210000)){throw 'Native test timed out'}
  Copy-Item -LiteralPath "$folder\report.log" -Destination "$folder\$stage.log" -Force
  Get-Content -LiteralPath "$folder\report.log" -Encoding UTF8
  if(!(Select-String -LiteralPath "$folder\report.log" -Pattern 'SUCCESS' -Quiet)){throw 'Native queue test failed'}
}
Invoke-QueueCheck 'first'
Copy-Item -LiteralPath "$folder\still.png" -Destination "$folder\recover.png" -Force
Copy-Item -LiteralPath 'tests\queue32-restart.js' -Destination "$folder\native.js" -Force
Invoke-QueueCheck 'restart'
& node tests/queue32-verify.mjs "$folder"
if($LASTEXITCODE -ne 0){throw 'Output verification failed'}
