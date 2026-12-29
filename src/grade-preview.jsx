import React,{useRef,useLayoutEffect,useState} from 'react'
import {MoveHorizontal,RefreshCw,ChevronLeft,ChevronRight,ScanEye} from 'lucide-react'
import {Renderer} from './renderer.mjs'
import {sourceOf,seekExact,amplitudeFor} from './media.mjs'
import {Button} from './ui.jsx'
import {timecode,clamp} from './math.mjs'
import {measureGrade,Scopes} from './grade-scopes.jsx'
import {AreaOverlay} from './grade-area.jsx'

function draftComp(p,target,g,mix){
  if(!g&&!target.existing)return p
  const layer={...target.layer,grade:g,gradeMix:mix,k:{...target.layer.k},expr:{...target.layer.expr}}
  delete layer.k.gradeMix;delete layer.expr.gradeMix
  return {...p,layers:target.existing?p.layers.map(it=>it.id===layer.id?layer:it):[layer,...p.layers]}
}

export function GradePreview({p,target,draft,mix,frame,move,mode,setMode,picker,take,mask,engine,base,setBase,info,outline,set}){
  const before=useRef(null),after=useRef(null),pair=useRef(null),box=useRef(null)
  const [active,setActive]=useState(null),[waiting,wait]=useState(true),[error,report]=useState(''),[retry,restart]=useState(0)
  const [split,divide]=useState(50),[holding,hold]=useState(false),[viewport,resize]=useState([640,360])
  const [processed,setProcessed]=useState(null),[loupe,sample]=useState(null)
  const scale=Math.min(1,1440/Math.max(p.width,p.height)),w=Math.max(2,Math.round(p.width*scale)),h=Math.max(2,Math.round(p.height*scale))
  const fit=Math.min(viewport[0]/p.width,viewport[1]/p.height)
  const dims={width:Math.max(1,Math.floor(fit*p.width)),height:Math.max(1,Math.floor(fit*p.height))}
  useLayoutEffect(()=>{
    const ob=new ResizeObserver(([e])=>resize([Math.max(1,e.contentRect.width-28),Math.max(1,e.contentRect.height-28)]))
    ob.observe(box.current)
    return()=>ob.disconnect()
  },[])
  useLayoutEffect(()=>{
    let r
    try{r=engine.current=new Renderer(document.createElement('canvas'),sourceOf)}catch(e){report(e.message)}
    return()=>{
      if(!r)return
      r.dispose();r.gl.getExtension('WEBGL_lose_context')?.loseContext()
      if(engine.current===r)engine.current=null
    }
  },[retry])
  useLayoutEffect(()=>{
    const r=engine.current
    if(!r)return
    const controller=new AbortController(),{signal}=controller
    wait(true);report('');setActive(null)
    const id=requestAnimationFrame(async()=>{
      try{
        await seekExact(p,frame,false,signal)
        if(signal.aborted)return
        const opts={width:w,height:h,amplitudeFor,amplitude:amplitudeFor(p,frame)}
        r.render(draftComp(p,target,null,100),frame,opts)
        const ctx=before.current.getContext('2d',{willReadFrequently:true})
        ctx.clearRect(0,0,w,h);ctx.drawImage(r.canvas,0,0)
        const baseImage=measureGrade(before.current)
        setBase(baseImage)
        setActive({opts,frame,target})
      }catch(e){if(!signal.aborted){report(e.message);wait(false)}}
    })
    return()=>{controller.abort();cancelAnimationFrame(id)}
  },[p,frame,target,w,h,retry])
  useLayoutEffect(()=>{
    const r=engine.current
    if(!r||!active||active.frame!==frame||active.target!==target)return
    const id=requestAnimationFrame(()=>{
      try{
        r.render(draftComp(p,target,draft,mask?100:mix),frame,{...active.opts,gradeKey:mask?target.layer.id:null})
        const ctx=after.current.getContext('2d')
        ctx.clearRect(0,0,w,h);ctx.drawImage(r.canvas,0,0)
        setProcessed(measureGrade(after.current))
        report('');wait(false)
      }catch(e){report(e.message);wait(false)}
    })
    return()=>cancelAnimationFrame(id)
  },[active,frame,target,draft,mix,mask])
  function point(e){
    const rect=pair.current.getBoundingClientRect()
    const x=clamp((e.clientX-rect.left)/rect.width,0,1),y=clamp((e.clientY-rect.top)/rect.height,0,1)
    if(!picker){if(pair.current.hasPointerCapture(e.pointerId)&&mode==='split')divide(Math.round(x*1000)/10);return}
    const g=before.current.getContext('2d'),r=Math.min(w,h,5)
    const data=g.getImageData(clamp(Math.floor(x*w-r/2),0,w-r),clamp(Math.floor(y*h-r/2),0,h-r),r,r).data
    const rgb=[0,0,0]
    for(let i=0;i<data.length;i+=4)for(let j=0;j<3;j++)rgb[j]+=data[i+j]
    const colors=rgb.map(v=>Math.round(v/r/r))
    sample({x,y,colors})
    return colors
  }
  const view=holding||picker?'before':mode
  return <div className="ccViewer">
    <div className="ccCompare">
      <div className="ccSeg">{[['before','原画'],['split','划像'],['after','调色后']].map(([key,title])=>
        <button key={key} aria-pressed={mode===key} onClick={()=>setMode(key)}>{title}</button>)}</div>
      <div className="spacer"/>
      <Button icon={ScanEye} size={15} tip="按住查看原画" active={holding}
        onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);hold(true)}} onLostPointerCapture={()=>hold(false)}
        onKeyDown={e=>{if(['Enter',' '].includes(e.key))hold(true)}} onKeyUp={()=>hold(false)} onBlur={()=>hold(false)}>按住对比</Button>
    </div>
    <div className="ccPicture" ref={box}>
      <div className={'ccFrames '+(picker?'sampling':view)} ref={pair} style={dims}
        onPointerDown={e=>{
          if(e.button!==0||waiting||error)return
          if(picker){take(point(e));sample(null)}
          else if(mode==='split'){e.currentTarget.setPointerCapture(e.pointerId);point(e)}
        }} onPointerMove={point} onPointerLeave={()=>sample(null)}>
        <canvas width={w} height={h} ref={before} aria-label="原画预览"/>
        <canvas width={w} height={h} ref={after} aria-label="调色预览" style={{clipPath:'inset(0 0 0 '+(view==='split'?split:view==='before'?100:0)+'%)'}}/>
        {view==='after'&&outline&&draft.windowMode!=='off'&&!waiting&&!error&&<AreaOverlay g={draft} set={set} {...dims}/>}
        {view==='split'&&<div className="ccCut" style={{left:split+'%'}}><MoveHorizontal size={18}/></div>}
        {picker&&loupe&&<div className="ccLoupe" style={{left:'clamp(0px,'+loupe.x*100+'%,100% - 117px)',top:loupe.y*100+'%',transform:loupe.y>.75?'translateY(-150%)':'translateY(16px)'}}><i style={{background:'rgb('+loupe.colors.join(',')+')'}}/>{loupe.colors.join(' ')}</div>}
      </div>
      {view==='split'&&<input type="range" className="ccSplitInput" aria-label="划像位置" value={split} onChange={e=>divide(+e.target.value)} min={0} max={100} step={.5}/>}
      {waiting&&!error&&<div className="ccTip">正在准备画面…</div>}
      {error&&<div className="ccTip ccFail" role="alert">{error}<Button icon={RefreshCw} size={14} onClick={()=>restart(retry+1)}>重试</Button></div>}
      {!waiting&&!error&&(info||picker||mask)&&<div className="ccTip">{picker?'单击原画取样，按 Esc 退出':info||'白色区域将应用调色'}</div>}
    </div>
    <div className="ccTime"><Button icon={ChevronLeft} size={14} tip="调色上一帧" disabled={frame<=0} onClick={()=>move(frame-1)}/>
      <time>{timecode(frame,p.fps)}</time>
      <Button icon={ChevronRight} size={14} tip="调色下一帧" disabled={frame>=p.frames-1} onClick={()=>move(frame+1)}/>
      <input type="range" aria-label="调色预览帧" value={frame} onChange={e=>move(+e.target.value)} min={0} max={p.frames-1} step={1}/>
    </div>
    <Scopes stats={view==='before'?base:processed}/>
  </div>
}
