import {handles,part,dimensionsOf,channelsFor,isLinear,setEase,LINEAR} from './keyframes.mjs'
import {curveTracks,selectedSpans} from './curve-links.mjs'

// Transfer the timing and shape only. No layer IDs, names, media, frame
// positions or endpoint values are needed to use a preset in another project.
export const oneShape=curve=>({version:1,tracks:[{axis:0,segments:[[curve]]}]})
export function validShape(data){
  const valid=c=>c==='hold'||c==='reverse'||Array.isArray(c)&&(c.length===4||c.length===6)&&
    c.every(Number.isFinite)&&c[0]>=0&&c[0]<=1&&c[2]>=0&&c[2]<=1
  return data?.version===1&&Array.isArray(data.tracks)&&!!data.tracks.length&&
    data.tracks.every(tr=>Number.isInteger(tr?.axis)&&tr.axis>=0&&tr.axis<3&&Array.isArray(tr.segments)&&tr.segments.length>0&&
      tr.segments.every(s=>Array.isArray(s)&&(s.length>=1&&s.length<=3)&&s.length===tr.segments[0].length&&s.length>tr.axis&&s.every(valid)))
}
function shapeOf(a,b,j){
  // An unmodified preset already stores normalized coordinates. Converting
  // through property units would accumulate rounding on repeated paste.
  if(!a.h?.[j]&&Array.isArray(a.e))return isLinear(a.e)?[1/3,1/3,2/3,2/3]:a.e.slice()
  const h=handles(a,b,j),d=part(b.v,j)-part(a.v,j)
  if(h==='hold')return a.reverseHold?'reverse':'hold'
  if(d===0){
    // Equal endpoints can still have a nonzero overshoot. Keep its offsets
    // for other flat segments; use the base easing on a changing channel.
    const e=a.e!=='hold'&&a.e||LINEAR
    return [h[0],e[1],h[2],e[3],h[1],h[3]]
  }
  return [h[0],h[1]/d,h[2],1+h[3]/d]
}
export function shapeTargets(p,refs){
  const rows=curveTracks(p,refs),out=[]
  for(const row of rows){
    const spans=selectedSpans(row,false,row.indices.length===1)
    if(spans.length)out.push({...row,spans})
  }
  return out
}
export function copyShape(p,refs,axis){
  const tracks=shapeTargets(p,refs).map(({l,prop,keys,spans})=>{
    const size=Math.min(dimensionsOf(keys[0]),channelsFor(l,prop).length)
    const segments=spans.map(i=>Array.from({length:size},(_,j)=>shapeOf(keys[i],keys[i+1],j)))
    let c=axis
    if(c==null||c<0||c>=size){
      const diff=Array.from({length:size},(_,j)=>spans.reduce((n,i)=>n+Math.abs(part(keys[i+1].v,j)-part(keys[i].v,j)),0))
      c=diff.indexOf(Math.max(...diff))
    }
    return {segments,axis:c}
  })
  const result={version:1,tracks}
  return validShape(result)?result:null
}
function putShape(a,b,channels,axis,axes){
  const size=dimensionsOf(a),src=Array.from({length:size},(_,i)=>{
    if(i>=axes.length)return shapeOf(a,b,i)
    return size>1&&channels.length>1&&i<channels.length?channels[i]:channels[axis]??channels[0]
  })
  const first=src.find(Array.isArray)
  if(!first){
    setEase(a,'hold');a.mode='hold'
    if(src[0]==='reverse')a.reverseHold=true
    return
  }
  const e=first.slice(0,4)
  const custom=isLinear(e)&&(e[0]!==0||e[2]!==1)&&(e[0]!==1/3||e[2]!==2/3)||src.some((c,i)=>!Array.isArray(c)||!e.every((v,j)=>c[j]===v)||
    c.length===6&&part(b.v,i)===part(a.v,i)&&(c[4]!==0||c[5]!==0))
  setEase(a,e)
  a.mode=isLinear(e)&&!custom?'linear':'ease'
  if(!custom)return
  const h={}
  for(let i=0;i<size;i++){
    const c=src[i]
    if(!Array.isArray(c)){h[i]='hold';if(c==='reverse')a.reverseHold=true;continue}
    const d=part(b.v,i)-part(a.v,i)
    const offsets=c.length===6&&d===0
    const dy1=offsets?c[4]:c[1]*d,dy2=offsets?c[5]:(c[3]-1)*d
    if(!Number.isFinite(dy1)||!Number.isFinite(dy2))return false
    h[i]=[c[0],dy1,c[2],dy2]
  }
  a.h=h
}
// Deterministic track order, cyclic repeats for longer target runs. Only
// the left key owns a span. Its neighbors and their endpoint values survive.
export function pasteShape(p,targets,data){
  if(!validShape(data))return 0
  const layers=new Map(p.layers.map(l=>[l.id,l]))
  let count=0
  for(const [j,row] of targets.entries()){
    const l=layers.get(row.l.id),keys=l?.k[row.prop]
    if(!keys||l.locked)continue
    const tr=data.tracks[j%data.tracks.length]
    for(const [n,i] of row.spans.entries()){
      if(!keys[i+1])continue
      if(putShape(keys[i],keys[i+1],tr.segments[n%tr.segments.length],tr.axis,channelsFor(l,row.prop))===false)return 0
      count++
    }
  }
  return count
}

export function reverseShape(shape){
  const mirror=c=>c==='hold'?'reverse':c==='reverse'?'hold':
    [1-c[2],1-c[3],1-c[0],1-c[1],...(c.length===6?[c[5],c[4]]:[])]
  return {version:1,tracks:shape.tracks.map(t=>({axis:t.axis,segments:t.segments.slice().reverse().map(seg=>seg.map(mirror))}))}
}
