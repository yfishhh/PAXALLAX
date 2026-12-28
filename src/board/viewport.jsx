import React,{useState,useRef,useEffect,useLayoutEffect} from 'react'
import {Maximize,FlipHorizontal,RotateCcw,RotateCw,ZoomIn,ZoomOut,Eye} from 'lucide-react'
import {Button,Drop} from '../ui.jsx'
import {clamp} from '../math.mjs'
import {paintView} from './preview.mjs'
import {stamp,matteAt} from './data.mjs'

export function Terrain({model,view,api,onStroke,ready,locked,cancelStroke}){
  const host=useRef(null),grid=useRef(null),paper=useRef(null),cursor=useRef(null)
  const gesture=useRef(null),cache=useRef({}),flight=useRef(null)
  const [size,measure]=useState({w:8,h:8}),[zoom,scale]=useState(1),[rotation,turn]=useState(0),[mirror,flip]=useState(false),[pan,move]=useState([0,0])
  const {p,l,f,board,image}=model,{w,h}=board
  const {cut,tool,cfg,setScene,scene,raw,setRaw,space,background,setBackground,solo,onion,preview}=view
  const fit=Math.min((size.w-42)/(rotation%180?h:w),(size.h-42)/(rotation%180?w:h))
  const ratio=Math.max(.00001,fit*zoom)
  const sign=mirror?-1:1
  const c=Math.round(Math.cos(rotation*Math.PI/180)),s=Math.round(Math.sin(rotation*Math.PI/180))
  useLayoutEffect(()=>{
    const ro=new ResizeObserver(([n])=>measure({w:n.contentRect.width,h:n.contentRect.height}))
    ro.observe(host.current);return()=>ro.disconnect()
  },[])
  function reset(){scale(1);turn(0);move([0,0]);flip(false)}
  function zoomAt(next,x=0,y=0){
    const z=clamp(next,.07,42)
    move([x-(x-pan[0])*z/zoom,y-(y-pan[1])*z/zoom])
    scale(z)
  }
  function map(e,allowOutside=false){
    // Use the live paper bounds, including the dialog's opening transform.
    const r=grid.current.getBoundingClientRect()
    const dx=(e.clientX-r.left-r.width/2)*(s?h:w)/r.width,dy=(e.clientY-r.top-r.height/2)*(s?w:h)/r.height
    const x=sign*(dx*c+dy*s)+w/2,y=-dx*s+dy*c+h/2
    if(!allowOutside&&(x<0||y<0||x>w||y>h))return null
    return [Math.round(clamp(x,0,w)*10)/10,Math.round(clamp(y,0,h)*10)/10,e.pointerType==='pen'?Math.round(clamp(e.pressure||.09,.025,1)*100)/100:1]
  }
  const paint=()=>{
    if(!paper.current)return
    const pending=gesture.current
    const draft=pending&&!pending.pan&&!cut&&!['pipette','bucket'].includes(pending.mode)?{id:model.active.id,line:{...pending.cfg,mode:pending.mode,pts:pending.pts}}:null
    paintView(paper.current,image,p,l,f,board,{scene,draft,raw,solo,onion,showPoints:true,preview},cache.current)
    if(draft==null&&pending&&!pending.pan&&pending.pts.length){
      const cv=paper.current,g=cv.getContext('2d'),a=pending.pts
      g.save();g.scale(cv.width/w,cv.height/h)
      g.strokeStyle=pending.erase?'#ff725e':'#fff';g.fillStyle=g.strokeStyle;g.shadowColor='#111';g.shadowBlur=4;g.lineWidth=pending.mode==='lasso'?1.7/ratio:pending.cfg.size
      g.lineCap=g.lineJoin='round';g.globalAlpha=.72;g.beginPath()
      if(pending.mode==='region'){
        const p=a[0],q=a.at(-1)
        g.lineWidth=1.5/ratio;g.setLineDash([5/ratio,3/ratio])
        g.fillStyle='rgba(255,255,255,.13)'
        g.rect(p[0],p[1],q[0]-p[0],q[1]-p[1]);g.fill()
      }else{
        g.moveTo(a[0][0],a[0][1]);for(const [x,y] of a)g.lineTo(x,y)
      }
      if(a.length===1)g.lineTo(a[0][0]+.05,a[0][1])
      g.stroke()
      if(pending.mode==='lasso'){g.closePath();g.globalAlpha=.16;g.fill()}
      g.restore()
    }
    const small=api.current?.mini?.current
    if(small&&!gesture.current){
      const sw=252,sh=Math.max(36,Math.round(sw*h/w)),k=Math.min(1,145/sh)
      small.width=Math.max(1,Math.round(sw*k));small.height=Math.round(sh*k)
      small.getContext('2d').drawImage(paper.current,0,0,small.width,small.height)
    }
  }
  function draw(){
    if(!flight.current)flight.current=requestAnimationFrame(()=>{flight.current=0;paint()})
  }
  function end(){
    gesture.current=null;cancelAnimationFrame(flight.current);flight.current=null;paint()
  }
  useLayoutEffect(()=>{
    api.current={...api.current,canvas:paper.current,reset,end,zoomAt,zoom,center:(X,Y)=>{
      const dx=(.5-X)*w*sign*ratio,dy=(.5-Y)*h*ratio
      move([dx*c-dy*s,dx*s+dy*c])
    }}
    paint()
  })
  useEffect(()=>()=>cancelAnimationFrame(flight.current),[])
  function wheel(e){
    const r=host.current.getBoundingClientRect()
    zoomAt(zoom*Math.exp(-clamp(e.deltaY,-340,340)*.0018),e.clientX-r.left-size.w/2,e.clientY-r.top-size.h/2)
  }
  function point(e){
    if(!cursor.current)return
    const rect=host.current.getBoundingClientRect()
    const diameter=tool==='pipette'||tool==='color'||tool==='region'?12:Math.max(4,cfg.size*ratio)
    cursor.current.style.cssText='width:'+diameter+'px;height:'+diameter+'px;left:'+(e.clientX-rect.left)+'px;top:'+(e.clientY-rect.top)+'px;display:'+(space||tool==='hand'||!map(e)?'none':'block')
  }
  function down(e){
    if(gesture.current||!ready||e.button>2)return
    if(space||tool==='hand'||e.button===1){
      host.current.setPointerCapture(e.pointerId)
      gesture.current={pan:[e.clientX-pan[0],e.clientY-pan[1]],id:e.pointerId};return
    }
    if(locked)return
    const xy=map(e)
    if(!xy)return
    e.preventDefault()
    const right=e.button===2||e.button===5||e.altKey
    const mode=cut?tool:e.altKey?'pipette':right?'erase':tool==='brush'?cfg.brush:tool
    host.current.setPointerCapture(e.pointerId)
    const subtract=cut?right!==['minus','erase'].includes(tool):mode==='erase'
    const next={id:e.pointerId,pts:[xy],mode,erase:subtract,cfg:{...cfg,lockAlpha:model.active.lockAlpha,seed:Math.floor(Math.random()*0xfffffff)}}
    gesture.current=next
    if(['pipette','bucket','color'].includes(mode)){
      gesture.current=null;onStroke(next);return
    }
    draw()
  }
  function extend(e,final=false){
    const op=gesture.current
    point(e)
    if(!op||op.id!==e.pointerId)return
    if(op.pan){move([e.clientX-op.pan[0],e.clientY-op.pan[1]]);return}
    const batch=e.nativeEvent?.getCoalescedEvents?.()||[]
    for(const ev of batch.length?batch:[e]){
      const q=map(ev,true),last=op.pts.at(-1)
      if(Math.hypot(q[0]-last[0],q[1]-last[1])*ratio<.38)continue
      if(final)q[2]=last[2]
      if(e.shiftKey&&!cut){
        const anchor=op.pts[0],dx=q[0]-anchor[0],dy=q[1]-anchor[1]
        if(op.mode==='line'){
          const a=Math.round(Math.atan2(dy,dx)*4/Math.PI)*Math.PI/4,len=Math.hypot(dx,dy)
          q[0]=anchor[0]+len*Math.cos(a);q[1]=anchor[1]+len*Math.sin(a)
        }else if(['box','ellipse'].includes(op.mode))q[1]=anchor[1]+Math.sign(dy)*Math.abs(dx)
      }
      if(['box','line','ellipse','region'].includes(op.mode))op.pts[1]=q
      else op.pts.push(q)
    }
    if(!final)draw()
  }
  function up(e){
    const op=gesture.current
    if(!op||op.id!==e.pointerId)return
    extend(e,true);end()
    if(!op.pan)onStroke(op)
  }
  return <section className="bdMid">
    <div className="bdViewbar">
      <Drop tip="画板预览方式" className="bdScene" value={scene} options={cut?{overlay:'叠加检查',result:'透明结果',matte:'黑白遮罩'}:{result:'合并预览',paint:'只看笔迹'}} onChange={setScene}/>
      <Drop tip="画板底色" value={background} options={{check:'棋盘',black:'黑底',white:'白底',gray:'灰底'}} onChange={setBackground}/>
      <div className="spacer"/>
      <Button icon={Eye} tip="按住查看原画（反斜杠）" size={15} active={raw} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setRaw(true)}} onPointerUp={()=>setRaw(false)} onPointerCancel={()=>setRaw(false)} onClick={e=>{if(!e.detail)setRaw(!raw)}}/>
      <Button icon={FlipHorizontal} data-view-mirror="" tip="水平翻转视图 M" size={15} active={mirror} onClick={()=>flip(!mirror)}/>
      <Button icon={RotateCcw} size={14} tip="逆时针转动画布" onClick={()=>turn(rotation-90)}/>
      <Button icon={RotateCw} size={14} tip="顺时针转动画布" onClick={()=>turn(rotation+90)}/>
      <Button icon={ZoomOut} size={15} tip="缩小画布" onClick={()=>zoomAt(zoom/1.25)}/>
      <button className="bdZoom" title="显示原始大小" onClick={()=>zoomAt(1/Math.max(.00001,fit))}>{Math.round(ratio*100)}%</button>
      <Button icon={ZoomIn} size={15} tip="放大画布" onClick={()=>zoomAt(zoom*1.25)}/>
      <Button icon={Maximize} size={14} tip="适合画板 F" onClick={reset}/>
    </div>
    <div className={'bdCanvas'+(space||tool==='hand'?' grabbing':'')} ref={host} onWheel={wheel}
      onPointerDown={down} onPointerMove={extend} onPointerUp={up} onPointerCancel={end} onContextMenu={ev=>ev.preventDefault()}
      onDoubleClick={()=>{if(tool==='hand')reset()}} onPointerLeave={()=>{if(cursor.current)cursor.current.style.display='none'}}>
      <div className={'bdPaper '+background} ref={grid} style={{width:w*ratio,height:h*ratio,transform:'translate(-50%,-50%) translate('+pan[0]+'px,'+pan[1]+'px) rotate('+rotation+'deg) scaleX('+sign+')'}}>
        <canvas ref={paper} aria-label="素材画布"/>
      </div>
      <i ref={cursor} aria-hidden="true" className="bdCursor"/>
      {!ready&&<div className="bdLoading">读取画面…</div>}
    </div>
  </section>
}

