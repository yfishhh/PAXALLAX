import {evaluateTrack,putKey,LINEAR} from './keyframes.mjs'
import {clamp,round} from './math.mjs'
import {runExpression} from './expressions.mjs'

export const videoFx=t=>t==='flowSlow'||t==='flowBlur'
export const clockFx=t=>t==='stepTime'||videoFx(t)
// Container durations are rounded to microseconds. Do not append a tail
// frame for 49.000008 decoded frames, but preserve genuine partial frames.
export function clipFrames(seconds,fps,speed=1){
  return Math.max(seconds>0?1:0,Math.ceil((seconds-1.01e-6)*fps/speed))
}
export const timed=l=>['comp','video','audio'].includes(l?.type)
export const slowOf=l=>l.fx?.find(f=>f.type==='flowSlow')
export const flowActive=l=>l.type==='video'&&l.fx?.some(t=>t.enabled&&videoFx(t.type))
// Corrections belong to the picture clock of the owning composition. They
// leave the retime curve, interpolation-strength keys and sound untouched.
export function sourcePick(l,frame){
  const slow=slowOf(l)
  return slow?.enabled?slow.framePicks?.[Math.floor(frame+1e-7)]:undefined
}
export function chooseSource(l,frame,choice){
  const fx=slowOf(l)
  if(!fx?.enabled||l.locked||frame<l.start||frame>=l.end||!Number.isFinite(frame))return
  const f=Math.floor(frame+1e-7)
  if(choice==='earlier'||choice==='later')(fx.framePicks??={})[f]=choice
  else if(fx.framePicks){
    delete fx.framePicks[f]
    if(!Object.keys(fx.framePicks).length)delete fx.framePicks
  }
}
export function moveSourcePicks(l,map){
  const fx=slowOf(l)
  if(!fx?.framePicks)return
  const picks={}
  for(const [f,v] of Object.entries(fx.framePicks))picks[map(Number(f))]=v
  fx.framePicks=picks
}
export const rate=l=>(l.speed||1)*(slowOf(l)?.enabled?clamp(l.slowPercent??50,1,100)*.01:1)
export const retimed=l=>!!(l.remapOn||l.reversed||slowOf(l)?.enabled||l.pathRetime)
export function clipSeconds(p,l){
  const c=p.comps?.[l.compId]
  return c?c.frames/c.fps:p.assets?.find(a=>a.id===l.asset)?.duration||0
}
export function lastSample(p,l){
  const length=clipSeconds(p,l)
  return length?Math.max(0,length-(l.type==='comp'?1/p.comps[l.compId].fps:.00055)):86400
}
export function sourceTime(p,l,f){
  if(l.sampleSeconds!=null)return l.sampleSeconds
  if(!l.remapOn&&!l.reversed&&!slowOf(l)?.enabled)return l.source+(f-l.origin)/p.fps*l.speed
  const flip=l.remapOn?!!l.reversed!==!!l.reversedKeys:l.reversed
  const q=flip?l.start+l.end-1-f:f
  let t
  if(l.remapOn){
    const keys=l.k.timeRemap
    t=keys?.length?evaluateTrack(keys,q):l.timeRemap
    if(l.expr?.timeRemap&&!l.exprDisabled?.timeRemap){
      try{t=runExpression(l.expr.timeRemap,'timeRemap',t,keys,l,q,p,Math.max(1,p.layers.findIndex(a=>a.id===l.id)+1))}catch{}
    }
  }else t=l.source+(q-l.origin)/p.fps*rate(l)
  return clamp(Number.isFinite(t)?t:0,0,lastSample(p,l))
}
// Sound is sampled on interval boundaries, not on video presentation centres.
export function boundaryTime(p,l,f){
  const q=l.reversed?l.start+l.end-f:f
  if(!l.remapOn)return clamp(l.source+(q-l.origin)/p.fps*rate(l),0,clipSeconds(p,l)||86400)
  if(l.reversed&&l.reversedKeys){
    if(f>=l.start+1)return sourceTime(p,l,f-1)
    const a=sourceTime(p,l,l.start),b=sourceTime(p,l,l.start+1)
    return clamp(a+(a-b)*(l.start+1-f),0,clipSeconds(p,l)||86400)
  }
  const src=l.reversed?{...l,reversed:false}:l
  if(q<=l.end-1)return sourceTime(p,src,q)
  const last=sourceTime(p,src,l.end-1),prev=sourceTime(p,src,l.end-2)
  return clamp(last+(last-prev)*(q-l.end+1),0,clipSeconds(p,l)||86400)
}
// Keep the timeline's key positions and its value graph in actual display
// order. Swap each segment's two handles and preserve a cut on the correct end.
function matchDirection(l){
  const keys=l.k.timeRemap
  if(!keys?.length||!!l.reversed===!!l.reversedKeys)return
  const sum=l.start+l.end-1
  l.k.timeRemap=keys.map((k,i)=>{
    const src=keys[i?i-1:keys.length-1]
    const out={...k,f:sum-k.f}
    const e=src.e
    out.e=Array.isArray(e)?[1-e[2],1-e[3],1-e[0],1-e[1]]:e
    delete out.h;delete out.mode;delete out.reverseHold
    if(src.mode)out.mode=src.mode
    if(src.h){
      out.h={}
      for(const [j,v] of Object.entries(src.h))out.h[j]=v==='hold'?v:[1-v[2],v[3],1-v[0],v[1]]
    }
    if((e==='hold'||src.h?.[0]==='hold')&&!src.reverseHold)out.reverseHold=true
    return out
  }).reverse()
  l.reversedKeys=!!l.reversed
}
export function reverseClip(l){
  moveSourcePicks(l,f=>l.start+l.end-1-f)
  l.reversed=!l.reversed
  matchDirection(l)
}
export function mapTime(p,l,on){
  if(!timed(l)||l.locked)return false
  if(!on){l.remapOn=false;return true}
  if(!l.k.timeRemap?.length){
    const a=l.start,b=l.end-1
    const unkeyed={...l,reversed:false,remapOn:false}
    const lo=sourceTime(p,unkeyed,a),hi=sourceTime(p,unkeyed,b)
    l.reversedKeys=false
    l.timeRemap=lo
    l.k.timeRemap=[{f:a,v:lo,e:LINEAR.slice()}]
    if(b>a)l.k.timeRemap.push({f:b,v:hi,e:LINEAR.slice()})
  }
  matchDirection(l)
  l.remapOn=true
  return true
}
export function mapPreset(p,l,kind,f){
  if(!timed(l)||l.locked)return false
  const a=l.start,b=l.end-1
  const t=sourceTime(p,l,f)
  if(kind==='freeze'){
    l.timeRemap=t;l.remapOn=true;l.reversedKeys=!!l.reversed
    l.k.timeRemap=[{f:clamp(Math.round(f),a,b),v:t,e:'hold'}]
    if(l.expr?.timeRemap)(l.exprDisabled??={}).timeRemap=true
    return true
  }
  delete l.k.timeRemap
  if(l.expr?.timeRemap)(l.exprDisabled??={}).timeRemap=true
  mapTime(p,l,true)
  const keys=l.k.timeRemap
  if(b-a<2||kind==='linear')return true
  const lo=keys[0].v,hi=keys[1].v
  if(kind==='ping'){
    const mid=Math.round((a+b)/2)
    keys[1].v=lo
    putKey(l,'timeRemap',mid,hi,[.42,0,.58,1])
    keys[0].e=[.42,0,.58,1]
  }else if(kind==='ramp')keys[0].e=[.24,.7,.76,.3]
  else if(kind==='ease')keys[0].e=[.42,0,.58,1]
  return true
}
export function overrideDuration(p,l,speed){
  // Keep an unrounded source length. Repeated toggles never drift by a frame.
  const span=l.end-l.start,prev=rate(l)
  const source=l.source+(l.start-l.origin)/p.fps*prev
  const length=l.slowSpan?.end===l.end&&l.slowSpan.start===l.start?l.slowSpan.length:span*prev
  speed()
  if(l.remapOn)return
  const end=Math.min(2160000,l.start+Math.max(1,Math.ceil(length/rate(l)-1e-8)))
  const oldEnd=l.end
  l.origin=l.start;l.source=source;l.end=end
  // Undo only the blank tail that this operation originally added. Respect
  // edits to the composition length, new layers, markers and pre-existing room.
  const ownsTail=oldEnd===p.frames&&l.slowSpan?.end===oldEnd&&l.slowSpan?.start===l.start&&Number.isSafeInteger(l.slowSpan.limit)&&l.slowSpan.limit>0
  const limit=ownsTail?l.slowSpan.limit:p.frames
  if(ownsTail&&end<oldEnd){
    const occupied=p.layers.reduce((n,t)=>t.id===l.id?n:Math.max(n,t.end),0)
    const markers=p.markers?.reduce((n,f)=>Math.max(n,f+1),0)||0
    p.frames=Math.max(limit,end,Math.min(oldEnd,Math.max(occupied,markers)))
  }else p.frames=Math.max(p.frames,end)
  l.slowSpan={length,start:l.start,end,...(p.frames===end&&p.frames>limit?{limit}:{})}
  if(l.k.timeRemap?.length&&oldEnd!==end)stretchMapping(l,oldEnd,end)
}
export function stretchMapping(l,oldEnd,newEnd){
  const map=new Map()
  for(const k of l.k.timeRemap||[]){
    const f=l.start+Math.round((k.f-l.start)*Math.max(0,newEnd-l.start-1)/Math.max(1,oldEnd-l.start-1))
    map.set(f,{...k,f})
  }
  if(map.size)l.k.timeRemap=[...map.values()]
}
export function setSlow(p,l,percent){
  if(!slowOf(l)?.enabled||l.remapOn)return false
  overrideDuration(p,l,()=>{l.slowPercent=round(clamp(percent,1,100),2)})
}
export function readSpeed(p,l,f){
  const a=clamp(f-.05,l.start,l.end-1),b=clamp(f+.05,l.start,l.end-1)
  return b>a?round((sourceTime(p,l,b)-sourceTime(p,l,a))*p.fps/(b-a),3):0
}

