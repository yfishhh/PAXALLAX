import React from 'react'
import {Focus,Camera,Box,Boxes,Scan,RotateCcw,Minimize2,Maximize2,Axis3d} from 'lucide-react'
import {Button,Drop,drag} from './ui.jsx'
import {changeObserver,focusObserver,select,maximizePane,resizePanes,defaultObserver} from './state.mjs'
import {isCustom,orientations,observerFor} from './views.mjs'
import {inverse,pos,clamp,round} from './math.mjs'

export function PaneToggle({s,index}){
  return <Button icon={s.maxPane?Minimize2:Maximize2} size={12} tip={s.maxPane?'还原多视图 (Alt+Enter)':'最大化视口 '+(index+1)+' (Alt+Enter)'} onClick={()=>maximizePane(index)}/>
}
export function PaneDividers({s,metrics,box}){
  const {x,y,cols,rows,xmin,ymin}=metrics
  if(s.maxPane)return null
  const vertical=cols.length===2,horizontal=rows.length===2
  function split(ev,X,Y){
    const a=x,b=y
    drag(ev,(dx,dy)=>resizePanes(X?clamp(a+dx/box[0],xmin,1-xmin):a,Y?clamp(b+dy/box[1],ymin,1-ymin):b),null,X&&Y?'move':X?'col-resize':'row-resize')
  }
  const bar=X=>{
    const min=X?xmin:ymin
    const set=t=>resizePanes(X?clamp(t,min,1-min):x,X?y:clamp(t,min,1-min))
    return <div className={'paneDivider '+(X?'col':'rowBar')} role="separator" aria-label={X?'左右视口比例':'上下视口比例'}
      aria-orientation={X?'vertical':'horizontal'} aria-valuemin={round(min*100,0)} aria-valuemax={round((1-min)*100,0)} aria-valuenow={round((X?x:y)*100,0)}
      tabIndex={0} title="拖动调整视口比例，双击均分" style={X?{left:cols[0]+1}:{top:rows[0]+1}}
      onPointerDown={e=>split(e,X,!X)} onDoubleClick={e=>{e.stopPropagation();set(.5)}}
      onKeyDown={e=>{
        if(e.altKey||e.ctrlKey)return
        const step=e.shiftKey?.1:.02
        if(!['ArrowLeft','ArrowUp','ArrowRight','ArrowDown','Home','End','Enter'].includes(e.key))return
        e.preventDefault();e.stopPropagation()
        set(e.key==='Home'?min:e.key==='End'?1-min:e.key==='Enter'?.5:(X?x:y)+(['ArrowLeft','ArrowUp'].includes(e.key)?-step:step))
      }}/>
  }
  return <>
    {vertical&&bar(true)}{horizontal&&bar(false)}
    {vertical&&horizontal&&<div className="paneJoint" title="同时调整四个视口，双击均分" style={{left:cols[0]+1,top:rows[0]+1}} onPointerDown={e=>split(e,true,true)} onDoubleClick={e=>{e.stopPropagation();resizePanes(.5,.5)}}/>}
  </>
}
const directions=[['right','left','X','#e59795'],['top','bottom','Y','#e3ce9f'],['front','back','Z','#90b8f2']]
const labels={right:'右视',left:'左视',top:'俯视',bottom:'仰视',front:'正视',back:'后视'}
export function Compass({mode,eye,cc}){
  const m=inverse(eye)
  const points=directions.flatMap(([a,b,label,color],i)=>[1,-1].map(sign=>{
    const p=[0,0,0]
    p[i]=(i===0?sign:-sign)
    const [x,y,z]=pos(m,...p,0)
    return {x:23*x,y:23*y,z,sign,dir:sign>0?a:b,label,color}
  })).sort((a,b)=>b.z-a.z)
  function snap(dir){
    const [yaw,pitch]=orientations[dir]
    changeObserver(mode,{...cc,yaw,pitch})
  }
  return <svg className="observerCompass" viewBox="-34 -34 68 68" aria-label="视角方向">
    {points.map(({x,y,z,sign,dir,label,color})=><g key={dir} onClick={()=>snap(dir)} onKeyDown={e=>{if(e.key==='Enter'){e.stopPropagation();snap(dir)}}}
      tabIndex="0" role="button" aria-label={'对齐到'+labels[dir]} style={{color}}>
      <title>对齐到{labels[dir]}</title>
      <line x1="0" y1="0" x2={x} y2={y} stroke={color} strokeWidth="1.35" opacity={z>.02?.42:.88}/>
      <circle cx={x} cy={y} r="9" fill="transparent" pointerEvents="all"/>
      <circle className="axisSpot" cx={x} cy={y} r={sign>0?7:3.6} stroke={color} fill={sign>0?color:'#141414'} strokeWidth="1"/>
      {sign>0&&<text x={x} y={y+3.2} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#141414">{label}</text>}
    </g>)}
  </svg>
}
export function ObserverControls({mode,cc,cam,current,s}){
  const custom=isCustom(mode),set=data=>changeObserver(mode,{...cc,...data})
  const visible=current?.three&&!current.hidden&&s.frame>=current.start&&s.frame<current.end
  return <div className="observerTools">
    {custom&&!cc.ortho&&<Drop className="observerLens" value={cc.lens||35} tip="观察焦距" options={[14,20,24,28,35,50,70,85,105,135].map(f=>[f,f+' mm'])} onChange={n=>set({lens:+n})}/>}
    {custom&&<Button size={14} icon={cc.ortho?Box:Boxes} tip={cc.ortho?'切换到透视投影':'切换到正交投影'} active={cc.ortho} onClick={()=>set({ortho:!cc.ortho})}/>}
    {['front','left','right','top'].includes(mode)&&<Button size={14} icon={Axis3d} tip="切换到线框布局" onClick={()=>set({wire:true})}/>}
    <Button size={14} icon={Camera} tip="定位渲染摄像机" disabled={!cam} onClick={()=>{if(cam){select(cam.id);focusObserver(mode)}}}/>
    <Button size={14} icon={Focus} tip="定位所选 3D 图层 (F)" disabled={!visible} onClick={e=>focusObserver(mode,e.shiftKey)}/>
    <Button size={14} icon={RotateCcw} tip={custom?'复位自定义视图':'复位正交视图'} onClick={()=>changeObserver(mode,{...defaultObserver(mode),wire:false})}/>
  </div>
}
export function SolidViewButton({s,mode}){
  return <Button icon={Scan} className="wireSolid" tip="切换到正交实体预览" size={14} onClick={()=>changeObserver(mode,{...observerFor(s,mode),wire:false})}>实体</Button>
}
