param([string]$Target='PAXALLAX3.2')
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$kit=Join-Path (Split-Path -Parent $PSScriptRoot) 'build\voice-kit'
New-Item -ItemType Directory -Path $kit -Force | Out-Null
function Get-VoiceAsset([string]$File,[string]$Uri,[string]$Digest){
  $path=Join-Path $kit $File
  if(!(Test-Path -LiteralPath $path) -or (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $Digest){
    $tmp=$path+'.partial'
    Invoke-WebRequest -UseBasicParsing -Uri $Uri -OutFile $tmp -TimeoutSec 2400
    if((Get-FileHash -Algorithm SHA256 -LiteralPath $tmp).Hash -ne $Digest){throw "Speech asset failed verification: $File"}
    Move-Item -LiteralPath $tmp -Destination $path -Force
  }
}
Get-VoiceAsset 'whisper.zip' 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.4/whisper-bin-x64.zip' '74f973345cb52ef5ba3ec9e7e7af8e48cc8c71722d1528603b80588a11f82e3e'
$model='ggml-large-v3-turbo-q5_0.bin'
$digest='394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2'
Get-VoiceAsset $model ('https://huggingface.co/ggerganov/whisper.cpp/resolve/main/'+$model+'?download=true') $digest
Get-VoiceAsset 'whisper.cpp.txt' 'https://raw.githubusercontent.com/ggml-org/whisper.cpp/v1.8.4/LICENSE' '94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d'
Get-VoiceAsset 'Whisper-model.txt' 'https://raw.githubusercontent.com/openai/whisper/main/LICENSE' 'b5d65a59060e68c4ff940e1eddfa6f94b2d68fdf58ed7f4dd57721c997e35e9d'
Expand-Archive -LiteralPath "$kit\whisper.zip" -DestinationPath "$kit\runtime" -Force
New-Item -ItemType Directory -Force -Path "$Target\speech","$Target\licenses" | Out-Null
foreach ($name in 'whisper.cpp.txt','Whisper-model.txt'){Copy-Item -LiteralPath "$kit\$name" -Destination "$Target\licenses" -Force}
foreach ($name in 'whisper-cli.exe','whisper.dll','ggml-base.dll','ggml-cpu.dll','ggml.dll'){
  Copy-Item -LiteralPath "$kit\runtime\Release\$name" -Destination "$Target\speech" -Force
}
if(!(Test-Path -LiteralPath "$Target\speech\$model") -or (Get-FileHash -LiteralPath "$Target\speech\$model" -Algorithm SHA256).Hash -ne $digest){
  Copy-Item -LiteralPath "$kit\$model" -Destination "$Target\speech" -Force
}
