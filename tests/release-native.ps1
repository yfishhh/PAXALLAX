param([string]$AppDirectory='PAXALLAX3.2')
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$source=(Resolve-Path -LiteralPath $AppDirectory).Path
$folder=Join-Path (Get-Location) ('build\shipping-test32-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
Write-Output $folder
New-Item -ItemType Directory -Path $folder -Force | Out-Null
$exe=Join-Path $folder 'ShipTest.exe'
$flags=@('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/win32manifest:native\app.manifest','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll','/reference:System.Windows.Forms.dll',"/out:$exe",'/define:TEST')
foreach($dll in @('Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll')){
  Copy-Item -LiteralPath (Join-Path $source $dll) -Destination $folder -Force
  $flags+="/reference:$folder\$dll"
}
Copy-Item -LiteralPath "$source\WebView2Loader.dll" -Destination $folder -Force
Copy-Item -LiteralPath "$source\PaxRender.dll" -Destination $folder -Force
Copy-Item -LiteralPath "$source\ui","$source\encoder" -Destination $folder -Recurse -Force
New-Item -ItemType Directory -Path "$folder\motion" -Force | Out-Null
foreach($file in @('depth.exe','depth-v2-small.onnx','DirectML.dll','onnxruntime.dll','onnxruntime_providers_shared.dll')){
  Copy-Item -LiteralPath "$source\motion\$file" -Destination "$folder\motion" -Force
}
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" @flags /reference:System.Security.dll native\App.cs native\Tripo.cs native\MediaShelf.cs native\Encoder.cs native\Speech.cs native\Retiming.cs native\Matte.cs native\Motion.cs native\Depth.cs native\ProjectTransfer.cs native\ProjectPackage.cs native\ShotLibrary.cs native\RenderQueue.cs native\NativePreview.cs native\PreviewCache.cs tests\Release.cs
if($LASTEXITCODE -ne 0){throw 'Cannot build the isolated QA host'}
[IO.File]::WriteAllText("$folder\report.log",'')
$proc=Start-Process -FilePath $exe -WorkingDirectory $folder -WindowStyle Hidden -PassThru
if(!$proc.WaitForExit(115000)){throw 'Production WebView2 smoke timed out'}
Get-Content -LiteralPath "$folder\report.log"
if (!(Select-String -LiteralPath "$folder\report.log" -Pattern 'SUCCESS' -Quiet)){throw 'Windows production recovery test failed'}
