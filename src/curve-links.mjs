import {axesFor,activeTrack,channelsFor,handles,indexAt,isPath,part,setHandle,setSpeed,speedAt,setPart} from './keyframes.mjs'
import {clamp,round} from './math.mjs'

// Keep rows in the layer order even when clicking a point changes the active
// reference. A position or joint is one track with three channels.
export function curveTracks(p,refs){
  if(!refs?.length)return []
  const byLayer=new Map()
  for(const r of refs){
    if(isPath(r.prop))continue
    let tracks=byLayer.get(r.id)
    if(!tracks)byLayer.set(r.id,tracks=new Map())
    let times=tracks.get(r.prop)
    if(!times)tracks.set(r.prop,times=new Set())
    times.add(r.f)
  }
  const result=[]
  for(const l of p.layers){
    const wanted=byLayer.get(l.id)
    if(!wanted||l.locked)continue
    for(const prop of Object.keys(l.k)){
      const selected=wanted.get(prop),keys=l.k[prop]
      if(!selected||!keys?.length||!activeTrack(l,prop))continue
      const indices=[]
      for(const f of selected){
        const i=indexAt(keys,f)
        if(keys[i]?.f===f)indices.push(i)
      }
      if(indices.length)result.push({l,prop,keys,indices:indices.sort((a,b)=>a-b),selected})
    }
  }
  return result
}
export function selectedSpans(track,enter=false,isolated=true){
  const {indices,keys,selected}=track,out=new Set()
  for(const i of indices){
    const prev=i>0&&selected.has(keys[i-1].f)
    const next=i+1<keys.length&&selected.has(keys[i+1].f)
    if(next)out.add(i)
    // Adjacent pairs define a run. Do not change a handle outside the run.
    if(isolated&&!prev&&!next&&keys.length>1)out.add(i>0&&(enter||i===keys.length-1)?i-1:i)
  }
  return [...out]
}
export function trackAxis(prop,channel,speed=false,l){
  return axesFor(prop)?clamp(channel??0,speed?-1:0,channelsFor(l,prop).length-1):0
}
const difference=(a,b,axis,axes)=>axis<0?Math.hypot(...axes.map(i=>part(b.v,i)-part(a.v,i))):part(b.v,axis)-part(a.v,axis)
const rate=(a,b,axis,fps,axes)=>difference(a,b,axis,axes)*fps/(b.f-a.f)
const transfer=(v,src,dst,like)=>Math.abs(src)>1e-7?v*dst/src:like?v:0
const held=(a,b,axis,axes)=>axis<0?axes.every(i=>handles(a,b,i)==='hold'):handles(a,b,axis)==='hold'
const limits=(v,prop)=>prop==='spread'?clamp(v,0,100000):v

export function linkedArms(tracks,ref,index,axis,end,speed){
  const source=tracks.find(t=>t.l.id===ref.id&&t.prop===ref.prop)
  if(!source)return []
  const left=source.keys[index],right=source.keys[index+1]
  if(!left||!right||!source.selected.has(left.f)&&!source.selected.has(right.f))return []
  const preferIn=source.selected.has(right.f)&&!source.selected.has(left.f)
  const result=[]
  for(const tr of tracks){
    const axes=channelsFor(tr.l,tr.prop),c=trackAxis(tr.prop,axis,speed,tr.l)
    if(axis===2&&axes.length===2)continue
    const seq=selectedSpans(tr,preferIn)
    if(tr===source&&!seq.includes(index))seq.push(index)
    for(const i of seq){
      const a=tr.keys[i],b=tr.keys[i+1]
      if(held(a,b,c,axes))continue
      result.push({id:tr.l.id,prop:tr.prop,i,axis:c,primary:tr===source&&i===index})
    }
  }
  return result
}
// A handle transfers as a fraction of the segment's time and value delta.
// Reversed motion mirrors the slope. Speed additionally accounts for the
// target duration. Editing influence alone preserves each local velocity.
export function applyArms(p,arms,end,t,value,speed=false,influenceOnly=false){
  const layers=new Map(p.layers.map(l=>[l.id,l]))
  const main=arms.find(a=>a.primary)
  if(!main)return false
  const src=layers.get(main.id).k[main.prop]
  const metric=(a,b,c,axes)=>speed?rate(a,b,c,p.fps,axes):difference(a,b,c,axes)
  const base=metric(src[main.i],src[main.i+1],main.axis,channelsFor(layers.get(main.id),main.prop))
  let changed=false
  for(const {id,prop,i,axis,primary} of arms){
    const l=layers.get(id),track=l?.k[prop],a=track?.[i],b=track?.[i+1]
    const axes=channelsFor(l,prop)
    if(l?.locked||!a||!b||axis>=axes.length||held(a,b,axis,axes))continue
    const d=metric(a,b,axis,axes)
    const v=influenceOnly?speedAt(a,b,axis,end?1:0,p.fps,axes):primary?value:transfer(value,base,d,prop===main.prop)
    if(!Number.isFinite(v))continue
    if(speed)setSpeed(a,b,axis,end,end?1-t:t,v,p.fps,axes)
    else setHandle(a,b,axis,end,t,v)
    changed=true
  }
  return changed
}

