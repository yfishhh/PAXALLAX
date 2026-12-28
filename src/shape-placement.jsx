import React,{useLayoutEffect,useRef,useState} from 'react'
import {X,LocateFixed} from 'lucide-react'
import {patch,get,addLayer,pause} from './state.mjs'
import {clamp,round} from './math.mjs'
import {contourNames} from './contour.mjs'
import {shapePaths} from './shape-style.mjs'
import {segments} from './mask-path.mjs'
import {Button,Drop} from './ui.jsx'
import {ContourIcon} from './vector-panel.jsx'
import './shape-placement.css'

// Keep the draft out of the project, history and renderer. Only a completed
// pointer gesture on the composition, or the explicit centre command, commits.
export function armShape(shape='rect'){
  pause()
  patch({tool:'placeShape',placeKind:shape,view:'camera',menu:null,layerMenu:null,pathView:false,maskVertex:null})
}
export function cancelShape(){
  if(get().tool==='placeShape')patch({tool:'select'})
}
function props(shape){
  return {shape,sides:shape==='polygon'?6:shape==='gear'?9:5,innerRadius:shape==='ring'?66:shape==='gear'?77:43}
}
function defaultSize(p,shape,square=false){
  const rect=shape==='rect'&&!square
  const scale=Math.min(1,p.width/960,p.height/540)
  return {w:Math.max(1,Math.round((rect?480:300)*scale)),h:Math.max(1,Math.round((rect?260:300)*scale))}
}
function commit(geom){
  const {p,tool,placeKind:shape,working,loading,playing,modal}=get()
  if(tool!=='placeShape'||working||loading||playing||modal)return
  const name=shape==='rect'?'':contourNames[shape]
  const options={...props(shape),...geom}
  if(name){
    const used=new Set(p.layers.map(l=>l.name))
    options.name=name
    for(let n=2;used.has(options.name);n++)options.name=name+' '+n
  }
  addLayer('shape',options)
}
export function ShapeBar({s}){
  const kind=s.placeKind
  return <div className="stageHead placementBar" role="group" aria-label="放置形状">
    <ContourIcon kind={kind} size={20}/>
    <Drop tip="待放置形状" options={contourNames} value={kind} onChange={placeKind=>patch({placeKind})}/>
    <i className="sep"/>
    <span role="status">单击放置，拖动绘制<em>　Shift 等比　Alt 从中心绘制</em></span>
    <div className="spacer"/>
    <Button tip="在合成中心放置" icon={LocateFixed} size={15} onClick={()=>commit(defaultSize(s.p,kind))}><span>居中</span></Button>
    <Button tip="取消放置 (Esc)" icon={X} size={15} onClick={cancelShape}><span>Esc</span></Button>
  </div>
}
function pathData(a){
  return 'M'+a[0]+','+a[1]+segments(a).map(([,b,c,d])=>'C'+b+' '+c+' '+d).join('')+'Z'
}
function bounds(p,kind,first,e){
  const {rect,x,y,px,py}=first
  const dx=e.clientX-px,dy=e.clientY-py
  if(Math.hypot(dx,dy)<4)return {x,y,...defaultSize(p,kind,e.shiftKey)}
  const factor=e.altKey?2:1
  let w=Math.max(1,Math.round(Math.abs(dx)*p.width/rect.width*factor))
  let h=Math.max(1,Math.round(Math.abs(dy)*p.height/rect.height*factor))
  if(e.shiftKey)w=h=Math.max(w,h)
  w=Math.min(16384,w);h=Math.min(16384,h)
  return {w,h,x:e.altKey?x:x+(dx<0?-w:w)*.5,y:e.altKey?y:y+(dy<0?-h:h)*.5}
}
export function ShapeDraft({p,kind}){
  const el=useRef(null),[draft,set]=useState(null)
  useLayoutEffect(()=>{
    const target=el.current.parentElement
    let first=null
    function reset(){
      if(!first)return
      const id=first.id
      first=null
      if(target.hasPointerCapture(id))target.releasePointerCapture(id)
      set(null)
    }
    function down(e){
      if(e.button!==0||!e.isPrimary||first||get().tool!=='placeShape')return
      const rect=target.getBoundingClientRect(),px=e.clientX,py=e.clientY
      if(!rect.width||!rect.height||px<rect.left||py<rect.top||px>rect.right||py>rect.bottom)return
      const x=clamp(round((px-rect.left)*p.width/rect.width,1),0,p.width)
      const y=clamp(round((py-rect.top)*p.height/rect.height,1),0,p.height)
      first={rect,x,y,px,py,id:e.pointerId}
      target.setPointerCapture(e.pointerId)
      e.preventDefault();e.stopPropagation()
    }
    function move(e){
      if(first?.id!==e.pointerId)return
      set(Math.hypot(e.clientX-first.px,e.clientY-first.py)<4?null:bounds(p,kind,first,e))
    }
    function up(e){
      if(first?.id!==e.pointerId)return
      const box=bounds(p,kind,first,e)
      reset()
      if(e.button===0&&p===get().p)commit(box)
    }
    function abort(e){if(first?.id===e.pointerId)reset()}
    const actions={pointerdown:down,pointermove:move,pointerup:up,pointercancel:abort,lostpointercapture:abort}
    for(const [type,fn] of Object.entries(actions))target.addEventListener(type,fn,true)
    window.addEventListener('blur',reset)
    return ()=>{
      for(const [type,fn] of Object.entries(actions))target.removeEventListener(type,fn,true)
      window.removeEventListener('blur',reset)
      reset()
    }
  },[p,kind])
  const d=draft&&shapePaths({...props(kind),...draft}).map(pathData).join('')
  return <svg className="placementDraft" ref={el} viewBox={'0 0 '+p.width+' '+p.height} preserveAspectRatio="none" aria-hidden="true">
    {draft&&<g transform={'translate('+draft.x+' '+draft.y+')'}>
      <path d={d} fill="#fff" fillOpacity=".2" fillRule="evenodd" stroke="#000" strokeWidth="3" vectorEffect="non-scaling-stroke"/>
      <path d={d} fill="none" stroke="#fff" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>
    </g>}
  </svg>
}
