param([string]$Target='PAXALLAX3.2')
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$kit=Join-Path (Split-Path -Parent $PSScriptRoot) 'build\motion-kit'
New-Item -ItemType Directory -Force -Path $kit,"$Target\motion","$Target\licenses"|Out-Null
function Expand-MotionRuntime([string]$Name,[string]$Package,[string]$Version,[string]$Hash,[string]$Check){
  $zip=Join-Path $kit "$Name.zip"
  $output=Join-Path $kit $Name
  if(!(Test-Path -LiteralPath $zip) -or (Get-FileHash -LiteralPath $zip).Hash -ne $Hash){
    $tmp=$zip+'.partial'
    Invoke-WebRequest -UseBasicParsing -Uri "https://api.nuget.org/v3-flatcontainer/$Package/$Version/$Package.$Version.nupkg" -OutFile $tmp -TimeoutSec 900
    if((Get-FileHash -LiteralPath $tmp).Hash -ne $Hash){throw "Motion asset failed verification: $Name"}
    Move-Item -LiteralPath $tmp -Destination $zip -Force
  }
  if(!(Test-Path -LiteralPath (Join-Path $output $Check))){
    Expand-Archive -LiteralPath $zip -DestinationPath $output -Force
  }
}
Expand-MotionRuntime 'sdk' 'microsoft.ml.onnxruntime.directml' '1.24.4' '57e9f11b73437bef7a309496135d4c1f96b1a8e9ddba60013fa27bfc1d788681' 'runtimes\win-x64\native\onnxruntime.dll'
Expand-MotionRuntime 'directml' 'microsoft.ai.directml' '1.15.4' '4e7cb7ddce8cf837a7a75dc029209b520ca0101470fcdf275c1f49736a3615b9' 'bin\x64-win\DirectML.dll'
if((Get-FileHash 'tools\motion\motion.onnx').Hash -ne '4cd88bf943838f8e8f2a38367850495ea1bba1919bf5e5cba59e7552d425ae1d'){throw 'Motion graph checksum mismatch'}
if((Get-FileHash 'tools\motion\motion-gpu.onnx').Hash -ne 'c50d730a9f87d7df3a4d8b3d4cbe2ef07ff7fa941e86b4d7bf11e93d2884f063'){throw 'GPU motion graph checksum mismatch'}
if((Get-FileHash 'tools\motion\motion-features.onnx').Hash -ne '58f59754f5088d6853ca3b7faff175daf7f01a6b9f8d07754430673f770dbea5'){throw 'GPU motion graph checksum mismatch'}
if((Get-FileHash 'tools\motion\motion-flow.onnx').Hash -ne 'ba29c0ca112522dc0901b8d8113d2920bfa760cbfe9698f1e95ee189dd3b5e88'){throw 'GPU motion graph checksum mismatch'}
if(!(Test-Path -LiteralPath "$kit\motion.exe") -or
    (Get-Item 'tools\motion-engine.c').LastWriteTimeUtc -gt (Get-Item "$kit\motion.exe").LastWriteTimeUtc -or
    (Get-Item 'tools\motion-pack.h').LastWriteTimeUtc -gt (Get-Item "$kit\motion.exe").LastWriteTimeUtc -or
    (Get-Item 'tools\motion-dx.h').LastWriteTimeUtc -gt (Get-Item "$kit\motion.exe").LastWriteTimeUtc){
  . "$PSScriptRoot\zig.ps1"
  & $zig cc -target x86_64-windows-gnu -O3 -Wno-macro-redefined -s "-I$kit\sdk\build\native\include" tools/motion-engine.c -o "$kit\motion.exe"
  if($LASTEXITCODE){throw 'Motion engine build failed'}
}
Copy-Item -LiteralPath "$kit\motion.exe","$kit\directml\bin\x64-win\DirectML.dll",'tools\motion\motion.onnx','tools\motion\motion-gpu.onnx','tools\motion\motion-features.onnx','tools\motion\motion-flow.onnx' -Destination "$Target\motion" -Force
Copy-Item -Path "$kit\sdk\runtimes\win-x64\native\*.dll" -Destination "$Target\motion" -Force
Copy-Item -LiteralPath "$kit\sdk\LICENSE" -Destination "$Target\licenses\onnxruntime-dml.txt" -Force
Copy-Item -LiteralPath "$kit\sdk\ThirdPartyNotices.txt" -Destination "$Target\licenses\onnxruntime-dml-notices.txt" -Force
Copy-Item -LiteralPath "$kit\directml\LICENSE.txt" -Destination "$Target\licenses\DirectML.txt" -Force
Copy-Item -LiteralPath "$kit\directml\ThirdPartyNotices.txt" -Destination "$Target\licenses\DirectML-notices.txt" -Force
Copy-Item -LiteralPath 'tools\motion\Practical-RIFE.txt' -Destination "$Target\licenses" -Force
