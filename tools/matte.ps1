param([string]$Target='PAXALLAX3.0')
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$kit=Join-Path (Split-Path -Parent $PSScriptRoot) 'build\matte-kit'
New-Item -ItemType Directory -Path $kit,"$Target\matte","$Target\licenses" -Force | Out-Null
function Get-MatteAsset([string]$File,[string]$Uri,[string]$Digest){
  $path=Join-Path $kit $File
  if(!(Test-Path -LiteralPath $path) -or (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $Digest){
    $tmp=$path+'.partial'
    Invoke-WebRequest -UseBasicParsing -Uri $Uri -OutFile $tmp -TimeoutSec 900
    if((Get-FileHash -Algorithm SHA256 -LiteralPath $tmp).Hash -ne $Digest){throw "Matte asset failed verification: $File"}
    Move-Item -LiteralPath $tmp -Destination $path -Force
  }
}
$base='https://huggingface.co/Xenova/slimsam-77-uniform/resolve/5850ab45f587c112167512ffef949107115e26a0/onnx/'
Get-MatteAsset 'vision_encoder.onnx' ($base+'vision_encoder.onnx?download=true') '9f8433273a6750b587779baa0cf5508111001bf7e7acfcf585d370139fd366d0'
Get-MatteAsset 'prompt_encoder_mask_decoder.onnx' ($base+'prompt_encoder_mask_decoder.onnx?download=true') 'f4514391764fbd56e08e119060d874ecd7d52994bfb1968af159e12d4943b5bb'
Get-MatteAsset 'SlimSAM-license' 'https://raw.githubusercontent.com/czg1225/SlimSAM/master/LICENSE' 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4'
Get-MatteAsset 'runtime.zip' 'https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/1.23.2/microsoft.ml.onnxruntime.1.23.2.nupkg' '25fe172f7fcdf34f2b5b02c8b997f6b88abc282956849d4af4335af23d0c4e4a'
if(!(Test-Path "$kit\sdk\runtimes\win-x64\native\onnxruntime.dll")){
  Expand-Archive -LiteralPath "$kit\runtime.zip" -DestinationPath "$kit\sdk" -Force
}
if(!(Test-Path "$kit\matte.exe") -or (Get-Item 'tools\matte-engine.c').LastWriteTimeUtc -gt (Get-Item "$kit\matte.exe").LastWriteTimeUtc){
  . "$PSScriptRoot\zig.ps1"
  & $zig cc -target x86_64-windows-gnu -O3 -Wno-macro-redefined -s "-I$kit\sdk\build\native\include" tools/matte-engine.c -o "$kit\matte.exe"
  if($LASTEXITCODE){throw 'Matte helper build failed'}
}
foreach ($name in 'vision_encoder.onnx','prompt_encoder_mask_decoder.onnx','matte.exe'){
  Copy-Item -LiteralPath "$kit\$name" -Destination "$Target\matte" -Force
}
Copy-Item -LiteralPath "$kit\sdk\runtimes\win-x64\native\onnxruntime.dll" -Destination "$Target\matte" -Force
Copy-Item -LiteralPath "$kit\sdk\LICENSE" -Destination "$Target\licenses\onnxruntime.txt" -Force
Copy-Item -LiteralPath "$kit\sdk\ThirdPartyNotices.txt" -Destination "$Target\licenses\onnxruntime-notices.txt" -Force
Copy-Item -LiteralPath "$kit\SlimSAM-license" -Destination "$Target\licenses\SlimSAM.txt" -Force

