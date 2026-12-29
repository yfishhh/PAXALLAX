$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
New-Item -ItemType Directory -Path 'build\testapp' -Force | Out-Null
$target='build\testapp\TripoBridge.exe'
$flags=@('/nologo','/target:exe','/main:Tideframe.TripoBridgeHost','/platform:x64','/optimize+','/codepage:65001',
    '/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll','/reference:System.Windows.Forms.dll',"/out:$target")
foreach($file in @('Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll')){
    $flags+="/reference:build\sdk\lib\net462\$file"
}
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" @flags /reference:System.Security.dll native\App.cs native\Tripo.cs native\MediaShelf.cs native\Encoder.cs native\Speech.cs native\Retiming.cs native\Matte.cs native\Motion.cs native\Depth.cs native\ProjectTransfer.cs native\ProjectPackage.cs native\ShotLibrary.cs native\RenderQueue.cs native\NativePreview.cs native\PreviewCache.cs tests\TripoBridge.cs
if ($LASTEXITCODE -ne 0){throw 'Tripo bridge compilation failed'}
& $target
if($LASTEXITCODE){throw 'Tripo bridge check failed'}
