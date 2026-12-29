param([string]$Target,[switch]$Rebuild)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$kit=Join-Path $root 'build\gpu-tools'
$out=Join-Path $root 'build\gpu'
$lib=Join-Path $out 'PaxRender.dll'
$lock=Join-Path $out 'build.json'
New-Item -ItemType Directory -Path $kit,$out -Force | Out-Null
$keys=(& node tools/dx/fingerprint.mjs | ConvertFrom-Json)
if($LASTEXITCODE -or !$keys.library){throw 'Unable to identify shader inputs'}
if(!$Rebuild -and (Test-Path -LiteralPath $lock)){
  $saved=Get-Content -LiteralPath $lock -Raw | ConvertFrom-Json
}
function Test-ExistingBuild($File,$Hash){
  if(!$Hash -or !(Test-Path -LiteralPath $File -PathType Leaf)){return $false}
  return (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash -eq $Hash
}
if($keys.library -ne $saved.library -or !(Test-ExistingBuild $lib $saved.dll)){
  . "$PSScriptRoot\zig.ps1"
  $env:ZIG_GLOBAL_CACHE_DIR=Join-Path $kit 'zig-cache'
  $env:ZIG_LOCAL_CACHE_DIR=Join-Path $kit 'zig-local'
  $header=Join-Path $out 'shaders.h'
  $compiler=Join-Path $kit 'compile.exe'
  $cross=Join-Path $kit 'spirv-cross.exe'
  $tag='vulkan-sdk-1.4.304.0'
  if($keys.shaders -ne $saved.shaders -or !(Test-ExistingBuild $header $saved.header)){
    Copy-Item -LiteralPath tools/dx/package.json,tools/dx/package-lock.json -Destination $kit -Force
    & npm.cmd ci --prefix $kit --ignore-scripts --no-audit --no-fund --prefer-offline
    if($LASTEXITCODE){throw 'Shader dependencies unavailable'}
    if($saved.tag -ne $tag -or !(Test-ExistingBuild $cross $saved.cross)){
      $zip=Join-Path $kit "SPIRV-Cross-$tag.zip"
      if(!(Test-Path -LiteralPath $zip)){
        Invoke-WebRequest -UseBasicParsing -Uri "https://codeload.github.com/KhronosGroup/SPIRV-Cross/zip/refs/tags/$tag" -OutFile $zip -TimeoutSec 180
      }
      if(!(Test-ExistingBuild $zip 'AED2D47BB5872969CAD6C3E554C9EF8D0D1071F460DF6542D1CC498B1F3DFCFE')){
        throw 'SPIRV-Cross archive checksum mismatch'
      }
      Expand-Archive -LiteralPath $zip -DestinationPath $kit -Force
      Push-Location -LiteralPath (Join-Path $kit "SPIRV-Cross-$tag")
      try{
        & $zig c++ -std=c++14 -O1 -g0 -s -DNDEBUG main.cpp spirv_cfg.cpp spirv_cross.cpp spirv_cpp.cpp spirv_cross_parsed_ir.cpp spirv_cross_util.cpp spirv_glsl.cpp spirv_hlsl.cpp spirv_msl.cpp spirv_parser.cpp spirv_reflect.cpp -o $cross
        if($LASTEXITCODE){throw 'SPIRV-Cross build failed'}
      }finally{Pop-Location}
    }
    if($keys.compiler -ne $saved.compiler -or !(Test-ExistingBuild $compiler $saved.fxc)){
      & $zig c++ -std=c++17 -O2 -s -DNDEBUG tools/dx/compile.cpp -o $compiler -ld3dcompiler_47
      if($LASTEXITCODE){throw 'HLSL compiler build failed'}
    }
    & node tools/dx/translate.mjs $kit $out
    if($LASTEXITCODE){throw 'HLSL generation failed'}
    $list=(Get-Content -LiteralPath "$out\layout.json" -Raw | ConvertFrom-Json).list
    $ids=@($list | ForEach-Object {if($_.vertex){'v'+$_.name}else{'p'+$_.name}})
    Copy-Item -LiteralPath 'native/gpu/display.hlsl' -Destination $out -Force
    Copy-Item -LiteralPath 'native/gpu/video.hlsl' -Destination $out -Force
    $ids+=@('pdisplay','pvideo')
    Push-Location -LiteralPath $out
    try{
      & $compiler @ids
      if($LASTEXITCODE){throw 'Shader Model 5 compilation failed'}
    }finally{Pop-Location}
    & node tools/dx/pack.mjs $out
    if($LASTEXITCODE){throw 'Shader packing failed'}
  }
  & $zig c++ -std=c++17 -O2 -s -DNDEBUG -shared "-I$out" native/gpu/renderer.cpp -o $lib -ld3d11 -ldxgi -luser32 -lole32 -luuid
  if($LASTEXITCODE){throw 'Direct3D renderer build failed'}
  $record=@{
    tag=$tag;library=$keys.library;compiler=$keys.compiler;shaders=$keys.shaders
    dll=(Get-FileHash -LiteralPath $lib).Hash;header=(Get-FileHash -LiteralPath $header).Hash
  }
  if(Test-Path -LiteralPath $compiler){$record.fxc=(Get-FileHash -LiteralPath $compiler).Hash}
  if(Test-Path -LiteralPath $cross){$record.cross=(Get-FileHash -LiteralPath $cross).Hash}
  $record | ConvertTo-Json | Set-Content -LiteralPath $lock -Encoding ASCII
}
if($Target){Copy-Item -LiteralPath $lib -Destination $Target -Force}
Write-Output "Direct3D 11 renderer ready at $lib"
