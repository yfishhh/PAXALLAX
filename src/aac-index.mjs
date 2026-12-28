// A narrow fast path for continuous AAC-LC. A single zero-based edit
// at unit rate can simply trim the end. Other edits, multiple tracks or
// discontinuities remain on the platform's normal media clock.
export function aacIndex(file,info){
  const track=info.audioTracks?.[0]
  if(!track||info.audioTracks.length!==1||track.codec!=='mp4a.40.2'||track.edits?.length>1)return
  const hz=track.audio?.sample_rate,channels=track.audio?.channel_count
  if((hz!==44100&&hz!==48000)||track.timescale!==hz||![1,2].includes(channels))return
  const samples=file.getTrackById(track.id)?.samples,n=samples?.length
  if(!n||n>300000||n!==track.nb_samples)return
  const entry=samples[0].description
  const d=entry?.esds?.esd?.descs?.find(o=>o.tag===4)?.descs?.find(o=>o.tag===5)?.data
  // Regular 1024-sample frames. Accept a plain AudioSpecificConfig or
  // the equivalent explicit "SBR absent" sync extension.
  const config=2<<11|(hz===48000?3:4)<<7|channels<<3
  if(!d||(d[0]<<8|d[1])!==config)return
  if(d.length!==2&&!(d.length===5&&d[2]===86&&d[3]===229&&d[4]===0))return
  const offset=new Float64Array(n),size=new Uint16Array(n)
  for(let i=0;i<n;i++){
    const s=samples[i]
    if(s.description!==entry||!Number.isSafeInteger(s.offset)||s.offset<0||!Number.isInteger(s.size)||
      s.size<=0||s.size>65535||!Number.isFinite(s.cts)||s.cts!==s.dts||Math.abs(s.cts-1024*i)>hz*.01||
      i&&s.offset<offset[i-1]+size[i-1])return
    offset[i]=s.offset;size[i]=s.size
  }
  const end=track.duration,tail=samples[n-1]
  if(!Number.isSafeInteger(end)||end<=(n-1)*1024||end>n*1024+hz*.01||
    tail.duration!=null&&Math.abs(tail.cts+tail.duration-end)>1)return
  let count=Math.min(n*1024,end)
  const edit=track.edits?.[0]
  if(edit){
    if(edit.media_time!==0||edit.media_rate_integer!==1||edit.media_rate_fraction!==0||
      !Number.isSafeInteger(info.timescale)||info.timescale<=0||!Number.isSafeInteger(edit.segment_duration)||
      edit.segment_duration<=0||!Number.isSafeInteger(edit.segment_duration*hz))return
    const length=Math.round(edit.segment_duration*hz/info.timescale)
    if(length<=0||length>count)return
    count=length
  }
  const packets=Math.ceil(count/1024)
  return {offset:offset.subarray(0,packets),size:size.subarray(0,packets),samples:count,config:{codec:track.codec,sampleRate:hz,numberOfChannels:channels,description:new Uint8Array(d)}}
}
