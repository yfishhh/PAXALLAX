// A tap on the packets the current on-demand video sample *already* needs.
// This component has no URL, clock, decoder or file access. The normal
// decoder remains the source of truth on seek and for unsupported media.
const limit=12*1024*1024,tag=0x31435641
let sequence=1
function prefix(description){
  if(!description)return
  const data=new Uint8Array(description)
  if(data.length<12||data.length>65536||data[0]!==1||data[4]!==255)return
  const parts=[]
  let at=6,n=data[5]&31
  for(const kind of [7,8]){
    if(!n||n>16)return
    for(let i=0;i<n;i++){
      const size=data[at]*256+data[at+1]
      at+=2
      if(!size||at+size>data.length||(data[at]&31)!==kind)return
      parts.push(new Uint8Array([0,0,0,1]),data.subarray(at,at+size))
      at+=size
    }
    if(kind===7)n=data[at++]
  }
  const header=new Uint8Array(parts.reduce((a,b)=>a+b.length,0))
  let to=0
  for(const part of parts){header.set(part,to);to+=part.length}
  return header
}
function annexB(chunk,extra){
  const start=extra?.byteLength||0
  if(!chunk.length||chunk.length+start>limit)return
  const out=new Uint8Array(chunk.length+start)
  if(extra)out.set(extra)
  out.set(chunk,start)
  const words=new DataView(out.buffer)
  for(let i=start;i<out.length;){
    if(i>out.length-5)return
    const len=words.getUint32(i)
    if(!len||i+4+len>out.length)return
    words.setUint32(i,1)
    i+=4+len
  }
  return out
}
export function retainPacket(reader,t,index,data){
  if(!reader.directVideo||reader.videoBlocked)return
  const key=index===t.key[index]
  let q=reader.avc
  if(!q||q.next!==index||q.list.length>=48||q.size+data.byteLength>limit){
    reader.avc=null
    if(!key)return
    const {codedWidth:w,codedHeight:h,codec,colorSpace:c}=t.config
    if(!/^avc1\.(42|4d|64)/i.test(codec)||w*h<2e6||w>4096||h>2304||w%2||h%2||
        c?.matrix!=='bt709'||c?.primaries!=='bt709'||c?.transfer!=='bt709'||c.fullRange!==false)return
    const extra=prefix(t.config.description)
    if(!extra)return
    q=reader.avc={w,h,extra,id:sequence++,list:[],size:0}
  }
  const sample=annexB(data,key?q.extra:null)
  if(!sample||q.size+sample.length>limit){reader.avc=null;return}
  q.list.push({index,rank:t.rank[index],key,sample})
  q.size+=sample.length;q.next=index+1
}
export function takePackets(reader,source){
  const q=reader?.avc,v=source?._frame
  if(!q||!v||reader.videoBlocked||source._pair||v.format!=='NV12'||v.rotation||v.flip)return
  const {w,h,id}=q,rect=v.visibleRect,c=v.colorSpace,rank=reader.currentSample
  if(rect?.x!==0||rect?.y!==0||rect.width!==w||rect.height!==h||v.displayWidth!==w||v.displayHeight!==h||
    c?.matrix!=='bt709'||c.primaries!=='bt709'||c.transfer!=='bt709'||c.fullRange!==false||
    !Number.isInteger(rank)||v.timestamp!==reader.table.pts[reader.table.order[rank]])return
  if(q.rank===rank&&!q.list.length)return
  q.rank=rank
  const list=q.list
  q.list=[];q.size=0
  return {id,w,h,rank,list,tail:!!reader.flushed}
}
export function writePackets(dst,{id,w,h,rank,tail,list}){
  const d=new Uint32Array(dst.buffer,dst.byteOffset,dst.byteLength>>>2)
  d.set([tag,id,w,h,rank,tail?1:0,list.length])
  let off=7
  for(const {index,rank,key,sample} of list){
    d.set([index,rank,key?1:0,sample.length],off)
    off+=4
    dst.set(sample,4*off)
    off+=(sample.length+3)>>>2
  }
  return off*4
}
