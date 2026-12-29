import {folderRows} from './folders.mjs'
import {isSplitScale} from './project.mjs'
import {refFor,activeTrack} from './keyframes.mjs'

// The timeline stores one set of document coordinates. Scrolling only
// changes the mounted controls, never the layer slots or selectable keys.
const layouts=new WeakMap()
export const trackLayoutFor=scroll=>scroll&&layouts.get(scroll)
export function attachTracks(el,layout){
  layouts.set(el,layout)
  return ()=>{if(layouts.get(el)===layout)layouts.delete(el)}
}
export function shownProps(l,expanded,revealed){
  if(!expanded&&!revealed)return []
  const list=new Set()
  if(expanded){
    for(const k in l.k)if(l.k[k].length)list.add(k)
    for(const k of Object.keys(l.expr||{}))if(l.expr[k])list.add(k)
  }
  for(const k of Object.keys(revealed||{})){
    if(k==='scale'||k==='scaleX'||k==='scaleY'){
      for(const t of isSplitScale(l)?['scaleX','scaleY']:['scale'])list.add(t)
    }else list.add(k)
  }
  return [...list].filter(k=>activeTrack(l,k))
}

export function buildTracks(s,compact,peaks){
  const layers=s.p.layers,n=layers.length,top=new Float64Array(n+1)
  const groups=folderRows(layers,s.folded)
  const indices=new Map(),rows=[],keys=[],plain=compact?28:s.trackH,audio=compact?33:s.trackH+7,keyH=32
  for(let i=0;i<n;i++){
    const l=layers[i],id=l.id,open=s.expanded[id],props=shownProps(l,open,s.revealed?.[id])
    const headers=groups?.[i]?.heads,headH=(headers?.length||0)*plain
    if(groups?.[i]?.closed){
      rows.push({headers,closed:true,props:[],h:headH,headH})
      top[i+1]=top[i]+headH
      continue
    }
    const h=(l.asset&&peaks(l.asset)?audio:plain)+headH
    indices.set(id,i)
    rows.push({props,h,headers,headH})
    if(props.length&&!l.locked){
      for(let j=0;j<props.length;j++){
        const prop=props[j],values=l.k[prop]
        if(values?.length)keys.push({layer:l,prop,values,y:top[i]+h+(j+.5)*keyH-.5})
      }
    }
    top[i+1]=top[i]+h+keyH*(props.length||(open?1:0))
  }
  return {layers,indices,top,rows,keys,total:top[n],virtual:n>36}
}

function rowAt(layout,y){
  let lo=0,hi=layout.layers.length
  while(lo<hi){
    const mid=(lo+hi)>>1
    if(layout.top[mid+1]<=y)lo=mid+1
    else hi=mid
  }
  return lo
}
// The last row can end in the middle of a viewport. Keep an extra band on
// both sides and move it in small groups, independent of individual pixels.
export function trackWindow(layout,scrollTop,height){
  if(!layout.virtual)return [0,layout.layers.length]
  const y=Math.max(0,Math.min(scrollTop,layout.total-height))
  return [rowAt(layout,y-146),Math.min(layout.layers.length,rowAt(layout,y+height+146)+1)]
}
export function insertSlot(layout,id,y){
  const {top,layers,indices}=layout,n=layers.length,from=indices.get(id)
  let i=rowAt(layout,y)
  if(i<n&&y>(top[i]+top[i+1])/2)i++
  if(i===from)i++
  return {slot:from<i?i-1:i,boundary:top[i]}
}

// Include tracks outside the visible slice when a selection crosses a
// scroll boundary. The key lists are already sorted by project validation.
export function visitTrackKeys(layout,visit,x0=-Infinity,x1=Infinity,y0=-Infinity,y1=Infinity){
  for(const {layer,prop,values,y} of layout.keys){
    if(y<y0)continue
    if(y>y1)break
    let i=0,end=values.length
    while(i<end){
      const mid=(i+end)>>1
      if(values[mid].f<x0)i=mid+1
      else end=mid
    }
    for(;i<values.length&&values[i].f<=x1;i++)visit(refFor(layer,prop,values[i].f))
  }
}
