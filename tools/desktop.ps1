param(
    [switch]$Test,
    [switch]$SkipWeb,
    [switch]$SkipDirectX,
    [string]$EncoderDir,
    [switch]$Full,
    [switch]$Speech,
    [switch]$Matte,
    [switch]$Motion,
    [switch]$Depth
)
# npm can inherit a PowerShell 7 module path when invoking Windows
# PowerShell 5.1. Load this process's own Utility and Archive modules.
$env:PSModulePath=(Join-Path $PSHOME 'Modules')+[IO.Path]::PathSeparator+$env:PSModulePath
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$target=if($Test){'build\testapp'}else{'PAXALLAX3.2'}
if(!$EncoderDir -and $env:PAXALLAX_ENCODER_DIR){$EncoderDir=$env:PAXALLAX_ENCODER_DIR}
if($EncoderDir){
    $EncoderDir=(Resolve-Path -LiteralPath $EncoderDir).Path
    foreach($file in @('bin\ffmpeg.exe','bin\ffprobe.exe','LICENSE.txt')){
        if(!(Test-Path -LiteralPath (Join-Path $EncoderDir $file) -PathType Leaf)){
            throw "EncoderDir must contain $file"
        }
    }
}
if($Full -and !$EncoderDir -and !(Test-Path -LiteralPath "$target\encoder\ffmpeg.exe")){
    throw 'Supply -EncoderDir with your FFmpeg build for -Full. See docs/BUILD.md.'
}
if($Motion -or $Depth -or $Full){
    $models=@('motion\motion.onnx','motion\motion-gpu.onnx','motion\motion-features.onnx','motion\motion-flow.onnx')
    if($Depth -or $Full){$models+='depth\depth-v2-small.onnx'}
    foreach($name in $models){
        if(!(Test-Path -LiteralPath (Join-Path $PSScriptRoot $name) -PathType Leaf)){
            throw "Missing tools\$name. Prepare the optional graphs as described in docs/BUILD.md."
        }
    }
}
New-Item -ItemType Directory -Path build,"$target\licenses","$target\encoder" -Force | Out-Null
if(!$SkipWeb){
    if($Test){& node tools/build.mjs --test}else{& node tools/build.mjs}
    if($LASTEXITCODE){throw 'Web build failed'}
}
if($Test -and !$SkipWeb){
    New-Item -ItemType Directory -Path "$target\ui" -Force | Out-Null
    Copy-Item -Path 'build\test-ui\*' -Destination "$target\ui" -Recurse -Force
}
if(!(Test-Path -LiteralPath "$target\ui\studio.js")){throw 'Build the UI first.'}
$version='1.0.4402.50'
$hash='CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
if(!(Test-Path -LiteralPath 'build\webview2.zip')){
    Invoke-WebRequest -UseBasicParsing -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile 'build\webview2.zip'
}
if((Get-FileHash -LiteralPath 'build\webview2.zip').Hash -ne $hash){throw 'WebView2 SDK checksum mismatch'}
if(!(Test-Path 'build\sdk\lib\net462\Microsoft.Web.WebView2.Core.dll')){Expand-Archive -LiteralPath 'build\webview2.zip' -DestinationPath 'build\sdk' -Force}
if($EncoderDir){
    foreach($item in (Get-ChildItem -LiteralPath "$EncoderDir\bin" -File)){
        if($item.Name -in @('ffmpeg.exe','ffprobe.exe') -or $item.Extension -eq '.dll'){
            Copy-Item -LiteralPath $item.FullName -Destination "$target\encoder" -Force
        }
    }
    Copy-Item -LiteralPath "$EncoderDir\LICENSE.txt" -Destination "$target\licenses\FFmpeg.txt" -Force
}
# Only attach the bundled encoder notices to the matching release build.
if(Test-Path -LiteralPath "$target\encoder\ffmpeg.exe"){
    $manifest=Get-Content -LiteralPath 'docs\encoder-notices\pax3.json' -Raw | ConvertFrom-Json
    $match=$true
    foreach($item in $manifest.PSObject.Properties){
        if(!$item.Name.StartsWith('encoder/')){continue}
        $bin=Join-Path $target $item.Name
        if(!(Test-Path -LiteralPath $bin) -or (Get-FileHash -LiteralPath $bin -Algorithm SHA256).Hash -ne $item.Value){$match=$false;break}
    }
    if($match){
        Get-ChildItem -LiteralPath 'docs\encoder-notices' -Filter '*.txt' -File | Copy-Item -Destination "$target\licenses" -Force
    }
}
if(!$SkipDirectX){& "$PSScriptRoot\gpu.ps1" -Target $target}
if($Speech -or $Full){& "$PSScriptRoot\voice.ps1" -Target $target}
if($Matte -or $Full){& "$PSScriptRoot\matte.ps1" -Target $target}
if($Motion -or $Depth -or $Full){& "$PSScriptRoot\motion.ps1" -Target $target}
if($Depth -or $Full){& "$PSScriptRoot\depth.ps1" -Target $target}
$exe=if($Test){'StudioTest.exe'}else{'PAXALLAX3.2.exe'}
$flags=@('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/win32manifest:native\app.manifest','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll','/reference:System.Windows.Forms.dll',"/out:$target\$exe")
if(Test-Path 'build\icon.ico') {$flags+='/win32icon:build\icon.ico'}
foreach($file in @('Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll')){
    Copy-Item -LiteralPath "build\sdk\lib\net462\$file" -Destination $target -Force
    $flags+="/reference:$target\$file"
}
Copy-Item -LiteralPath 'build\sdk\runtimes\win-x64\native\WebView2Loader.dll' -Destination $target -Force
foreach ($notice in @('LICENSE','NOTICE')){Copy-Item -LiteralPath "build\sdk\$notice.txt" -Destination "$target\licenses\WebView2-$notice.txt" -Force}
if ($Test) {$flags+='/define:TEST','tests\Native.cs'}
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" @flags /reference:System.Security.dll native\App.cs native\Tripo.cs native\MediaShelf.cs native\Encoder.cs native\Speech.cs native\Retiming.cs native\Matte.cs native\Motion.cs native\Depth.cs native\ProjectTransfer.cs native\ProjectPackage.cs native\ShotLibrary.cs native\RenderQueue.cs native\NativePreview.cs native\PreviewCache.cs
if ($LASTEXITCODE -ne 0) {throw 'Desktop build failed'}
foreach($name in @('LICENSE','LICENSE.zh-CN.md','THIRD_PARTY.md')){
    Copy-Item -LiteralPath $name -Destination "$target\licenses" -Force
}
Copy-Item -LiteralPath "docs\组件与许可.txt" -Destination "$target\licenses\CREDITS.txt" -Force
Write-Output (Resolve-Path -LiteralPath "$target\$exe").Path
if(!(Test-Path -LiteralPath "$target\encoder\ffmpeg.exe")){
    Write-Warning 'FFmpeg is absent. Use -EncoderDir for movie export, waveform analysis and media conversion.'
}
