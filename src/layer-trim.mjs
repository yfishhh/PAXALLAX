import {clamp} from './math.mjs'
import {trimRange} from './project.mjs'
import {timed} from './retime.mjs'
import {edgeSnap} from './layer-move.mjs'

// The visible interval is [start, end). Never shift animation, retime keys,
// corrections or a layer's opposite edge when changing the trim window.
export function setEdge(l,edge,point){
  // Reverse playback is sampled at start + end - 1 - frame. Compensate
  // for the moved edge so every retained frame keeps its original sample.
  if(l.reversed&&!l.remapOn&&timed(l))l.origin+=point-l[edge]
  l[edge]=point
}

export function trimSelection(p,ids,lead){
  const group=lead&&ids.length>1&&ids.includes(lead.id)?new Set(ids):null
  const layers=group?p.layers.filter(l=>group.has(l.id)):lead?[lead]:[]
  const rows=[]
  let cap=Infinity,mixed=false,assets
  for(const l of layers){
    if(l.locked)continue
    if(group&&(l.type==='video'||l.type==='audio'))assets??=new Map(p.assets.map(a=>[a.id,a]))
    const [a,b]=trimRange(p,l,assets)
    const min=Math.ceil(a),max=Math.floor(b)
    rows.push({l,min,max})
    cap=Math.min(cap,max-l.start)
    mixed||=l.end-l.start!==rows[0].l.end-rows[0].l.start
  }
  return {rows,cap:rows.length?Math.max(0,cap):0,mixed}
}

// Build a gesture once. All moving edges share the intersection of the
// legal offsets, even when another row is off screen. Each frame starts
// from the same shallow snapshot, so returning to zero is lossless.
export function trimPlan(p,selection,edge,anchor,beats){
  const {rows}=selection
  if(!rows.length||!['start','end'].includes(edge))return null
  const clones=new Map(),points=new Set()
  let lo=-Infinity,hi=Infinity
  for(const {l,min,max} of rows){
    const left=edge==='start'
    lo=Math.max(lo,(left?min:l.start+1)-l[edge])
    hi=Math.min(hi,(left?l.end-1:max)-l[edge])
    points.add(l[edge])
    clones.set(l.id,()=>({...l}))
  }
  // Layers can extend beyond a composition that was shortened after creation.
  // Keep the original window reachable and never extend its overhang.
  lo=Math.min(0,lo);hi=Math.max(0,hi)
  const delta=edgeSnap(p,clones,[...points].sort((a,b)=>a-b),anchor,beats,lo,hi)
  function apply(draft,offset){
    const d=clamp(Math.round(offset),lo,hi)
    for(const l of draft.layers)if(clones.has(l.id))setEdge(l,edge,l[edge]+d)
  }
  return {clones,lo,hi,delta,apply}
}

export function canTrimAt({l,min,max},edge,frame){
  return edge==='start'?frame>=min&&frame<l.end:frame>=l.start&&frame<max
}

// Commands have absolute targets, unlike a relative edge drag. A layer
// that cannot reach the playhead stays unchanged, never a one-frame stub.
export function trimCommand(selection,mode,value){
  if(!Number.isFinite(value)||!['start','end','duration'].includes(mode))return null
  const {rows,cap}=selection,duration=mode==='duration'
  if(duration&&!cap)return null
  const edge=duration?'end':mode,n=Math.round(value)
  const length=duration?clamp(n,1,cap):0
  const clones=new Map(),points=new Map()
  for(const row of rows){
    const {l}=row
    if(!duration&&!canTrimAt(row,edge,n))continue
    const point=duration?l.start+length:n+(edge==='end'?1:0)
    if(point===l[edge])continue
    clones.set(l.id,layer=>({...layer}))
    points.set(l.id,point)
  }
  if(!points.size)return null
  function apply(draft){
    for(const l of draft.layers)if(points.has(l.id))setEdge(l,edge,points.get(l.id))
  }
  return {clones,apply}
}
