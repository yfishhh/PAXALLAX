import React,{useState} from 'react'
import {clamp,localFromScreen,round} from './math.mjs'
import {drag} from './ui.jsx'
import {patch,pause,get,update,toast} from './state.mjs'
import {tr} from './locale/i18n.mjs'
import {jointNames,figureEdges,joints,restPoints,isEnd,isHinge,moveBind,alignFigure,figureState,dragControls,applyControls} from './figure.mjs'
import {setupFigure,isBinding,roleAt,dragMode} from './figure-tools.mjs'

export function FigureOverlay({l,scene,s,scale}){
  const rig=l.puppet?.actor,p=s.p,unit=1/scale,info=scene.info(l)
  const [box,setBox]=useState(null)
  const binding=isBinding(s),role=roleAt(l,s)
  const state=rig?figureState(l):null
  const pts=rig&&(binding||!l.puppet.enabled?state.base:state.points)
  const project=([x,y])=>info.project(x,y).slice(0,2)
  const path=a=>a.map((v,i)=>(i?'L':'M')+project(v).map(n=>round(n,2)).join(' ')).join('')
  const local=(cx,cy,r)=>localFromScreen(info.mat,p,info.zoom,(cx-r.left)*p.width/r.width,(cy-r.top)*p.height/r.height)
  const fit=([x,y])=>[clamp(x,-l.w/2,l.w/2),clamp(y,-l.h/2,l.h/2)]
  function draw(e){
    if(e.button!==0)return
    e.preventDefault();e.stopPropagation()
    if(!s.figBox)return
    const b=e.currentTarget.getBoundingClientRect(),x=e.clientX,y=e.clientY,[x0,y0]=fit(local(x,y,b))
    let area
    drag(e,(dx,dy)=>{
      const [x1,y1]=fit(local(x+dx,y+dy,b))
      area={x:Math.min(x0,x1),y:Math.min(y0,y1),w:Math.abs(x1-x0),h:Math.abs(y1-y0)}
      setBox(area)
    },ev=>{
      setBox(null)
      const now=get()
      if(now.selected!==l.id||!now.figure||now.figBox!==s.figBox||ev?.type!=='pointerup')return
      if(!area||!Number.isFinite(area.w+area.h)||area.w*scale<16||area.h*scale<32)return toast('框选范围太小，请从头顶拖到脚底或腰部')
      setupFigure(s.figBox,area)
    },'crosshair',true)
  }
  function begin(e,r){
    if(e.button!==0||s.figBox)return
    e.preventDefault();e.stopPropagation()
    pause()
    patch({figJoint:r,keySel:null,keySelection:[]})
    if(!binding&&!l.puppet.enabled)return
    const b=e.currentTarget.ownerSVGElement.getBoundingClientRect(),x=e.clientX,y=e.clientY,[x0,y0]=local(x,y,b)
    const mirror=e.shiftKey||s.figMirror,rootOnly=e.altKey&&r==='root'
    drag(e,(dx,dy)=>{
      const now=get()
      if(now.selected!==l.id||now.frame!==s.frame||now.tool!=='puppet'||!now.figure||now.playing||now.figBind!==s.figBind)return
      const [u,v]=local(x+dx,y+dy,b),delta=[u-x0,v-y0]
      if(!Number.isFinite(u+v))return
      if(binding){
        const next=rootOnly?{...pts,root:fit([pts.root[0]+delta[0],pts.root[1]+delta[1]])}:moveBind(l,pts,r,delta,mirror)
        update(t=>alignFigure(t,next,false),'figureBind:'+r)
      }else{
        const changes=dragControls(l,state,r,delta,mirror)
        update(t=>applyControls(t,changes,s.frame,dragMode(s)),'figureMove:'+r)
      }
    },null,'grabbing',true)
  }
  const edges=rig?figureEdges(rig):[]
  const lines=edges.map(([a,b])=>path([pts[a],pts[b]])).join('')
  const screen=rig?Object.fromEntries(joints(rig.layout).map(k=>[k,project(pts[k])])):{}
  const order=Object.keys(screen).filter(r=>r!==role)
  if(rig)order.push(role)
  return <svg className={'pinOverlay figOverlay'+(s.figBox?' drawing':'')} viewBox={'0 0 '+p.width+' '+p.height}
    preserveAspectRatio="none" aria-label="人物关节" onPointerDown={draw}>
    {rig&&<g opacity={s.figBox?.25:1}>
      <g fill="none" strokeLinecap="round" pointerEvents="none">
        <path d={lines} stroke="#090909" strokeOpacity=".82" strokeWidth={unit*4.3}/>
        <path d={lines} stroke="white" strokeOpacity=".86" strokeWidth={unit*1.65}/>
        {!binding&&l.puppet.enabled&&isEnd(role)&&state.blocked[role]&&
          <path d={path([pts[role],state.goals[role]])} stroke="white" strokeWidth={unit} strokeDasharray={unit*3+' '+unit*3}/>}
      </g>
      {order.map(r=>{
        const active=role===r,side=r[0]==='l'?-1:1,xy=screen[r],name=tr(jointNames[r])
        const size=isEnd(r)?7:isHinge(r)?4.5:5.5
        const flip=xy[0]+side*91*unit>p.width||xy[0]+side*91*unit<0?-side:side
        const wide=Math.max(40,Array.from(name).length*(s.uiLanguage==='en'?6.4:12)+12)
        return <g key={r} data-joint={r} data-selected={active||undefined} aria-label={name}
          transform={'translate('+xy.join(' ')+') scale('+unit+')'} onPointerDown={e=>begin(e,r)}>
          <title>{name}</title>
          <circle r="11" fill="transparent"/>
          {active&&<circle r={size+4.5} stroke="#fff" strokeWidth="1.5" fill="none" className="figRing"/>}
          <g stroke={active?'#151515':'#fff'} strokeWidth="1.65" fill={active?'#fff':'#111'} className="figHandle">
            {r==='root'?<rect x="-6" y="-6" width="12" height="12" rx="1.5" transform="rotate(45)"/>:
              isEnd(r)?<rect x="-6.5" y="-6.5" width="13" height="13" rx="4"/>:<circle r={size}/>}
          </g>
          <circle r={isEnd(r)||active?2:1} fill={active?'#111':'#fff'} pointerEvents="none"/>
          <g className={s.figLabels||active?'figLabel':'figLabel peek'} pointerEvents="none" transform={r==='root'?'translate('+(-wide/2)+' -26)':'translate('+(flip===1?16:-wide-16)+' 0)'}>
            <rect width={wide} height="19" y="-9.5" rx="3.5" fill="#101010" fillOpacity=".91" stroke="#888" strokeWidth=".65"/>
            <text x={wide/2} y="4" textAnchor="middle" fill="white" fontSize="11.5">{name}</text>
          </g>
        </g>
      })}
    </g>}
    {box&&s.figBox&&<path d={path([[box.x,box.y],[box.x+box.w,box.y],[box.x+box.w,box.y+box.h],[box.x,box.y+box.h]])+'Z'}
      fill="#fff" fillOpacity=".075" stroke="white" strokeDasharray={unit*5+' '+unit*4} strokeWidth={unit*1.5} pointerEvents="none"/>}
  </svg>
}
