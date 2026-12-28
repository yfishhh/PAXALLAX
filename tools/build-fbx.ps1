$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
. "$PSScriptRoot\zig.ps1"
$opt=@('cc','-target','wasm32-wasi','-O3','-DNDEBUG','-DUFBX_NO_STDIO','-DUFBX_NO_SUBDIVISION','-DUFBX_NO_TESSELLATION','-ffunction-sections','-fdata-sections','-mexec-model=reactor')
& $zig @opt -c tools/ufbx/ufbx.c -o build/rig-tools/ufbx.o
if($LASTEXITCODE){throw 'ufbx failed to compile'}
& $zig @opt '-Wl,-z,stack-size=2097152' '-Wl,--strip-all' tools/fbx-bridge.c build/rig-tools/ufbx.o -o build/rig-tools/fbx.wasm
if($LASTEXITCODE){throw 'Failed to link fbx.wasm'}
Copy-Item -LiteralPath 'build/rig-tools/fbx.wasm' -Destination src/fbx.wasm -Force
& node tests/rig-reference.mjs
if($LASTEXITCODE){throw 'The decoder failed the reference pose checks.'}

