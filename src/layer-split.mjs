import {id} from './project.mjs'
import {layerDraft} from './depth/draft.mjs'
import {reconnectLayer} from './layer-clipboard.mjs'
import {setEdge} from './layer-trim.mjs'

export const canSplitAt=(l,frame)=>!l.locked&&l.start<frame&&frame<l.end

// Split in stack order. Keep each new tail immediately above its own head.
// The whole ID map must exist before remapping a child, matte or expression
// that refers to a later row in the same selection.
export function planLayerSplit(p,layerIds,lead,frame){
  if(!Number.isInteger(frame)||frame<0||frame>=p.frames)return null
  const wanted=new Set(layerIds?.length?layerIds:[lead])
  const ids=new Map(),existing=new Set(),clones=new Map()
  for(const l of p.layers){
    existing.add(l.id)
    if(!wanted.has(l.id)||!canSplitAt(l,frame))continue
    ids.set(l.id,id())
    clones.set(l.id,source=>({...source}))
  }
  if(!ids.size)return null
  if(p.layers.length+ids.size>10000)throw Error('分割后图层数量超出上限')
  const tails=[...ids.values()],selected=ids.get(lead)||tails[0]
  function apply(draft){
    const layers=[]
    for(const head of draft.layers){
      if(ids.has(head.id)){
        const tail=layerDraft(head)
        tail.id=ids.get(head.id)
        reconnectLayer(tail,ids,existing)
        setEdge(tail,'start',frame)
        setEdge(head,'end',frame)
        layers.push(tail)
      }
      layers.push(head)
    }
    draft.layers=layers
  }
  return {clones,apply,skipped:wanted.size-ids.size,
    selection:{selected,layerIds:tails,layerAnchor:selected,keySel:null,layerMenu:null}}
}
