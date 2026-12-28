import React,{memo,useRef,useEffect,useState,useLayoutEffect} from 'react'
import {timecode,clamp} from './math.mjs'
import {drag} from './ui.jsx'
import {get,seek as goTo,pause,useStudio} from './state.mjs'
import {nearbyMarkers,visibleMarkers} from './beat-marks.mjs'

const TAU=2*Math.PI
const seek=frame=>goTo(frame,true,true)
function seekKey(e){
  const {frame,p}=get(),n=e.shiftKey?10:1
  const dir=e.currentTarget.getAttribute('aria-orientation')==='vertical'?-1:1
  const targets={ArrowLeft:frame-n,ArrowRight:frame+n,ArrowUp:frame+dir*n,ArrowDown:frame-dir*n,Home:0,End:p.frames-1,PageUp:frame+dir*p.fps,PageDown:frame-dir*p.fps}
  if(!Object.hasOwn(targets,e.key))return
  e.stopPropagation();e.preventDefault();seek(targets[e.key])
}
function attrs(frame,p){
  return {role:'slider',tabIndex:0,'aria-valuemin':0,'aria-valuemax':p.frames-1,'aria-valuenow':frame,
    'aria-valuetext':timecode(frame,p.fps),onKeyDown:seekKey}
}

const Scale=memo(function Scale({fps}){
  const n=Math.min(60,Math.max(12,Math.round(fps)))
  return <g stroke="currentColor" strokeLinecap="round">
    {Array.from({length:n},(_,i)=><path key={i} d={i%5?'M24 2.4v2.2':'M24 2v4.1'} strokeWidth={i%5?1:1.6} transform={'rotate('+i*360/n+' 24 24)'}/>)}
  </g>
})
export function FrameDial({s:{p,frame}}){
  const dial=useRef(null)
  useEffect(()=>{
    const el=dial.current
    let pending=0,at=0
    function turn(e){
      if(!e.deltaY||e.ctrlKey||e.metaKey)return
      e.preventDefault();e.stopPropagation()
      const now=performance.now()
      if(now-at>180||pending*e.deltaY<0)pending=0
      at=now;pending+=e.deltaY*(e.deltaMode?40:1)
      if(Math.abs(pending)<20)return
      seek(get().frame+Math.sign(pending)*(e.shiftKey?10:1))
      pending=0
    }
    el.addEventListener('wheel',turn,{passive:false})
    return()=>el.removeEventListener('wheel',turn)
  },[])
  const start=e=>{
    if(e.button!==0)return
    pause()
    const el=e.currentTarget,box=el.getBoundingClientRect()
    el.focus({preventScroll:true})
    const cx=box.left+box.width/2,cy=box.top+box.height/2
    const angle=ev=>Math.atan2(ev.clientY-cy,ev.clientX-cx)
    const direct=Math.hypot(e.clientX-cx,e.clientY-cy)<box.width*.2
    let prev=angle(e),value=frame,moved=false,lastX=0
    drag(e,(dx,dy,ev)=>{
      if(!moved&&Math.abs(dx)+Math.abs(dy)<2)return
      moved=true
      const a=angle(ev),d=a-prev
      if(!direct&&Math.hypot(ev.clientX-cx,ev.clientY-cy)<4)return
      const delta=direct?(dx-lastX)/4:Math.atan2(Math.sin(d),Math.cos(d))*p.fps/TAU
      value=clamp(value+delta*(ev.shiftKey?10:ev.altKey ? .25 : 1),0,p.frames-1)
      if(get().frame!==Math.round(value))seek(value)
      prev=a;lastX=dx
    },ev=>{
      if(!moved&&ev.type==='pointerup'){
        if(direct)seek(frame+(e.shiftKey?-1:1))
        else seek(frame-frame%p.fps+Math.round(((prev/TAU+1.25)%1)*p.fps)%p.fps)
      }
    },direct?'ew-resize':'grabbing')
  }
  const ratio=(frame%p.fps)/p.fps
  return <div className="frameDial" ref={dial} {...attrs(frame,p)} aria-label="逐帧轮" title="转动一圈移动一秒，拖中心或滚轮逐帧移动。Shift 加速，Alt 精调" onPointerDown={start}>
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <Scale fps={p.fps}/>
      <circle className="dialWell" cx="24" cy="24" r="14.75"/>
      <circle className="dialArc" cx="24" cy="24" r="14.75" pathLength="100" transform="rotate(-90 24 24)" strokeDasharray={100*ratio+' 100'}/>
      <g transform={'rotate('+(ratio*360)+' 24 24)'}>
        <path d="M24 1.8v7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/>
        <circle cx="24" cy="15" r="2.8" fill="currentColor"/>
      </g>
    </svg>
  </div>
}

