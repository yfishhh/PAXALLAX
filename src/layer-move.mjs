import {clamp,inverse,pos,round} from './math.mjs'
import {spatial,value,setValue,shiftLayer} from './project.mjs'
import {sceneItem} from './presentation-layers.mjs'

// A drag starts on the row under the pointer. An unrelated row must never
// move the current selection. Resolve in stack order even for Ctrl picks.
export function dragLayers(p,ids,id){
  const picked=new Set(ids)
  if(!picked.has(id))picked.clear()
  picked.add(id)
  const rows=p.layers.filter(l=>picked.has(l.id)&&!l.locked)
  return rows.some(l=>l.id===id)?rows:[]
}

// insertSlot counts slots after removing only the grabbed layer. Discount
// the other picked rows above that boundary before inserting the block.
export function stackMove(p,ids,id,slot){
  const rows=dragLayers(p,ids,id),from=p.layers.findIndex(l=>l.id===id)
  if(!rows.length||!Number.isFinite(slot))return null
  const target=clamp(Math.round(slot),0,p.layers.length-1)
  if(target===from)return null
  const chosen=new Set(rows.map(l=>l.id))
  const rest=p.layers.filter(l=>!chosen.has(l.id))
  let index=0
  for(let i=0;i<target+(target>from?1:0);i++)if(!chosen.has(p.layers[i].id))index++
  rest.splice(index,0,...rows)
  return rest.some((l,i)=>l!==p.layers[i])?rest:null
}

// A group has one shared frame offset. Only stationary layers, the playhead,
// markers and tempo lines can attract its moving edges. Sort once per gesture.
export function edgeSnap(p,ids,edges,anchor,beats,lo,hi){
  const fixed=[0,p.frames,anchor,...p.markers]
  for(const l of p.layers)if(!ids.has(l.id))fixed.push(l.start,l.end)
  const stops=[...new Set(fixed)].sort((a,b)=>a-b)
  const step=beats&&p.bpm>0?p.fps*60/p.bpm:0
  return function delta(raw,px,snap){
    if(!Number.isFinite(raw)||raw===0)return 0
    if(!snap)return clamp(Math.round(raw),lo,hi)
    let best=raw,dist=6,i=0
    for(const edge of edges){
      const point=edge+raw
      while(i<stops.length&&stops[i]<point)i++
      const consider=stop=>{
        if(!Number.isFinite(stop))return
        const gap=Math.abs(stop-point)*px
        if(gap<dist&&stop-edge>=lo&&stop-edge<=hi){best=stop-edge;dist=gap}
      }
      consider(stops[i-1]);consider(stops[i])
      if(step)consider(p.beatOffset+Math.round((point-p.beatOffset)/step)*step)
    }
    return clamp(Math.round(best),lo,hi)
  }
}

export function slidePlan(p,rows,anchor,beats){
  if(!rows.length)return null
  const ids=new Set(rows.map(l=>l.id))
  const edges=[...new Set(rows.flatMap(l=>[l.start,l.end]))].sort((a,b)=>a-b)
  const lo=Math.min(0,-edges[0]),hi=Math.max(0,p.frames-edges.at(-1))
  const delta=edgeSnap(p,ids,edges,anchor,beats,lo,hi)
  // Clones hold only the timing data shiftLayer will change. Meshes, depth
  // maps and drawing buffers can be shared with the previous undo entry.
  const clones=new Map(rows.map(l=>[l.id,()=>({
    ...l,k:Object.fromEntries(Object.entries(l.k).map(([k,keys])=>[k,keys.map(a=>({...a}))])),
    ...(l.slowSpan?{slowSpan:{...l.slowSpan}}:{}),
    fx:l.fx.map(f=>f.framePicks?{...f}:f)
  })]))
  function apply(target,offset){
    for(const l of target.layers)if(ids.has(l.id))shiftLayer(l,offset)
  }
  return {lo,hi,clones,delta,apply}
}

// One world-space translation per selected root. A child of a selected
// ancestor inherits the displacement, including across unselected links.
export function positionPlan(p,ids,id,scene,frame,auto){
  const rows=dragLayers(p,ids,id).filter(spatial)
  const lead=sceneItem(scene,id)
  if(!lead||!rows.some(l=>l.id===id))return null
  const byId=new Map(p.layers.map(l=>[l.id,l])),moving=new Set(rows.map(l=>l.id))
  const parent=scene.parentMatrix(lead)
  const roots=new Map(),clones=new Map()
  for(const l of rows){
    let name=l.parent,steps=0
    while(name&&!moving.has(name)&&steps++<byId.size)name=byId.get(name)?.parent
    if(name)continue
    const item=sceneItem(scene,l.id)
    if(!item)continue
    roots.set(l.id,{matrix:inverse(scene.parentMatrix(item)),base:value(l,'position',frame)})
    // Re-evaluate from the immutable gesture baseline, so axis changes and
    // dragging back to the origin don't accumulate rounding or keys.
    clones.set(l.id,()=>({...l,k:{...l.k,...(l.k.position?{position:l.k.position.map(a=>({...a}))}:{})}}))
  }
  if(!roots.size)return null
  function apply(target,local){
    const world=pos(parent,...local,0)
    if(!world.every(Number.isFinite))return false
    for(const l of target.layers){
      const node=roots.get(l.id)
      if(!node)continue
      const delta=l.id===id?local:pos(node.matrix,...world,0)
      for(let i=0;i<(l.three?3:2);i++){
        if(Math.abs(delta[i])<1e-7)continue
        const n=round(node.base[i]+delta[i],4)
        if(Number.isFinite(n))setValue(l,'xyz'[i],frame,n,auto)
      }
    }
    return true
  }
  return {clones,apply,roots}
}
