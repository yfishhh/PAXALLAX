import {curveTracks} from './curve-links.mjs'
import {trackLayoutFor,visitTrackKeys} from './track-window.mjs'
import {get,patch,pause,edit,editTracks,toast,selected,seek,rememberGraphMode} from './state.mjs'
import {keyId,sameKey,refFor,setBase,sorted,setMode,axesFor,isPath,part,setPart,baseValue,indexAt,activeTrack} from './keyframes.mjs'
import {clamp} from './math.mjs'
import {boneMatch} from './rig.mjs'
import {resources} from './media.mjs'
import {drag} from './ui.jsx'

export const includesKey=(list,ref)=>list.some(a=>sameKey(a,ref))
export const refFromNode=node=>JSON.parse(node.dataset.keyRef)
export function keyAt(p,r){
  const l=p.layers.find(l=>l.id===r?.id)
  const keys=l?.k[r.prop]
  if(!keys)return
  const k=keys[indexAt(keys,r.f)]
  return k?.f===r.f?k:undefined
}
export function chooseKeys(refs,extra={}){
  const last=refs.at(-1)
  patch({keySelection:refs,keyMenu:null,...(last?{selected:last.id,graphProp:last.prop}:{}),...extra})
}
export function selectAllKeys(){
  const s=get()
  if(s.graph){
    const tracks=curveTracks(s.p,s.keySelection)
    if(tracks.length>1){
      chooseKeys(tracks.flatMap(({l,prop,keys})=>keys.map(k=>refFor(l,prop,k.f))))
      return
    }
    const row=document.querySelector('.graphRow[data-curve-layer]')
    const l=s.p.layers.find(t=>t.id===row?.dataset.curveLayer),prop=row?.dataset.curveProperty
    if(l&&!l.locked&&l.k[prop])chooseKeys(l.k[prop].map(k=>refFor(l,prop,k.f)))
    return
  }
  const layout=trackLayoutFor(document.querySelector('.tlScroll'))
  if(layout?.virtual){
    const selected=[]
    visitTrackKeys(layout,k=>selected.push(k))
    if(selected.length)chooseKeys(selected)
    return
  }
  const nodes=document.querySelectorAll('.tlContent [data-key-ref]')
  const refs=new Map()
  for(const el of nodes)if(!el.hasAttribute('data-locked'))refs.set(el.dataset.keyRef,refFromNode(el))
  if(refs.size)chooseKeys([...refs.values()])
}
export function keyMenu(e,ref){
  e.preventDefault();e.stopPropagation()
  const s=get(),l=s.p.layers.find(l=>l.id===ref.id)
  if(!l||l.locked){toast('请先解锁图层');return}
  pause()
  const list=includesKey(s.keySelection,ref)?[...s.keySelection.filter(a=>!sameKey(a,ref)),ref]:[ref]
  chooseKeys(list,{keyMenu:{x:e.clientX,y:e.clientY}})
}
export function graphFor(kind,ref=get().keySel){
  const s=get()
  if(ref&&isPath(ref.prop)&&s.keySelection.length>1)ref=s.keySelection.findLast(r=>!isPath(r.prop))||ref
  const l=ref?s.p.layers.find(a=>a.id===ref.id):selected()
  if(!l){toast('请先选择有关键帧的图层');return}
  const mode=kind==='value'||kind==='speed'?kind:s.graphMode==='speed'?'speed':'value'
  const prop=ref?.prop||(l.k[s.graphProp]?.length&&activeTrack(l,s.graphProp)?s.graphProp:Object.keys(l.k).find(k=>activeTrack(l,k)&&!isPath(k)&&l.k[k].length))
  if(prop&&isPath(prop)){patch({inspect:'曲线',keyMenu:null,graph:null});toast('蒙版路径请在属性面板的「曲线」中调整整体缓动');return}
  rememberGraphMode(mode)
  const refs=s.keySelection.filter(r=>!isPath(r.prop))
  const axis=mode==='speed'&&(axesFor(prop)||refs.some(r=>axesFor(r.prop)))?-1:0
  patch({graph:mode,selected:l.id,graphProp:prop||'',graphAxis:axis,keyMenu:null,keySelection:refs,expanded:{...s.expanded,[l.id]:true}})
}
export function changeMode(mode,refs=get().keySelection){
  if(!refs.length)return
  pause()
  editTracks(refs,p=>{
    const layers=new Map(p.layers.map(l=>[l.id,l]))
    for(const a of refs){
      const l=layers.get(a.id)
      if(!l||l.locked)continue
      const keys=l.k[a.prop],index=indexAt(keys,a.f)
      if(keys[index]?.f===a.f)setMode(keys,index,mode)
    }
  },'',{keyMenu:null})
}
export function deleteKeys(){
  const s=get()
  if(!s.keySelection.length)return
  pause()
  const ids=new Set(s.keySelection.map(keyId))
  edit(p=>{
    for(const l of p.layers)if(!l.locked)for(const [prop,keys] of Object.entries(l.k)){
      const keep=keys.filter(k=>!ids.has(keyId(refFor(l,prop,k.f))))
      if(keep.length)l.k[prop]=keep
      else if(keys.length){
        const old=keys[Math.max(0,indexAt(keys,s.frame))]
        setBase(l,prop,old.v);delete l.k[prop]
      }
    }
  },'',{keySel:null,keyMenu:null})
}
let keyBuffer
export function clearKeyBuffer(){keyBuffer=null}
export function copyKeys(){
  const {keySelection,p}=get()
  const items=keySelection.map(a=>({...a,key:keyAt(p,a)})).filter(x=>x.key)
  if(!items.length)return false
  const min=items.reduce((v,k)=>Math.min(v,k.f),Infinity)
  keyBuffer={items:structuredClone(items),min,multi:new Set(items.map(a=>a.id)).size>1}
  patch({keyMenu:null});toast('已复制 '+items.length+' 个关键帧')
  return true
}
export function pasteKeys(){
  if(!keyBuffer)return false
  const {items,min,multi}=keyBuffer,s=get(),expanded={...s.expanded},refs=[]
  const offset=s.frame-min
  const move=items.map(({id,prop,key})=>{
    const dest=multi?id:s.selected
    const l=s.p.layers.find(a=>a.id===dest)
    if(!l||l.locked||key.f+offset>=s.p.frames||(!Object.hasOwn(l,prop)&&!axesFor(prop)))return
    const bone=boneMatch(prop)
    if(bone&&(l.type!=='model'||!resources.get(l.asset)?.model?.rig?.nodes?.[+bone[1]]?.joint))return
    const base=baseValue(l,prop)
    if(Array.isArray(key.v)?!Array.isArray(base)||key.v.length!==base.length||base.some(x=>!Number.isFinite(x)):!Number.isFinite(base))return
    const ref=refFor(l,prop,key.f+offset)
    expanded[l.id]=true;refs.push(ref)
    return {ref,key:{...structuredClone(key),f:ref.f}}
  })
  if(move.some(a=>!a)){toast('请检查粘贴时间、图层锁定状态和属性类型');return true}
  edit(p=>{
    const layers=new Map(p.layers.map(a=>[a.id,a]))
    for(const {ref,key} of move){
      const l=layers.get(ref.id),keys=l.k[ref.prop]??=[]
      const index=indexAt(keys,key.f)
      if(keys[index]?.f===key.f)keys[index]=key
      else keys.splice(index+1,0,key)
    }
  },'',{expanded,keySelection:refs,selected:refs.at(-1).id,keyMenu:null})
  return true
}
export function marquee(e,px,blankClick){
  if(e.button!==0)return
  pause()
  const el=e.currentTarget.closest('.tlScroll')
  const s=get(),prior=e.shiftKey||e.ctrlKey||e.metaKey?s.keySelection:[]
  const start=[e.clientX+el.scrollLeft,e.clientY+el.scrollTop]
  const bounds=el.getBoundingClientRect(),label=el.querySelector('.trackLabel').offsetWidth
  const limits=[bounds.left+label,bounds.top+32,bounds.right,bounds.bottom]
  if(e.clientX<limits[0])return
  const band=document.createElement('div')
  band.className='keyMarquee'
  const layout=trackLayoutFor(el)
  const origin=layout?.virtual&&{
    x:el.querySelector('.ruler').getBoundingClientRect().left+el.scrollLeft,
    y:el.querySelector('.tlContent').getBoundingClientRect().top+el.scrollTop+el.querySelector('.rulerRow').offsetHeight
  }
  const dots=new Map()
  function collect(){
    if(origin)return
    for(const node of el.querySelectorAll('[data-key-ref]:not([data-locked])')){
      const r=node.getBoundingClientRect(),key=node.dataset.keyRef
      const x=r.left+r.width/2+el.scrollLeft,y=r.top+r.height/2+el.scrollTop
      dots.set(key+'|'+(node.dataset.curvePoint||''),{x,y,ref:refFromNode(node)})
    }
  }
  collect()
  let scrolledX=el.scrollLeft,scrolledY=el.scrollTop
  let moved=false,last='',raf,mouse
  function draw(){
    if(!mouse)return
    const {clientX:x,clientY:y}=mouse
    const direction=(n,min,max)=>n<min+8?-Math.min(18,(min+8-n)*.7):n>max-8?Math.min(18,(n-max+8)*.7):0
    const sx=direction(x,limits[0],limits[2]),sy=direction(y,limits[1],limits[3])
    // Virtual plots mount new rows while edge-scrolling a marquee.
    // Retain previously visited points in content space as they unmount.
    if(s.graph&&(scrolledX!==el.scrollLeft||scrolledY!==el.scrollTop)){
      collect();scrolledX=el.scrollLeft;scrolledY=el.scrollTop
    }
    if(sx||sy)el.scrollBy(sx,sy)
    const left=el.scrollLeft,top=el.scrollTop
    const x1=start[0],x2=clamp(x,limits[0],limits[2])+left
    const y1=start[1],y2=clamp(y,limits[1],limits[3])+top
    const a=Math.min(x1,x2),b=Math.min(y1,y2),c=Math.max(x1,x2),d=Math.max(y1,y2)
    const xa=Math.max(a-left,limits[0]),ya=Math.max(b-top,limits[1])
    Object.assign(band.style,{left:xa+'px',top:ya+'px',width:Math.max(0,Math.min(c-left,limits[2])-xa)+'px',height:Math.max(0,Math.min(d-top,limits[3])-ya)+'px'})
    const refs=new Map(prior.map(r=>[keyId(r),r]))
    if(origin)visitTrackKeys(layout,ref=>refs.set(keyId(ref),ref),(a-origin.x-4)/px,(c-origin.x+4)/px,b-origin.y-4,d-origin.y+4)
    else for(const k of dots.values())if(k.x>=a-4&&k.x<=c+4&&k.y>=b-4&&k.y<=d+4)refs.set(keyId(k.ref),k.ref)
    const ids=JSON.stringify([...refs.keys()])
    if(ids!==last){last=ids;patch({keySelection:[...refs.values()],keyMenu:null,boxing:true})}
    if(sx||sy)raf=requestAnimationFrame(draw)
  }
  drag(e,(dx,dy,ev)=>{
    if(!moved&&Math.hypot(dx,dy)<3)return
    if(!moved){document.body.appendChild(band);moved=true}
    mouse=ev;cancelAnimationFrame(raf);draw()
  },ev=>{
    mouse=null;cancelAnimationFrame(raf);band.remove()
    if(!moved){if(!prior.length)chooseKeys([]);blankClick?.(ev);return}
    chooseKeys(get().keySelection,{boxing:false})
  },'crosshair',true)
}


