import {tr} from '../locale/i18n.mjs'
import {sourceTime} from '../retime.mjs'
import {clamp} from '../math.mjs'
export const editable=l=>['image','video'].includes(l?.type)||l?.type==='shape'&&l.board?.blank
export const uid=()=>Math.random().toString(36).slice(2,11)
export function sheet(i=1){
  return {id:uid(),visible:true,locked:false,blend:'source-over',opacity:100,name:tr('纸层')+' '+i,lines:[]}
}
export function createBoard(w,h,blank=false){
  const k=Math.min(1,1136/Math.max(w,h))
  return {version:1,w,h,blank,enabled:true,paper:[sheet()],inkOn:true,cut:{enabled:true,edge:0,feather:1,contrast:15,invert:false,fillHoles:0,spill:0,frames:{},outside:'nearest',w:Math.max(1,Math.round(w*k)),h:Math.max(1,Math.round(h*k))}}
}
export function validateBoard(l){
  const b=l.board
  if(b==null)return
  const invalid=()=>{throw Error('画板数据不完整，无法读取「'+l.name+'」。请尝试恢复自动备份。')}
  const dim=(x,max=32768)=>Number.isInteger(x)&&x>0&&x<=max
  const point=a=>Array.isArray(a)&&a.length>=2&&a.length<=4&&a.every(x=>Number.isFinite(x)&&Math.abs(x)<1000000)
  if(!editable(l)||b.version!==1||!Array.isArray(b.paper)||!b.paper.length||!b.cut||!dim(b.w)||!dim(b.h))invalid()
  for(const s of b.paper){
    if(!s||typeof s.name!=='string'||!Array.isArray(s.lines)||!Number.isFinite(s.opacity)||typeof s.id!=='string')invalid()
    for(const v of s.lines){
      if(!v||typeof v.mode!=='string'||!Number.isFinite(v.size)||v.size<=0||v.size>4096||!Array.isArray(v.pts)||!v.pts.length||!v.pts.every(point))invalid()
      if(v.ref!=null&&!Number.isSafeInteger(v.ref)||v.at!=null&&!Number.isSafeInteger(v.at))invalid()
      if(v.area&&(typeof v.area!=='string'||!dim(v.mw,4096)||!dim(v.mh,4096)))invalid()
      if(v.area)try{unpack(v.area,v.mw,v.mh,true)}catch{invalid()}
    }
  }
  if(!dim(b.cut.w,4096)||!dim(b.cut.h,4096)||!b.cut.frames||typeof b.cut.frames!=='object')invalid()
  if(b.cut.breaks&&(!Array.isArray(b.cut.breaks)||b.cut.breaks.some((x,i,v)=>!Number.isFinite(x)||i&&x<=v[i-1])))invalid()
  for(const [i,f] of Object.entries(b.cut.frames)){
    if(!Number.isSafeInteger(+i)||!f||typeof f.map!=='string'||f.map.length>2*b.cut.w*b.cut.h+50)invalid()
    if(!f.map)invalid()
    try{unpack(f.map,b.cut.w,b.cut.h,true)}catch{invalid()}
    if(f.track&&(!point(f.track)||f.track.length!==2))invalid()
    if(f.cues&&(!Array.isArray(f.cues)||!f.cues.every(point)))invalid()
  }
}
export function base64(bytes){
  let s=''
  for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(s)
}
export const from64=str=>Uint8Array.from(atob(str),c=>c.charCodeAt(0))
// A matte is stored as consecutive zero / one run lengths, with a varint for
// each run. Even very long transparent passages take only a few bytes.
export function pack(mask){
  const out=new Uint8Array(mask.length+9)
  let k=0,n=0,state=0
  function length(){
    while(n>127){out[k++]=128|(n&127);n>>>=7}
    out[k++]=n;n=0
  }
  for(let i=0;i<mask.length;i++){
    const bit=mask[i]>=128?1:0
    if(bit!==state){length();state=bit}
    n++
  }
  length()
  return base64(out.subarray(0,k))
}
export function unpack(map,w,h,check=false){
  const size=w*h,data=check?null:new Uint8Array(size)
  if(!map)return data
  const b=atob(map)
  let k=0,n=0,p=0,value=0
  for(let i=0;i<b.length;i++){
    const a=b.charCodeAt(i)
    n|=(a&127)<<p
    if(a&128){p+=7;if(p>21)throw Error('抠图轮廓无效');continue}
    if(n<0||k+n>size)throw Error('抠图轮廓超出画板')
    if(value&&!check)data.fill(255,k,k+n)
    value=255-value
    k+=n;p=n=0
  }
  if(k!==size||p)throw Error('抠图数据有缺失')
  return data
}
// One drawing lasts the full composition frame when the renderer samples
// between frames. The continuous matte clock still matches the underlying clip.
export function stamp(p,l,f,cut=false){
  if(!cut)f=Math.floor(f+1e-7)
  if(l.type==='video')return Math.round(1e5*sourceTime(p,l,f))
  return cut?0:Math.round(f-l.origin)
}
const indices=new WeakMap()
export function ordered(frames){
  let keys=indices.get(frames)
  if(!keys){keys=Object.keys(frames).map(Number).sort((a,b)=>a-b);indices.set(frames,keys)}
  return keys
}
export function nearest(frames,key){
  if(frames[key])return key
  const list=ordered(frames)
  if(!list.length)return null
  let a=0,b=list.length
  while(a<b){const m=(a+b)>>1;if(list[m]<key)a=m+1;else b=m}
  if(!a)return list[0]
  return a===list.length||key-list[a-1]<=list[a]-key?list[a-1]:list[a]
}
const transparent=Object.freeze({map:'',empty:true})
function lowerBound(list,target){
  let a=0,b=list.length
  while(a<b){const m=(a+b)>>1;if(list[m]<target)a=m+1;else b=m}
  return a
}
export function matteAt(cut,time,force=false){
  const frames=cut.frames
  if(!force&&!cut.enabled)return null
  if(frames[time])return frames[time]
  const keys=ordered(frames)
  if(!keys.length)return null
  const breaks=cut.breaks
  if(breaks?.length){
    // A held matte may extend to the edge of its shot, never past the cut.
    const i=lowerBound(breaks,time+.001)
    const a=i?lowerBound(keys,breaks[i-1]):0,z=i<breaks.length?lowerBound(keys,breaks[i]):keys.length
    if(z<=a)return force||cut.outside==='off'?null:transparent
    if(time<keys[a]||time>keys[z-1]){
      if(!force&&cut.outside!=='nearest')return cut.outside==='clear'?transparent:null
      return frames[time<keys[a]?keys[a]:keys[z-1]]
    }
  }
  if(!force&&(time<keys[0]||time>keys.at(-1))&&cut.outside!=='nearest')return cut.outside==='clear'?transparent:null
  return frames[nearest(frames,time)]
}
export function lineAt(v,key){
  return v.at==null||v.at===key
}
export function brushPoint(e,rect,w,h,mirror=false){
  return [clamp((e.clientX-rect.left)*w/rect.width,0,w),clamp((e.clientY-rect.top)*h/rect.height,0,h),e.pointerType==='pen'?clamp(e.pressure||.15,.025,1):1]
}

