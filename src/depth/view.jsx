import React,{useEffect,useRef,useState,useLayoutEffect,useMemo} from 'react'
import {ZoomIn,ZoomOut,Scaling,Columns2,ChevronLeft,ChevronRight,ChevronsLeft,ChevronsRight,GripVertical,Pause,Play,TriangleAlert,RefreshCcw,Diamond} from 'lucide-react'
import {clamp,round,timecode} from '../math.mjs'
import {Button} from '../ui.jsx'
import {DepthPass} from './pass.mjs'
import {distribution,addPoint,captureStroke,shotAt} from './edit.mjs'
import {Segments,Field} from './controls.jsx'

const modes={source:'原图',map:'灰度',heat:'伪彩',contours:'等深线',result:'输出'}
const initial={zoom:1,x:0,y:0}
function position(frame,s,w,h){
  const fit=Math.min((s.w-20)/w,(s.h-20)/h),scale=Math.max(.00001,frame.zoom*fit)
  const sw=w*scale,sh=h*scale
  const maxX=Math.max(0,(sw-s.w+60)*.5),maxY=Math.max(0,(sh-s.h+60)*.5)
  return {width:sw,height:sh,x:clamp(frame.x,-maxX,maxX),y:clamp(frame.y,-maxY,maxY),scale}
}
function wheelZoom(frame,ratio,dx,dy,room,w,h){
  const {x,y}=position(frame,room,w,h)
  const zoom=clamp(frame.zoom*ratio,.25,24),k=zoom/frame.zoom
  const view={zoom,x:x*k+dx*(1-k),y:y*k+dy*(1-k)}
  const off=position(view,room,w,h)
  return {...view,x:off.x,y:off.y}
}
function progressMarkers(p,l,range,d){
  const n=range.last-range.start+1
  if(l.type!=='video')return []
  const count=Math.min(n,1500),hits=[]
  if(!Object.keys(d.frames).length)return []
  // Bound the cost of the overview on very long timelines. Never label an
  // interpolated depth as analysed. Exact frame status is shown separately.
  for(let i=0;i<count;i++){
    const k=Math.round((n-1)*i/Math.max(count-1,1))
    const frame=d.frames[shotAt(p,l,range.start+k).stamp]
    if(frame)hits.push({x:k*100/n,w:100/n,cut:!!frame.cut})
  }
  return hits
}
export function Ruler({api}){
  const {frame,go,range,p,layer:l,d,playing,play}=api,{start,last}=range,n=last-start+1
  const marks=useMemo(()=>progressMarkers(p,l,range,d),[p,l,range,d.frames])
  const ticks=useMemo(()=>[...new Set(Object.values(d.keys).flatMap(q=>q.map(row=>row[0])))].map(i=>l.origin+i)
    .filter(t=>t>=start&&t<=last).sort((a,b)=>a-b),[l,start,last,d.keys])
  const [a,b]=api.interval
  return <div className="dpRuler">
    <div className="dpRail">
      {l.type==='video'&&<span className="dpRange" style={{left:(a-start)*100/n+'%',width:(b-a+1)*100/n+'%'}}/>}
      <div className="dpTicks">{marks.map((m,i)=><i key={i} className={m.cut?'cut':''} style={{left:m.x+'%',width:m.w+'%'}}/>)}</div>
      <input aria-label="深度图时间轴" type="range" disabled={n===1} min={start} max={last} step="1" value={frame}
        onChange={e=>go(+e.target.value)}/>
      <span className="dpPlayhead" style={{left:(frame-start)*100/Math.max(1,n-1)+'%'}}/>
      <div className="dpKeys">{ticks.map(t=><button key={t} title={timecode(t,p.fps)} onClick={()=>go(t)}
        style={{left:(t-start)*100/Math.max(1,n-1)+'%'}} aria-label={timecode(t,p.fps)} aria-pressed={t===frame}><Diamond size={9} fill="currentColor"/></button>)}</div>
    </div>
    <div className="dpTransport">
      <output>{timecode(frame,p.fps)}</output>
      <div className="dpRow">
        <Button icon={ChevronsLeft} size={15} tip="跳到起点" disabled={frame===start} onClick={()=>go(start)}/>
        <Button icon={ChevronLeft} tip="上一帧" disabled={frame===start} onClick={()=>go(frame-1)}/>
        <Button icon={playing?Pause:Play} size={15} tip={playing?'暂停预览':'播放预览'} disabled={n===1} onClick={()=>play(!playing)}/>
        <Button icon={ChevronRight} tip="下一帧" disabled={frame===last} onClick={()=>go(frame+1)}/>
        <Button icon={ChevronsRight} size={15} tip="跳到终点" disabled={frame===last} onClick={()=>go(last)}/>
      </div>
      <Field label="当前帧" value={frame} min={start} max={last} change={go} digits={0} step={1}/>
    </div>
  </div>
}

