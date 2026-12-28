import React,{useRef,useState,useEffect,useLayoutEffect} from 'react'
import {MotionFrame} from './track-frame.jsx'
import {resources} from './media.mjs'
import {scaleSpace,applyH,areaOf,rectangle,quadMap,inside,convex,stabilizeMap} from './plane-geometry.mjs'
import {mm,warp} from './vision.mjs'
import {clamp} from './math.mjs'
import {drawSource} from './sources.mjs'
import {aspectMap} from './plane-actions.mjs'
import {Button} from './ui.jsx'
import {Maximize,ZoomIn,ZoomOut,Eye,Grid2X2} from 'lucide-react'

const pathString=points=>points.map(p=>p.join(',')).join(' ')
function viewMatrix(h,w,height){
  if(!h||!w||!height)return
  const m=scaleSpace(h,w,height)
  return 'matrix3d('+[m[0],m[3],0,m[6],m[1],m[4],0,m[7],0,0,1,0,m[2],m[5],0,m[8]].join(',')+')'
}
// A live placement proof in the tracker. Rendering the actual composition
// still uses project.sceneAt, including its masks, effects and animation.
function PinProof({p,host,take,pose,size,keep}){
  const ref=useRef(null)
  useLayoutEffect(()=>{
    const cv=ref.current
    if(!cv)return
    if(host.type==='image'){
      const img=resources.get(host.asset)?.el
      if(!img)return
      cv.width=Math.min(1440,host.w);cv.height=Math.min(1440,host.h)
      const ctx=cv.getContext('2d')
      ctx.setTransform(host.mirrorX?-1:1,0,0,host.mirrorY?-1:1,host.mirrorX?cv.width:0,host.mirrorY?cv.height:0)
      ctx.drawImage(img,0,0,cv.width,cv.height)
    }else{
      const temp=document.createElement('canvas')
      const b=drawSource(temp,host,1,1,1,p,take.ref)
      cv.width=Math.max(1,Math.round(temp.width*b.w/b.width));cv.height=Math.max(1,Math.round(temp.height*b.h/b.height))
      cv.getContext('2d').drawImage(temp,(cv.width-temp.width)*.5,(cv.height-temp.height)*.5)
    }
  },[host,take.ref,p])
  const map=mm(pose,aspectMap(take,host,p,keep))
  return <canvas className="planeProof" ref={ref} aria-label="四角贴合位置预览" style={{transform:viewMatrix(map,size.w,size.h)}}/>
}
function SurfaceGrid({quad,w,h}){
  const matrix=quadMap(quad)
  if(!matrix)return null
  return <g className="planeGrid">{[.25,.5,.75].flatMap((k,i)=>[
    [[k,0],[k,1]],[[0,k],[1,k]]
  ].map((line,j)=>{
    const [[a,b],[c,d]]=applyH(matrix,line)
    return <line key={i+'-'+j} x1={w*a} y1={h*b} x2={w*c} y2={h*d}/>
  }))}</g>
}
export function PlaneView({p,l,take,frame,pose,row,tool,selected,choose,editRegion,changeQuad,addHole,updateVertex,
  addVertex,deleteVertex,draft,addPoint,finish,cancelDraft,active,painted,fail,output,host,preview,locked,stop}){
  const mount=useRef(null),gate=useRef(null),gesture=useRef(null)
  const [size,resize]=useState({w:640,h:360}),[zoom,setZoom]=useState(1),[offset,pan]=useState([0,0])
  const [drag,feedback]=useState(null),[grid,gridOn]=useState(true),[clean,hide]=useState(false)
  useEffect(()=>{hide(false)},[tool])
  useLayoutEffect(()=>{
    const el=mount.current
    function measure(){
      const scale=Math.min((el.clientWidth-20)/p.width,(el.clientHeight-20)/p.height)
      if(scale>0)resize({w:p.width*scale,h:p.height*scale})
    }
    measure()
    const ob=new ResizeObserver(measure);ob.observe(el)
    return()=>ob.disconnect()
  },[p.width,p.height])
  const w=size.w*zoom,h=size.h*zoom,pt=([x,y])=>[x*w,y*h]
  const toPoints=path=>pathString(path.map(pt))
  const handle=tool==='correct'||tool==='surface'
  const track=take.rows.length>0
  const stabilized=preview&&track&&output.kind==='stabilize'&&stabilizeMap(pose,output.amount,output.zoom)
  const display=stabilized?mm(stabilized,pose):pose
  const quad=drag?.mode==='quad'?drag.points:applyH(display,take.surface)
  const area=drag?.mode==='area'?drag.points:applyH(display,take.area)
  const controls=handle?quad:tool==='edit'?area:[]
  const draftBox=drag?.mode==='box'?drag.points:null
  const style={width:w,height:h,transform:'translate('+offset[0]+'px,'+offset[1]+'px)'}
  const toNormal=e=>{
    const r=gate.current.getBoundingClientRect()
    return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]
  }
  const pagePoint=([x,y])=>[clamp(x,0,1),clamp(y,0,1)]
  function fit(){setZoom(1);pan([0,0])}
  function zoomTo(factor,event){
    const k=clamp(zoom*factor,.5,8),r=mount.current.getBoundingClientRect()
    const x=event?event.clientX-r.left-r.width/2:0,y=event?event.clientY-r.top-r.height/2:0
    pan([x-(x-offset[0])*k/zoom,y-(y-offset[1])*k/zoom])
    setZoom(k)
  }
  function down(e){
    if(locked||e.button>1)return
    e.preventDefault();stop()
    const start=toNormal(e)
    if(tool==='hand'||e.button===1){
      gesture.current={mode:'move',x:e.clientX,y:e.clientY,offset}
    }else if(stabilized||clean)return
    else if(tool==='polygon'){
      if(draft.length>=3&&(e.detail>=2||Math.hypot((start[0]-draft[0][0])*w,(start[1]-draft[0][1])*h)<12)){finish();return}
      if(e.detail<2)addPoint(pagePoint(start))
      return
    }else if(handle||tool==='edit'){
      const vertex=Number(e.target.dataset.vertex??-1)
      if(vertex<0&&!inside(controls,...start))return
      if(vertex>=0)choose(vertex)
      gesture.current={mode:handle?'quad':'area',vertex,start,source:controls}
    }else if(tool==='box'||tool==='exclude'){
      gesture.current={mode:'box',start:pagePoint(start)}
    }else return
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function move(e){
    const d=gesture.current
    if(!d)return
    if(d.mode==='move'){
      pan([clamp(d.offset[0]+e.clientX-d.x,-w*.8,w*.8),clamp(d.offset[1]+e.clientY-d.y,-h*.8,h*.8)])
      return
    }
    const [x,y]=toNormal(e),[a,b]=d.start
    if(d.mode==='box'){
      const [u,v]=pagePoint([x,y])
      d.points=rectangle(Math.min(a,u),Math.min(b,v),Math.max(a,u),Math.max(b,v))
    }else{
      const fine=e.shiftKey?.18:1
      d.points=d.source.map(([u,v],i)=>{
        if(i!==d.vertex&&d.vertex!==-1)return [u,v]
        const next=[u+(x-a)*fine,v+(y-b)*fine]
        return d.mode==='area'?pagePoint(next):next.map(c=>clamp(c,-1,2))
      })
    }
    feedback({mode:d.mode,points:d.points})
  }
  function release(e){
    const d=gesture.current
    gesture.current=null;feedback(null)
    if(!d?.points||e.type==='pointercancel')return
    const points=d.points
    if(d.mode==='box'&&areaOf(points)<.0001)return fail('请拖出一个稍大的区域，包含清晰的纹理。')
    if(d.mode==='quad'){
      if(!convex(points))return fail('四个角点不能交叉，请按顺时针排列。')
      changeQuad(points)
    }else if(tool==='exclude')addHole(points)
    else editRegion(points)
  }
  const nudge=(e,i)=>{
    if(e.key==='Delete'&&tool==='edit'){e.preventDefault();deleteVertex(i);return}
    const step=e.shiftKey?10:1,delta={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[e.key]
    if(!delta)return
    e.preventDefault();e.stopPropagation();choose(i)
    const [x,y]=controls[i]
    updateVertex(i,[x+delta[0]/p.width,y+delta[1]/p.height])
  }
  return <div className="planeFrame">
    <div className={'planeViewport'+(tool==='hand'?' hand':'')} ref={mount} onWheel={e=>{e.stopPropagation();zoomTo(e.deltaY<0?1.16:1/1.16,e)}}>
      <div className="planeGate" ref={gate} style={style}>
        <div className="planeClip">
          <MotionFrame {...{p,l,frame,painted,active,fail}} style={{transform:viewMatrix(stabilized,w,h)}}/>
          {preview&&host&&track&&['text','fit'].includes(output.kind)&&['text','shape','image'].includes(host.type)&&
            <PinProof p={p} host={host} take={take} pose={pose} size={{w,h}} keep={output.keep}/>}
        </div>
        <svg className="planeOverlay" role="group" aria-label="平面跟踪选区" data-tool={tool}
          onPointerDown={down} onPointerMove={move} onPointerCancel={release} onPointerUp={release}
          onLostPointerCapture={()=>{gesture.current=null;feedback(null)}}
          onDoubleClick={e=>{if(tool==='edit'&&e.target.dataset.vertex===undefined)addVertex(pagePoint(toNormal(e)))}}
          onContextMenu={e=>{e.preventDefault();if(tool==='polygon')cancelDraft();else if(tool==='edit'&&e.target.dataset.vertex!==undefined)deleteVertex(+e.target.dataset.vertex)}}>
          <defs><pattern id="planeExclude" width="7" height="7" patternUnits="userSpaceOnUse"><path d="M-1 1L1 -1M0 7L7 0M6 8L8 6" stroke="#ffcca4" opacity=".7"/></pattern></defs>
          {!clean&&!stabilized&&<>
            {!!area.length&&<polygon points={toPoints(area)} className="planeArea"/>}
            {take.holes.map((a,i)=><polygon key={i} points={toPoints(applyH(display,a))} className="planeHole"/>)}
            {row?.points?.map((v,i,arr)=>i%2?null:<circle key={i} cx={w*v} cy={h*arr[i+1]} r={2.2} className="planeFeature"/>)}
            {!!quad.length&&<>
              {grid&&<SurfaceGrid quad={quad} w={w} h={h}/>}
              <polygon points={toPoints(quad)} className="planeOutline"/>
            </>}
            {draft.length>0&&<><polyline points={toPoints(draft)} className="planePolygon"/>{draft.map(([x,y],i)=><circle key={i} cx={w*x} cy={h*y} r={i===0?6:3} fill="white"/>)}</>}
            {draftBox&&<polygon points={toPoints(draftBox)} className={tool==='exclude'?'planeHole':'planeArea'}/>}
            {controls.map(([x,y],i)=><g data-vertex={i} key={i} transform={'translate('+w*x+' '+h*y+')'}
              role="button" tabIndex={0} aria-label={(handle?'贴合角点 ':'区域顶点 ')+(i+1)} aria-pressed={selected===i} aria-keyshortcuts="ArrowUp ArrowRight ArrowDown ArrowLeft"
              onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();choose(i)}else nudge(e,i)}}
              onFocus={()=>choose(i)}>
              <circle r="13" fill="transparent"/><rect x="-5" y="-5" width="10" height="10" rx={handle?1:5}/>
              <text x="9" y="-8">{i+1}</text>
            </g>)}
          </>}
        </svg>
      </div>
      {!area.length&&!draft.length&&!drag&&<div className="planePrompt">在画面上拖框，框住同一平面上的纹理</div>}
    </div>
    <div className="planeZoom">
      <Button size={15} icon={ZoomOut} tip="缩小跟踪视图" onClick={()=>zoomTo(1/1.25)} disabled={zoom<=.5}/>
      <Button size={14} icon={Maximize} tip="适合跟踪视图" onClick={fit}>{Math.round(zoom*100)}%</Button>
      <Button size={15} icon={ZoomIn} tip="放大跟踪视图" onClick={()=>zoomTo(1.25)} disabled={zoom>=8}/>
      <span className="spacer"/>
      <Button size={15} icon={Grid2X2} tip="贴合网格" aria-pressed={grid} active={grid} onClick={()=>gridOn(!grid)}>网格</Button>
      <Button size={15} icon={Eye} tip="隐藏平面辅助线" aria-pressed={clean} active={clean} onClick={()=>hide(!clean)}>净预览</Button>
    </div>
  </div>
}
