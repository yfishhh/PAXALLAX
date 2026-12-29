$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$source=(Resolve-Path 'build\testapp').Path
$folder=Join-Path (Resolve-Path 'build').Path ('package-test-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $folder,"$folder\A","$folder\B" | Out-Null
& node tests/model-files.mjs
if($LASTEXITCODE){throw 'Model fixtures failed'}
Copy-Item -Path "$source\*.dll","$source\StudioTest.exe","$source\ui","$source\tiles.gltf","$source\mesh 1.bin","$source\satin.obj","$source\satin.mtl","$source\model-tex.png" -Destination $folder -Recurse
Copy-Item -LiteralPath 'tests\fixtures\model-tex.png' -Destination "$folder\A\art.png"
Copy-Item -LiteralPath "$source\ui\icon.png" -Destination "$folder\B\art.png"
New-Item -ItemType Directory -Path "$folder\encoder"|Out-Null
Copy-Item -Path "$source\encoder\ffprobe.exe","$source\encoder\*.dll" -Destination "$folder\encoder"
& "$source\encoder\ffmpeg.exe" -loglevel error -f lavfi -i 'testsrc2=size=640x360:duration=1:rate=30' -c:v libx264 -pix_fmt yuv420p "$folder\clip.mp4"
& "$source\encoder\ffmpeg.exe" -loglevel error -f lavfi -i 'anullsrc=r=48000:cl=mono' -t 1 "$folder\beep.wav"
function Test-CollectedFolder([string]$Phase){
  [IO.File]::WriteAllText("$folder\report.log",'')
  $body=[IO.File]::ReadAllText((Resolve-Path 'tests/package-native.js'))
  [IO.File]::WriteAllText("$folder\native.js","window.relocated=$Phase;"+$body)
  $proc=Start-Process -FilePath "$folder\StudioTest.exe" -WorkingDirectory $folder -WindowStyle Hidden -PassThru
  if(!$proc.WaitForExit(85000)){throw 'Package test timed out'}
  Get-Content -LiteralPath "$folder\report.log" -Encoding UTF8 -Tail 4
  if(!(Select-String -LiteralPath "$folder\report.log" -Pattern 'SUCCESS' -Quiet)){throw 'Package test failed'}
}
Test-CollectedFolder 'false'
$packs=@(Get-ChildItem -LiteralPath "$folder\collected" -Directory)
if($packs.Count -ne 2){throw 'Destination conflict'}
foreach($pack in $packs){
  $hashes=Get-Content -LiteralPath (Join-Path $pack.FullName 'Media.sha256') -Encoding UTF8
  if($hashes.Count -ne 10){throw ('Expected six files plus four model companions, got '+$hashes.Count)}
  foreach($line in $hashes){
    $digest,$relative=$line -split '  ',2
    if((Get-FileHash -LiteralPath (Join-Path $pack.FullName $relative)).Hash -ne $digest){throw 'Checksum mismatch'}
  }
}
Copy-Item -LiteralPath $packs[0].FullName -Destination "$folder\Moved" -Recurse
Test-CollectedFolder 'true'
Write-Output 'PASS collect, name conflicts, deduplication, OBJ, glTF, relocation and resave'