// One gesture uses a fixed starting selection. Moving a group never discards
// another key, and the same frame delta is applied to every selected property.
export function startKeyDrag(e,ref,px,{snap,adjust,begin,end,extra,isolated}={}){
  if(e.button!==0)return
  pause();e.stopPropagation()
  const s=get(),l=s.p.layers.find(l=>l.id===ref.id)
  if(!l||l.locked)return
  const multi=e.ctrlKey||e.metaKey||e.shiftKey,chosen=includesKey(s.keySelection,ref)
  const layerById=new Map(s.p.layers.map(l=>[l.id,l]))
  const others=s.keySelection.filter(a=>!sameKey(a,ref)&&!layerById.get(a.id)?.locked)
  if(multi&&chosen){chooseKeys(others);return}
  const take=chosen||multi?[...others,ref]:[ref]
  const refs=isolated?take.filter(r=>r.id===ref.id&&r.prop===ref.prop):take
  const rest=isolated?take.filter(r=>r.id!==ref.id||r.prop!==ref.prop):[]
  chooseKeys(take,{frame:clamp(ref.f,0,s.p.frames-1),...extra})
  const ids=new Set(refs.map(keyId))
  const tracks=new Map()
  let min=-Infinity,max=Infinity,step=0,moved=false
  for(const a of refs){
    min=Math.max(min,-a.f);max=Math.min(max,s.p.frames-1-a.f)
    const tk=JSON.stringify([a.id,a.prop])
    if(!tracks.has(tk)){
      const layer=layerById.get(a.id),keys=layer.k[a.prop]
      const fixed=new Set(keys.filter(k=>!ids.has(keyId(refFor(layer,a.prop,k.f)))).map(k=>k.f))
      tracks.set(tk,{id:a.id,prop:a.prop,times:new Set(),fixed})
    }
    tracks.get(tk).times.add(a.f)
  }
  begin?.()
  drag(e,(dx,dy,ev)=>{
    if(!moved&&Math.hypot(dx,dy)<2)return
    moved=true
    const frame=snap?snap(ref.f+dx/px,ev):Math.round(ref.f+dx/px)
    let delta=clamp(frame-ref.f,min,max)
    if(delta!==step){
      for(const {times,fixed} of tracks.values()){
        for(const t of times)if(fixed.has(t+delta)){delta=step;break}
      }
    }
    if(delta===step&&!adjust)return
    const sel=refs.map(a=>({...a,f:a.f+delta}))
    editTracks(refs,p=>{
      const layers=new Map(p.layers.map(l=>[l.id,l]))
      for(const {id,prop,times} of tracks.values()){
        const l=layers.get(id),keys=l.k[prop]
        // Rebuild from the drag start so returning to the initial Y or
        // time also restores any speed handles edited on the previous move.
        if(delta){
          for(const k of keys)if(times.has(k.f))k.f+=delta
          sorted(keys)
        }
      }
      adjust?.(p,delta,dy,ev,refs)
    },'moveKeyGroup',{keySelection:rest.length?[...rest,...sel]:sel,frame:ref.f+delta},layerById)
    step=delta
  },()=>{
    if(!moved&&chosen&&!multi&&refs.length>1)chooseKeys([ref],extra)
    end?.()
  },adjust?'move':'ew-resize',!!adjust)
}


export function nudgeKeys(step){
  const {p,keySelection:refs}=get()
  if(!refs.length)return
  const next=refs.map(r=>({...r,f:r.f+step}))
  const ids=new Set(refs.map(keyId))
  if(next.some(r=>r.f<0||r.f>=p.frames)){toast('已到达合成边界');return}
  const layers=new Map(p.layers.map(l=>[l.id,l]))
  for(const r of next){
    const layer=layers.get(r.id),keys=layer?.k[r.prop]
    if(layer?.locked||!keys)return
    if(!ids.has(keyId(r))&&keys[indexAt(keys,r.f)]?.f===r.f){toast('目标帧已有关键帧');return}
  }
  pause()
  edit(project=>{
    for(const l of project.layers){
      for(const [prop,keys] of Object.entries(l.k)){
        let changed=false
        for(const k of keys){
          if(ids.has(keyId(refFor(l,prop,k.f)))){k.f+=step;changed=true}
        }
        if(changed)sorted(keys)
      }
    }
  },'keysNudge',{keySelection:next,frame:next.at(-1).f,keyMenu:null})
}