export function Viewer({api}){
  const {viewer,source,pair,shot,tab,view,show,live,brush,size,pick,selectPick,ready,busy,frame,
    playing,play,histogramChanged,stageReady,space}=api
  const [room,resize]=useState({w:1,h:1}),[fit,transform]=useState(initial)
  const [split,compare]=useState(false),[wipe,slide]=useState(.5),[sample,inspect]=useState(null)
  const [ink,stroke]=useState(null),[fault,fail]=useState(''),[generation,reset]=useState(0)
  const box=useRef(),canvas=useRef(),cursor=useRef(),drag=useRef(null),pending=useRef(0),last=useRef(null),draw=useRef(null)
  const w=api.width,h=api.height
  const {width,height,x,y,scale}=position(fit,room,w,h)
  const pan=space||!pick&&(tab!=='paint'||!pair||view==='source')
  const painting=tab==='paint'&&!pan&&!pick&&!playing
  const badge=pick?{low:'点选黑场参考',high:'点选白场参考',focal:'点选对焦深度',value:'吸取笔刷深度'}[pick]:
    !pair&&api.total?'该帧没有深度图':!pair?'先生成、导入或手绘深度图':view==='source'?null:
      tab==='paint'?'按住 Alt 取样':null
  useLayoutEffect(()=>{
    const root=box.current
    const ob=new ResizeObserver(()=>resize({w:root.clientWidth,h:root.clientHeight}))
    ob.observe(root)
    function zoom(e){
      if(e.ctrlKey||Math.abs(e.deltaY)>0){
        e.preventDefault()
        if(drag.current)return
        const r=root.getBoundingClientRect()
        transform(prev=>wheelZoom(prev,Math.exp(-e.deltaY*.0016),e.clientX-r.x-r.width/2,e.clientY-r.y-r.height/2,{w:r.width,h:r.height},w,h))
      }
    }
    root.addEventListener('wheel',zoom,{passive:false})
    return ()=>{ob.disconnect();root.removeEventListener('wheel',zoom);cancelAnimationFrame(pending.current)}
  },[w,h])
  useLayoutEffect(()=>{
    const node=canvas.current
    function lost(e){e.preventDefault();fail('显卡上下文已丢失，请重试。');stageReady(null)}
    function retry(){reset(v=>v+1)}
    node.addEventListener('webglcontextlost',lost)
    node.addEventListener('webglcontextrestored',retry)
    const gl=node.getContext('webgl2',{alpha:true,premultipliedAlpha:true,preserveDrawingBuffer:true,antialias:false,depth:false})
    let pass
    try{
      if(!gl)throw Error('WebGL 2 初始化失败。请更新显卡驱动并启用硬件加速。')
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
      pass=new DepthPass(gl)
      draw.current=pass;last.current=null;fail('')
    }catch(e){fail(e.message)}
    return ()=>{
      node.removeEventListener('webglcontextlost',lost);node.removeEventListener('webglcontextrestored',retry)
      pass?.dispose();draw.current=null;viewer.current=null
      queueMicrotask(()=>{if(!node.isConnected)gl?.getExtension('WEBGL_lose_context')?.loseContext()})
    }
  },[generation])
  useLayoutEffect(()=>{
    if(!ready||!draw.current)return
    const pass=draw.current
    let id=requestAnimationFrame(()=>{
      try{
        const token=source.token
        const texture=pass.source(source.image,token)
        pass.draw(texture,token,w,h,live,pair,shot.stamp,view,split?wipe:0,ink,tab==='paint'?api.overlay*.01:0)
        pass.display()
        if(pass.gl.isContextLost()||pass.gl.getError())throw Error('无法读取深度图，请重试。')
        viewer.current={pass,frame,token,settings:live,canvas:canvas.current}
        stageReady(token)
        if(!ink&&!playing&&pass.input.values!==last.current){
          last.current=pass.input.values
          histogramChanged(pair?distribution(last.current):null)
        }
        fail('')
      }catch(error){fail(error.message);stageReady(null)}
    })
    return ()=>cancelAnimationFrame(id)
  },[generation,source,ready,live,pair,shot,view,split,wipe,ink,playing,api.overlay,tab])
  useEffect(()=>{
    if(!pair){last.current=null;histogramChanged(null)}
    inspect(null)
  },[shot.stamp,pair])
  useEffect(()=>{if(pick&&view==='source')show('map')},[pick])
  function evtPoint(e){
    const r=canvas.current.getBoundingClientRect()
    return [(e.clientX-r.x)/r.width,(e.clientY-r.y)/r.height]
  }
  function pickHere(e){
    const [u,v]=evtPoint(e)
    const pass=viewer.current?.pass
    if(!pass?.valid)return
    const raw=pass.read(u,v,true),mapped=pass.read(u,v)
    inspect({raw,mapped})
    if(pick)api.take(pick,raw,mapped)
    else if(tab==='paint')api.take('value',raw,mapped)
    else if(tab==='effect'&&live.mode!=='map')api.take('focal',raw,mapped)
    selectPick('')
  }
  function dot(e,line){
    const [u,v]=evtPoint(e)
    const force=e.pointerType==='pen'&&brush.pressure?clamp(e.pressure,.12,1):1
    addPoint(line,u,v,force,size)
  }
  function pointerDown(e){
    if(busy||e.button===2||drag.current||!ready)return
    const [u,v]=evtPoint(e)
    const within=u>=0&&u<=1&&v>=0&&v<=1
    if(playing)play(false)
    if(e.button===0&&pair&&within&&!space&&(pick||e.altKey)){pickHere(e);return}
    const root=e.currentTarget
    e.preventDefault();root.focus({preventScroll:true})
    if(e.button===0&&painting&&within&&brush.tool==='fill'){api.fill(u,v);return}
    root.setPointerCapture(e.pointerId)
    if(e.button===1||pan||!within||playing){
      drag.current={tool:'pan',x,y,sx:e.clientX,sy:e.clientY,id:e.pointerId};return
    }
    if(!pair||!painting)return
    let tool=brush.tool
    if(live.invert&&['near','far'].includes(tool))tool=tool==='near'?'far':'near'
    const line=captureStroke(tool,brush,api.layer.type==='video'&&brush.single,size,shot.stamp)
    dot(e,line);drag.current={tool:'paint',id:e.pointerId,line}
    stroke({...line})
  }
  function pointerMove(e){
    const [u,v]=evtPoint(e),active=drag.current,pen=cursor.current
    const within=u>=0&&u<=1&&v>=0&&v<=1
    if(pen){
      pen.hidden=!within||!painting||brush.tool==='ramp'||brush.tool==='fill'
      if(!pen.hidden){
        const s=Math.max(2,brush.size*scale)
        pen.style.width=pen.style.height=s+'px'
        pen.style.left=u*100+'%';pen.style.top=v*100+'%'
      }
    }
    if(!active||active.id!==e.pointerId)return
    if(active.tool==='pan'){
      transform({...fit,x:active.x+e.clientX-active.sx,y:active.y+e.clientY-active.sy});return
    }
    const events=e.nativeEvent.getCoalescedEvents?.()
    if(events?.length)for(const step of events)dot(step,active.line)
    else dot(e,active.line)
    if(!pending.current)pending.current=requestAnimationFrame(()=>{
      pending.current=0
      if(drag.current===active)stroke({...active.line})
    })
  }
  function pointerUp(e,abort=false){
    const active=drag.current
    if(active?.id!==e.pointerId)return
    drag.current=null;cancelAnimationFrame(pending.current);pending.current=0
    if(active.tool==='paint'){
      if(!abort){
        if(e.pointerType!=='pen')dot(e,active.line)
        api.paint(active.line)
      }
      stroke(null)
    }
  }
  function wipeAt(e){slide(clamp(evtPoint(e)[0],.01,.99))}
  function zoomBy(amount){transform(prev=>wheelZoom(prev,amount,0,0,room,w,h))}
  return <div className="dpCenter">
    <div className="dpScope">
      <Segments value={view} label="深度预览" options={modes} change={v=>{if(v==='source')selectPick('');show(v)}}/>
      <Button active={split} tip="划像对比" icon={Columns2} size={15} disabled={!pair||view==='source'} onClick={()=>compare(!split)}/>
    </div>
    <div className="dpWorkspace" tabIndex={-1} ref={box} data-cursor={pick?'sample':pan?'pan':'draw'} onPointerDown={pointerDown}
      onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={e=>pointerUp(e,true)} onLostPointerCapture={e=>pointerUp(e,true)}
      onPointerLeave={()=>{if(cursor.current)cursor.current.hidden=true}}
      onContextMenu={e=>e.preventDefault()}>
      <div className="dpImage" style={{width,height,left:'calc(50% + '+x+'px)',top:'calc(50% + '+y+'px)'}}>
        <canvas ref={canvas} key={generation} aria-label="深度图画面" width={w} height={h} data-frame={api.rendered?frame:''}/>
        <div ref={cursor} className="dpBrushCursor" hidden/>
        {ink?.tool==='ramp'&&<svg className="dpLine" viewBox="0 0 100 100" preserveAspectRatio="none">
          <line x1={100*ink.points[0][0]} y1={100*ink.points[0][1]} x2={100*ink.points.at(-1)[0]} y2={100*ink.points.at(-1)[1]}/>
        </svg>}
        {split&&view!=='source'&&pair&&<button className="dpWipe" style={{left:wipe*100+'%'}} aria-label="划像位置"
          onPointerDown={e=>{e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);wipeAt(e)}}
          onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))wipeAt(e)}}
          onKeyDown={e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();e.stopPropagation();slide(clamp(wipe+(e.key==='ArrowLeft'?-.01:.01),.01,.99))}}}>
          <GripVertical size={13}/></button>}
      </div>
      {badge&&!ink&&<div className="dpBadge">{badge}</div>}
      {sample&&!badge&&<div className="dpBadge">{'深度值'}　{round(sample.mapped*100/65535,2)}%　{sample.mapped} / 65535</div>}
      {fault&&<div className="dpFault" role="alert" onPointerDown={e=>e.stopPropagation()}>
        <TriangleAlert size={20}/><span>{fault}</span>
        <Button icon={RefreshCcw} kind="soft" onClick={()=>reset(v=>v+1)}>重试</Button>
      </div>}
      {!ready&&!fault&&<span className="dpReading">{api.error?'无法读取素材':'正在读取画面…'}</span>}
    </div>
    <div className="dpZoom">
      <span>{w} × {h}</span>
      <div className="dpRow">
        <Button icon={ZoomOut} tip="缩小" size={14} onClick={()=>zoomBy(.8)}/>
        <button className="dpScale" title="实际像素" onClick={()=>zoomBy(1/scale)}>{Math.round(scale*100)}%</button>
        <Button icon={ZoomIn} tip="放大" size={14} onClick={()=>zoomBy(1.25)}/>
        <Button icon={Scaling} tip="适应窗口" size={14} onClick={()=>transform(initial)}/>
      </div>
      <span>{pair?.exact?'已记录':pair?.two?'插值':pair?'沿用':'未记录'}</span>
    </div>
    <Ruler api={api}/>
  </div>
}