const lanes=7
const Miniature=memo(function Miniature({p,selected,start,end}){
  const px=300/p.frames,marks=visibleMarkers(p,0,p.frames,px)
  const tracks=p.layers.filter(l=>!l.hidden||l.id===selected)
  const index=tracks.findIndex(l=>l.id===selected)
  const first=clamp(index-3,0,Math.max(0,tracks.length-lanes))
  const clips=tracks.slice(first,first+lanes)
  const slot=Math.min(5.25,21/Math.max(1,clips.length)),origin=19.5-clips.length*slot/2
  return <svg viewBox="0 0 36 300" preserveAspectRatio="none" aria-hidden="true">
    <path className="msGrid" d={Array.from({length:41},(_,i)=>'M2 '+(i*7.5)+'h'+(i%5?3:8)).join(' ')}/>
    <rect className="msSpan" x="8" y={px*start} width="22" height={Math.max(1,px*(end-start))}/>
    {clips.map((l,i)=><rect key={l.id} x={origin+i*slot} width={slot-1} y={px*l.start} height={Math.max(.75,(l.end-l.start)*px)} className={l.id===selected?'msCurrent':'msTrack'}/>)}
    <path className="msMarks" d={marks.map(m=>'M'+(m.kind==='accent'?24:29)+' '+m.f*px+'H34').join(' ')}/>
  </svg>
})
function VisibleSpan({zoom}){
  const el=useRef(null)
  useLayoutEffect(()=>{
    const scroll=document.querySelector('.directorWing .tlScroll')
    if(!scroll||zoom<=1)return
    const place=()=>{
      const dx=scroll.scrollWidth-scroll.clientWidth
      el.current.style.top=(dx>0?100*(1-1/zoom)*scroll.scrollLeft/dx:0)+'%'
    }
    const observer=new ResizeObserver(place)
    scroll.addEventListener('scroll',place,{passive:true})
    observer.observe(scroll)
    place()
    return()=>{scroll.removeEventListener('scroll',place);observer.disconnect()}
  },[zoom])
  return zoom>1?<i className="overviewWindow" aria-hidden="true" ref={el} style={{height:100/zoom+'%'}}/>:null
}
export function ProjectOverview(){
  const s=useStudio()
  const {p,frame,selected,workStart,workEnd}=s
  const [hover,inspect]=useState(null)
  const pick=(el,ev)=>{
    const r=el.getBoundingClientRect()
    const f=clamp(Math.round((ev.clientY-r.top)/r.height*(p.frames-1)),0,p.frames-1)
    if(ev.shiftKey){
      const near=nearbyMarkers(p.markers,f)
      return near.reduce((best,x)=>Math.abs(x-f)<Math.abs(best-f)?x:best,near[0]??f)
    }
    return f
  }
  function start(e){
    if(e.button!==0)return
    const el=e.currentTarget
    el.focus({preventScroll:true})
    let last
    const move=ev=>{const f=pick(el,ev);if(f===last)return;last=f;inspect(f);seek(f)}
    move(e);drag(e,(_x,_y,ev)=>move(ev),()=>inspect(null),'ns-resize')
  }
  const percent=f=>(f*100/Math.max(1,p.frames-1))+'%'
  return <div className="projectOverview" {...attrs(frame,p)} aria-label="全片总览" aria-orientation="vertical"
    title="全片总览。上下拖动跳转，按住 Shift 吸附标记" onPointerDown={start}
    onPointerMove={e=>{if(!e.buttons)inspect(pick(e.currentTarget,e))}} onPointerLeave={()=>inspect(null)}>
    <Miniature {...{p,selected}} start={workStart||0} end={workEnd??p.frames}/>
    <VisibleSpan zoom={s.tlZoom}/>
    <i className="overviewHead" style={{top:percent(frame)}}/>
    {hover!=null&&<span className="overviewTime" style={{top:percent(hover)}}>{timecode(hover,p.fps)}</span>}
  </div>
}
