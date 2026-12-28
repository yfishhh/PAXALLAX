param([string]$Target='PAXALLAX3.0')
$ErrorActionPreference='Stop'
# Share the local DirectML runtime already installed by motion.ps1.
$kit=Join-Path (Split-Path -Parent $PSScriptRoot) 'build\depth-kit'
$sdk=Join-Path (Split-Path -Parent $PSScriptRoot) 'build\motion-kit\sdk\build\native\include'
New-Item -ItemType Directory -Path $kit,"$Target\motion","$Target\licenses" -Force|Out-Null
if(!(Test-Path -LiteralPath "$sdk\dml_provider_factory.h") -or !(Test-Path -LiteralPath "$Target\motion\onnxruntime.dll")){throw 'Run tools/motion.ps1 before tools/depth.ps1'}
if((Get-FileHash -LiteralPath 'tools\depth\depth-v2-small.onnx').Hash -ne 'afb6a5c28f3b6bf1618c6e43f02073ef9dfdc70e937502d51603e57b0a1df10c'){throw 'Depth model checksum mismatch'}
if(!(Test-Path -LiteralPath "$kit\depth.exe") -or (Get-Item -LiteralPath 'tools\depth-engine.c').LastWriteTimeUtc -gt (Get-Item -LiteralPath "$kit\depth.exe").LastWriteTimeUtc){
  . "$PSScriptRoot\zig.ps1"
  & $zig cc -target x86_64-windows-gnu -O3 -Wno-macro-redefined -s "-I$sdk" tools/depth-engine.c -o "$kit\depth.exe"
  if($LASTEXITCODE){throw 'Depth helper build failed'}
}
Copy-Item -LiteralPath "$kit\depth.exe",'tools\depth\depth-v2-small.onnx' -Destination "$Target\motion" -Force
Copy-Item -LiteralPath 'tools\depth\Apache-2.0.txt' -Destination "$Target\licenses\Depth-Anything-V2-Small.txt" -Force
Get-Item -LiteralPath "$Target\motion\depth.exe" | Select-Object Name,Length
