# Isolated desktop test for the source chooser and same-frame Direct3D undo.
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$ffmpeg=(Resolve-Path 'build\testapp\encoder\ffmpeg.exe').Path
$folder=Join-Path (Resolve-Path 'build').Path ('source-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $folder | Out-Null
$paths=@()
# Identical frame rates, codecs and dimensions deliberately exercise cache
# invalidation by asset identity, even when the timeline time never moves.
foreach($color in @('red','blue')){
    $path=Join-Path $folder ($color+'.mp4')
    $inputSource='color=c='+$color+':size=640x360:rate=30:duration=2'
    & $ffmpeg -hide_banner -loglevel error -f lavfi -i $inputSource -an -c:v libx264 -pix_fmt yuv420p -colorspace bt709 -g 15 -bf 2 $path
    if($LASTEXITCODE){throw 'Unable to generate test footage'}
    $paths+=$path
}
$json=ConvertTo-Json -InputObject $paths -Compress
& "$PSScriptRoot\dx-native.ps1" -Script 'source-native.js' -Media -Parameters "window.sources=$json"