function amplitude(keys,c){
  if(keys.length<2)return 1
  let lo=Infinity,hi=-Infinity
  for(const k of keys){
    const v=part(k.v,c)
    lo=Math.min(lo,v);hi=Math.max(hi,v)
  }
  return hi-lo>1e-6?hi-lo:1
}
// Use the original track for values throughout a gesture. The destination
// keys can already have been moved in time by the timeline drag handler.
export function linkedPoints(tracks,ref,axis,speed,end,all=true){
  const source=tracks.find(t=>t.l.id===ref.id&&t.prop===ref.prop)
  if(!source)return []
  const from=amplitude(source.keys,Math.max(0,axis))
  const out=[]
  for(const tr of tracks){
    if(!all&&tr!==source)continue
    const axes=channelsFor(tr.l,tr.prop),c=trackAxis(tr.prop,axis,speed,tr.l)
    if(axis===2&&axes.length===2)continue
    const scale=tr.prop===ref.prop?1:clamp(amplitude(tr.keys,Math.max(0,c))/from,1e-4,1e4)
    for(const j of tr.indices){
      const dir=j>0&&(end||j===tr.keys.length-1)
      const i=dir?j-1:j,k=tr.keys[j],a=tr.keys[i],b=tr.keys[i+1]
      if(speed&&(!a||!b||held(a,b,c,axes)))continue
      out.push({id:tr.l.id,prop:tr.prop,c,f:k.f,original:part(k.v,c),dir,scale,
        segment:speed?[a,b]:null,primary:tr===source&&k.f===ref.f})
    }
  }
  return out
}
export function movePoints(p,points,dt,amount,snap){
  const map=new Map(p.layers.map(l=>[l.id,l]))
  const main=points.find(x=>x.primary)
  if(!main)return false
  let origin
  if(main.segment)origin=rate(...main.segment,main.c,p.fps,channelsFor(map.get(main.id),main.prop))
  for(const x of points){
    const {id,prop,c,f,original,dir,segment,scale}=x
    const l=map.get(id),keys=l?.k[prop]
    const axes=channelsFor(l,prop)
    if(l?.locked||!keys||c>=axes.length)continue
    const index=indexAt(keys,f+dt)
    if(keys[index]?.f!==f+dt)continue
    if(!segment){
      setPart(keys[index],c,limits(round(original+amount*scale,5),prop))
      continue
    }
    const i=dir?index-1:index,a=keys[i],b=keys[i+1]
    if(!a||!b||held(a,b,c,axes))continue
    const local=rate(...segment,c,p.fps,axes)
    const change=x.primary?amount:transfer(amount,origin,local,prop===main.prop)
    let v=speedAt(...segment,c,dir?1:0,p.fps,axes)+change
    if(snap)v=snap(x,v,rate(a,b,c,p.fps,axes))
    if(!Number.isFinite(v))continue
    const h=handles(a,b,Math.max(0,c))
    setSpeed(a,b,c,dir,h==='hold'?1/3:dir?1-h[2]:h[0],v,p.fps,axes)
  }
  return true
}
