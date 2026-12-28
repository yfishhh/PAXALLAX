import {aacIndex} from './aac-index.mjs'
import {createFile,DataStream,Endianness,Box,BoxParser} from 'mp4box'

// Playback uses the track matrices, edit lists, sample descriptions and
// timestamps. It never consumes user metadata. Some editing suites store
// legacy four-byte QuickTime tags (©TIM, ©TSC, ©TSZ) inside udta which the
// generic nested-box parser rejects, losing even a perfectly valid stbl.
// Register a leaf only in this dedicated worker. The parser still checks the
// outside box boundary, and the original file/offsets are never modified.
BoxParser.box.udta=class UserMetadata extends Box{
  static fourcc='udta'
  parse(stream){stream.seek(this.start+this.size)}
}

// Parse only the movie index. The UI thread fetches bounded byte ranges as
// some WebView hosts only resolve local project URLs in the main document.
function index(file,info){
  const track=info.videoTracks[0]
  if(!track||info.isFragmented||!track.nb_samples||track.nb_samples>1200000||info.videoTracks.length!==1)throw Error('unsupported track layout')
  const node=file.getTrackById(track.id),samples=node.samples,entry=samples[0].description
  const {matrix}=node.tkhd,rate=track.timescale,n=samples.length
  if(matrix&&(matrix[0]!==65536||matrix[4]!==65536||matrix[1]||matrix[3]))throw Error('rotated plate')
  if(!samples[0].is_sync||rate<=0||track.edits?.length>1)throw Error('complex start')
  const edit=track.edits?.[0]
  if(edit&&(edit.media_time<0||edit.media_rate_integer!==1||edit.media_rate_fraction))throw Error('edit rate')
  const shift=edit?.media_time??0,config={codec:track.codec,codedWidth:track.video.width,codedHeight:track.video.height}
  const header=entry.avcC||entry.hvcC||entry.av1C
  if(header){
    const stream=new DataStream(undefined,0,Endianness.BIG_ENDIAN)
    header.write(stream)
    config.description=stream.buffer.slice(8,stream.position)
  }
  if(!/^(avc[13]|hvc1|hev1|av01|vp09)\./.test(config.codec))throw Error('not a supported codec')
  const pts=new Float64Array(n),offset=new Float64Array(n),size=new Uint32Array(n),key=new Uint32Array(n),order=new Uint32Array(n),rank=new Uint32Array(n)
  for(let i=0,last=0;i<n;i++){
    const s=samples[i]
    if(s.description!==entry||!Number.isSafeInteger(s.offset)||s.offset<0||!s.size||s.size>33554432||!Number.isFinite(s.cts))throw Error('unsupported sample')
    if(s.is_sync)last=i
    pts[i]=Math.round((s.cts-shift)*1e6/rate);key[i]=last;order[i]=i
    offset[i]=s.offset;size[i]=s.size
  }
  order.sort((a,b)=>pts[a]-pts[b])
  let inOrder=true
  for(let i=0;i<n;i++){
    rank[order[i]]=i
    if(order[i]!==i)inOrder=false
    if(i&&pts[order[i-1]]>=pts[order[i]])throw Error('ambiguous timestamps')
  }
  if(Math.abs(pts[order[0]])>2000)throw Error('nonzero start')
  const duration=Math.max(1,Math.round(samples[order[n-1]].duration*1e6/rate))
  return {config,pts,offset,size,key,order,rank,duration,inOrder}
}

let done=false
const file=createFile(false)
const fail=message=>{if(!done)self.postMessage({error:String(message)});done=true}
file.onError=(kind,detail)=>fail(detail||kind)
file.onReady=info=>{
  try{
    const table=index(file,info)
    try{table.audio=aacIndex(file,info)}catch{}
    const buffers=[...Object.values(table),...Object.values(table.audio||{})]
    self.postMessage({table},buffers.filter(ArrayBuffer.isView).map(a=>a.buffer))
    done=true
  }catch(e){fail(e.message)}
}
self.onmessage=({data:{bytes,start}})=>{
  try{
    if(done)return
    bytes.fileStart=start
    const next=file.appendBuffer(bytes)
    if(!done)self.postMessage({next})
  }catch(e){fail(e.message)}
}
