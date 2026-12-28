$module=Join-Path (Split-Path -Parent $PSScriptRoot) 'build\rig-tools'
$zig=Join-Path $module 'node_modules\@ryoppippi\zig-win32-x64\zig.exe'
if(!(Test-Path -LiteralPath $zig)){
  New-Item -ItemType Directory -Force -Path $module|Out-Null
  & npm.cmd install --ignore-scripts --no-audit --no-fund --save-exact --prefix $module '@ryoppippi/zig-win32-x64@0.13.0'
  if($LASTEXITCODE){throw 'Zig install failed'}
}
if((& $zig version) -ne '0.13.0'){throw 'Run the bridge build with Zig 0.13.0.'}

