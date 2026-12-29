import {clamp,ident,pos,translate} from './math.mjs'
import {layer,sceneAt,spatial} from './project.mjs'

// Adding a layer changes one-based indices. Preserve them if an expression
// uses index or a numerical/dynamic layer lookup anywhere in the comp.
function orderSensitive(l){
  return Object.values(l.expr||{}).some(code=>/\bindex\b|\blayer\s*\((?!\s*["'])/.test(code))
}

export function nullParentPlan(p,child,frame,amplitude){
  if(!child||child.locked||!spatial(child))return null
  const index=p.layers.indexOf(child)
  if(index<0)return null
  const {start,end,three,parent,bind}=child
  const at=clamp(frame,start,end-1)
  // Sample the evaluated anchor in the child's local position channels.
  // Keep the original stack for cadence, expressions and tracked motion.
  // No inverse is required, even for a 2D child of an edge-on 3D parent.
  const layers=p.layers.slice()
  layers[index]={...child,parent:'',bind:ident()}
  const probe=sceneAt({...p,layers},at,amplitude,null,null,null,()=>false)
  const [x,y,z]=pos(probe.world(child.id))
  if(![x,y,z].every(Number.isFinite))return null
  const control=layer(p,'null',start,{start,end,origin:start,three:!!three,parent,bind:bind.slice(),x,y,z})
  const names=new Set(p.layers.map(l=>l.name)),base=control.name
  let n=p.layers.filter(l=>l.type==='null').length+1
  if(n>1||names.has(base)){
    while(names.has(base+' '+n))n++
    control.name=base+' '+n
  }
  const slot=p.layers.some(orderSensitive)?p.layers.length:index
  // The old parent and bind now belong to the control. T(anchor) and
  // T(-anchor) cancel on every frame, leaving all animation tracks intact.
  function apply(draft,target){
    target.parent=control.id
    target.bind=translate(-x,-y,-z)
    draft.layers.splice(slot,0,control)
  }
  return {control,apply}
}
