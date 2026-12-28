import React,{useState,useId} from 'react'
import {positionGizmo,axisDisplacement,planeDisplacement,rotateEuler,axes,rotationProps} from './transform.mjs'
import {get,update,pause} from './state.mjs'
import {setValue,spatial,live,isSplitScale} from './project.mjs'
import {drag} from './ui.jsx'
import {round,pos,clamp,inverse} from './math.mjs'

// Warm X and Y, cool Z. White identifies focus independently of hue.
const AXIS_COLORS=['#ff6459','#f9c451','#53a7ff']
const ACTIVE='#fff'
const AXIS_NAMES=['X','Y','Z']

function sectorPath(ring,startRad,deltaDeg){
  if(!ring||ring.degenerate||Math.abs(deltaDeg)<.3)return ''
  const span=clamp(deltaDeg,-359,359)*Math.PI/180
  const steps=Math.max(8,Math.ceil(Math.abs(deltaDeg)/10))
  const {A,B}=ring
  const pt=a=>[A[0]*Math.cos(a)+B[0]*Math.sin(a),A[1]*Math.cos(a)+B[1]*Math.sin(a)]
  let d='M0 0'
  for(let i=0;i<=steps;i++){
    const [px,py]=pt(startRad+span*i/steps)
    d+='L'+round(px,2)+' '+round(py,2)
  }
  return d+'Z'
}

export function Gizmo({s,scene,l,scale,top=false,observer=false}){
  const uid='pax'+useId().replace(/[^a-z0-9]/gi,'')
  const [held,setHeld]=useState(null)
  const [hover,setHover]=useState(null)
  if(!l?.three||l.locked||!spatial(l)||!s.showHandles||s.playing||s.working||s.tool!=='select'||s.pathView||!live(l,s.frame))return null
  if(l.type==='camera'&&!observer&&(!top||scene.camera!==l))return null
  const space=s.gizmoSpace==='global'?'global':'local'
  const mode=s.gizmoMode==='scale'&&(top||l.type==='camera'||l.type==='light')?'all':s.gizmoMode||'all'
  const size=(s.gizmoSize||100)/100
  const gizmo=positionGizmo(scene,l,scale,top,space,size)
  if(!gizmo)return null
  const active=held?.id===l.id?held:null
  const [x,y]=gizmo.point
  const canScale=!top&&l.type!=='camera'&&l.type!=='light'
  const scaleOnly=mode==='scale'&&canScale
  const moves=!scaleOnly&&mode!=='rotate'
  const rotates=mode==='all'||mode==='rotate'
  const scales=canScale&&(mode==='all'||scaleOnly)

  let depth=''
  if(active?.kind==='move'&&active.prop==='z'&&!top&&active.depth0!=null){
    const nowDepth=pos(scene.view,...pos(scene.world(l.id)))[2]
    const diff=nowDepth-active.depth0
    if(diff>0.05)depth='farther'
    else if(diff<-0.05)depth='closer'
  }

  function writeEuler(layer,next){
    const cur=[Number.isFinite(layer.rx)?layer.rx:0,Number.isFinite(layer.ry)?layer.ry:0,Number.isFinite(layer.rz)?layer.rz:0]
    for(let i=0;i<3;i++){
      const v=round(next[i],3)
      if(Math.abs(v-cur[i])>1e-5)setValue(layer,rotationProps[i],s.frame,v,s.auto)
    }
  }

  function startMove(e,axis){
    if(e.button!==0)return
    e.stopPropagation();pause()
    const prop=axis.prop,initial=[l.x,l.y,l.z],vec=axis.vec
    const depth0=top?null:pos(scene.view,...pos(scene.world(l.id)))[2]
    setHeld({id:l.id,prop,kind:'move',depth0})
    drag(e,(dx,dy,ev)=>{
      const now=get()
      if(now.selected!==l.id||now.frame!==s.frame||now.trail!==s.trail||now.playing)return
      const raw=axisDisplacement(axis,dx,dy,ev.altKey)
      const delta=ev.shiftKey?Math.round(raw/10)*10:raw
      update(layer=>{
        for(let i=0;i<3;i++)if(Math.abs(vec[i])>1e-7)
          setValue(layer,axes[i],s.frame,round(initial[i]+vec[i]*delta,4),s.auto)
      },'axis-'+prop)
    },()=>setHeld(null),'grabbing',!!s.modeling)
  }

  function startScale(e,axis){
    if(e.button!==0||!canScale)return
    e.stopPropagation();pause()
    const split=isSplitScale(l)&&axis.index<2
    const initS=Number.isFinite(l.scale)?l.scale:100
    const initX=Number.isFinite(l.scaleX)?l.scaleX:initS
    const initY=Number.isFinite(l.scaleY)?l.scaleY:initS
    const prop=split?(axis.index===0?'scaleX':'scaleY'):'scale'
    setHeld({id:l.id,prop:axis.prop,kind:'scale',scaleProp:prop,val:split?(axis.index===0?initX:initY):initS})
    drag(e,(dx,dy,ev)=>{
      const now=get()
      if(now.selected!==l.id||now.frame!==s.frame||now.trail!==s.trail||now.playing)return
      const travel=(dx*axis.unit[0]+dy*axis.unit[1])*(ev.altKey?.15:.85)
      const uniform=ev.shiftKey||!split
      const base=uniform?initS:(axis.index===0?initX:initY)
      const next=round(clamp(base+travel,-5000,5000),2)
      setHeld(h=>h?{...h,val:next,scaleProp:uniform?'scale':prop}:h)
      update(layer=>{
        if(uniform){
          if(isSplitScale(layer)){
            const ratio=initS?next/initS:1
            setValue(layer,'scaleX',s.frame,round(initX*ratio,2),s.auto)
            setValue(layer,'scaleY',s.frame,round(initY*ratio,2),s.auto)
          }else setValue(layer,'scale',s.frame,next,s.auto)
        }else{
          setValue(layer,prop,s.frame,next,s.auto)
        }
      },'scale-'+axis.prop)
    },()=>setHeld(null),'grabbing',!!s.modeling)
  }

  function startPlane(e,plane){
    if(e.button!==0)return
    e.stopPropagation();pause()
    const initial=[l.x,l.y,l.z],va=plane.axisA.vec,vb=plane.axisB.vec
    setHeld({id:l.id,prop:plane.name,kind:'plane'})
    drag(e,(dx,dy,ev)=>{
      const now=get()
      if(now.selected!==l.id||now.frame!==s.frame||now.trail!==s.trail||now.playing)return
      let [da,db]=planeDisplacement(plane,dx,dy,ev.altKey)
      if(ev.shiftKey){da=Math.round(da/10)*10;db=Math.round(db/10)*10}
      update(layer=>{
        for(let i=0;i<3;i++){
          const dv=va[i]*da+vb[i]*db
          if(Math.abs(dv)>1e-7)setValue(layer,axes[i],s.frame,round(initial[i]+dv,4),s.auto)
        }
      },'plane-'+plane.name)
    },()=>setHeld(null),'grabbing',!!s.modeling)
  }

  function keyAxis(e,axis){
    if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return
    e.preventDefault();e.stopPropagation();pause()
    const step=(e.shiftKey?10:e.altKey?.1:1)*(['ArrowUp','ArrowRight'].includes(e.key)?1:-1)
    const cur=[l.x,l.y,l.z],vec=axis.vec
    update(layer=>{
      for(let i=0;i<3;i++)if(Math.abs(vec[i])>1e-7)
        setValue(layer,axes[i],s.frame,round(cur[i]+vec[i]*step,4),s.auto)
    },'axis-key-'+axis.prop)
  }

  function startRing(e,ring){
    if(e.button!==0)return
    e.stopPropagation();e.preventDefault();pause()
    const svg=e.currentTarget.closest('.positionGizmo'),ctm=svg?.getScreenCTM?.()
    if(!ctm)return
    const [gx,gy]=gizmo.point
    const localOf=ev=>{
      const pt=new DOMPoint(ev.clientX,ev.clientY)
      const q=pt.matrixTransform(ctm.inverse())
      return [q.x,q.y]
    }
    const prop=ring.prop,initial=[Number.isFinite(l.rx)?l.rx:0,Number.isFinite(l.ry)?l.ry:0,Number.isFinite(l.rz)?l.rz:0]
    let total=0,prev=0,startRad=0,angleMode=false
    if(!ring.degenerate){
      const A=ring.A,B=ring.B,aa=A[0]*A[0]+A[1]*A[1],bb=B[0]*B[0]+B[1]*B[1],ab=A[0]*B[0]+A[1]*B[1],det=aa*bb-ab*ab
      if(det>1e-6){
        const q=localOf(e),qa=q[0]*A[0]+q[1]*A[1],qb=q[0]*B[0]+q[1]*B[1]
        const c=(qa*bb-qb*ab)/det,sv=(qb*aa-qa*ab)/det
        prev=Math.atan2(sv,c);startRad=prev;angleMode=true
      }
    }
    setHeld({id:l.id,prop,kind:'rotate',axis:ring.name,ring,startRad,deltaDeg:0})
    drag(e,(dx,dy,ev)=>{
      const now=get()
      if(now.selected!==l.id||now.frame!==s.frame||now.trail!==s.trail||now.playing)return
      if(angleMode){
        const A=ring.A,B=ring.B,aa=A[0]*A[0]+A[1]*A[1],bb=B[0]*B[0]+B[1]*B[1],ab=A[0]*B[0]+A[1]*B[1],det=aa*bb-ab*ab
        const q=localOf(ev),qa=q[0]*A[0]+q[1]*A[1],qb=q[0]*B[0]+q[1]*B[1]
        const c=(qa*bb-qb*ab)/det,sv=(qb*aa-qa*ab)/det
        const ang=Math.atan2(sv,c)
        let diff=ang-prev
        while(diff>Math.PI)diff-=Math.PI*2
        while(diff<-Math.PI)diff+=Math.PI*2
        total+=diff;prev=ang
      }else{
        const travel=dx*ring.perp[0]+dy*ring.perp[1]
        total=travel/Math.max(8,ring.ringPx)*180/Math.PI
      }
      let angle=angleMode?total*180/Math.PI:total
      if(ev.altKey)angle*=.1
      if(ev.shiftKey)angle=Math.round(angle/15)*15
      setHeld(h=>h?{...h,deltaDeg:angle}:h)
      const next=rotateEuler(initial[0],initial[1],initial[2],ring.index,angle*(ring.sign??1),ring.space,ring.axisVec,initial)
      update(layer=>writeEuler(layer,next),'rotate-'+prop)
    },()=>setHeld(null),'grabbing')
  }

  function keyRing(e,ring){
    if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return
    e.preventDefault();e.stopPropagation();pause()
    const step=(e.shiftKey?10:e.altKey?.1:1)*(['ArrowUp','ArrowRight'].includes(e.key)?1:-1)
    const cur=[Number.isFinite(l.rx)?l.rx:0,Number.isFinite(l.ry)?l.ry:0,Number.isFinite(l.rz)?l.rz:0]
    const next=rotateEuler(cur[0],cur[1],cur[2],ring.index,step,ring.space,ring.axisVec,cur)
    update(layer=>writeEuler(layer,next),'rotate-key-'+ring.prop)
  }

  const subText=depth==='farther'?'远离镜头 · 向后':depth==='closer'?'靠近镜头 · 向前':''
  const bubble=(value,dx,dy,sub='',state='')=> <g transform={'translate('+dx+' '+dy+')'} pointerEvents="none">
    <rect className="gizmoBubble" width="114" height={sub?40:22} rx="4"/>
    <text x="57" y="15" textAnchor="middle" className="axisValue">{value}</text>
    {sub&&<text x="57" y="31" textAnchor="middle" className={'depthValue '+(state||'')} data-depth={state}>{sub}</text>}
  </g>

  function freePlane(){
    const parent=inverse(scene.parentMatrix(l)),lens=inverse(scene.view)
    const k=top?1:(scene.ortho||gizmo.list[0].depth)/scene.focal
    const axis=(x,y)=>({vec:pos(parent,...(top?[x,0,y]:pos(lens,x,y,0,0)),0)})
    return {name:'屏幕',axisA:axis(1,0),axisB:axis(0,1),det:scale*scale/(k*k),va:[scale/k,0],vb:[0,scale/k]}
  }
  function keyPlane(e,pl){
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return
    const axis=['ArrowLeft','ArrowRight'].includes(e.key)?pl.axisA:pl.axisB
    keyAxis(e,axis)
  }
  function keyScale(e,axis){
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return
    e.preventDefault();e.stopPropagation();pause()
    const step=(e.shiftKey?10:e.altKey?.1:1)*(['ArrowUp','ArrowRight'].includes(e.key)?1:-1)
    const split=isSplitScale(l)&&axis.index<2
    const prop=split?(axis.index===0?'scaleX':'scaleY'):'scale'
    update(layer=>setValue(layer,prop,s.frame,round(clamp(l[prop]+step,-5000,5000),3),s.auto),'key-scale-'+prop)
  }
  const ordered=[...gizmo.list].sort((a,b)=>b.mesh.z-a.mesh.z)
  const activeRing=active?.kind==='rotate'?active.ring:null
  const activePropDeg=(activeRing?.sign??1)*(active?.deltaDeg||0)
  const activeSector=activeRing?sectorPath(activeRing,active.startRad||0,active.deltaDeg||0):''
  const over=key=>({
    onPointerEnter:()=>setHover(key),onPointerLeave:()=>setHover(h=>h===key?null:h),
    onFocus:()=>setHover(key),onBlur:()=>setHover(h=>h===key?null:h)
  })
  const slider=(label,n)=>({role:'slider',tabIndex:0,'aria-label':label,'aria-valuenow':round(n||0,4),'aria-valuemin':-100000,'aria-valuemax':100000})
  const renderAxis=axis=>{
    const {prop,index,mesh,unit:[ux,uy]}=axis,name=AXIS_NAMES[index],baseCol=AXIS_COLORS[index]
    const moveHot=active?.kind==='move'&&active.prop===prop
    const scaleHot=active?.kind==='scale'&&active.prop===prop
    const moveHover=!active&&hover==='move-'+prop,scaleHover=!active&&hover==='scale-'+prop
    const lit=moveHot||moveHover
    const col=lit?ACTIVE:baseCol,cubeCol=scaleHot||scaleHover?ACTIVE:baseCol
    const dim=active&&!moveHot&&!scaleHot
    const {apex:[tx,ty],labelPos:[lx,ly],cube,len,coneBase,coneR,capPath,showCap,z}=mesh
    const angle=Math.atan2(uy,ux)*180/Math.PI
    const grad=uid+'axis'+prop,sub=moveHot&&prop==='z'?subText:''
    const label=name+' 轴 · '+round(l[prop],2)+' px'
    const center=scaleOnly?[tx,ty]:cube.pos
    const shiftX=center[0]-cube.pos[0],shiftY=center[1]-cube.pos[1]
    return <g key={prop} className={'axisArm'+(moveHot?' held':'')+(dim?' dimAxis':'')} style={{'--axis':col}}>
      <defs>
        <linearGradient id={grad} gradientUnits="userSpaceOnUse" x1="0" y1={-coneR} x2="0" y2={coneR}>
          <stop offset="0" stopColor={col}/><stop offset=".27" stopColor="white"/>
          <stop offset=".4" stopColor={col}/><stop offset=".64" stopColor={col}/>
          <stop offset="1" stopColor={col} stopOpacity=".4"/>
        </linearGradient>
        <linearGradient id={grad+'Edge'} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#fff" stopOpacity=".25"/><stop offset=".55" stopColor={col} stopOpacity=".1"/><stop offset="1" stopColor="#000" stopOpacity=".5"/>
        </linearGradient>
      </defs>
      <g transform={'rotate('+angle+')'} pointerEvents="none" opacity={mesh.behindOrigin&&!lit?.89:1}>
        {moveHot&&<path d="M-2200 0H2200" stroke={baseCol} strokeDasharray="5 5" strokeWidth="1" opacity=".65"/>}
        <path className="axisShadow" d={'M4 0H'+(scaleOnly?len:coneBase)} stroke="#030409" strokeOpacity=".85" strokeWidth="5.5" strokeLinecap="round"/>
        <path className="axisHalo" d={'M6 0H'+(scaleOnly?len:coneBase)} stroke={baseCol} opacity={lit?.46:.1} strokeWidth={lit?9:6} strokeLinecap="round"/>
        <path className="axisShaft" d={'M6 0H'+(scaleOnly?len:coneBase)} stroke={col} strokeWidth={lit?4:3.25} strokeLinecap="round"/>
        <path className="axisShine" d={'M6 -.88H'+(scaleOnly?len:coneBase)} stroke="white" opacity={lit?.95:.67} strokeWidth=".8"/>
        {axis.virtual&&<path d={'M11 1.1H'+(coneBase-2)} stroke="#101521" strokeWidth=".9" strokeDasharray="3.5 4" opacity=".68"/>}
        {moves&&<g>
          <path className="axisConeShade" d={'M'+coneBase+' '+(-coneR)+'L'+len+' 0L'+coneBase+' '+coneR+'Q'+(coneBase-Math.abs(z)*coneR*1.6)+' 0 '+coneBase+' '+(-coneR)+'Z'} stroke="#060709" strokeOpacity=".9" strokeWidth="2.3" fill="#151515" strokeLinejoin="round"/>
          <path className="axisCone" d={'M'+coneBase+' '+(-coneR)+'L'+len+' 0L'+coneBase+' '+coneR+'Q'+(coneBase-Math.abs(z)*coneR*1.6)+' 0 '+coneBase+' '+(-coneR)+'Z'} fill={'url(#'+grad+')'} stroke={col} strokeWidth=".75" strokeLinejoin="round"/>
          <path className="axisConeLight" d={'M'+coneBase+' '+(-coneR*.68)+'L'+(len-1.5)+' 0L'+coneBase+' '+(-coneR*.24)+'Z'} fill="#fff" opacity=".34"/>
          <path d={'M'+coneBase+' 0L'+len+' 0L'+coneBase+' '+coneR+'Z'} fill="#0a0c14" opacity=".22"/>
        </g>}
      </g>
      {moves&&showCap&&<path d={capPath} fill="#0a0b12" fillOpacity=".45" stroke={col} strokeWidth=".85" pointerEvents="none"/>}
      {moves&&<>
        <line className="axisHit" x1={ux*10} y1={uy*10} x2={tx} y2={ty} stroke="transparent" strokeWidth="12" {...over('move-'+prop)} onPointerDown={e=>startMove(e,axis)}/>
        <circle data-position-axis={name} className="axisTip" cx={tx} cy={ty} r="13" fill="transparent" pointerEvents="all" {...slider('移动 '+name+' 轴',l[prop])}
          {...over('move-'+prop)} onPointerDown={e=>startMove(e,axis)} onKeyDown={e=>keyAxis(e,axis)}>
          <title>{label+' · 拖动移动，Shift 吸附 10 px，Alt 微调'}</title>
        </circle>
      </>}
      {scales&&<g className={'scaleCube'+(scaleHot?' held':'')} data-scale-axis={name} {...slider('缩放 '+name+' 轴',isSplitScale(l)&&index<2?l[index?'scaleY':'scaleX']:l.scale)}
        {...over('scale-'+prop)} onPointerDown={e=>startScale(e,axis)} onKeyDown={e=>keyScale(e,axis)}>
        <title>{isSplitScale(l)&&index<2?'沿 '+name+' 轴缩放，Shift 等比，Alt 微调':'等比缩放 · Alt 微调'}</title>
        <g transform={'translate('+shiftX+' '+shiftY+')'} pointerEvents="none">
          {cube.faces.map(({path,shade},i)=><g key={i}>
            <path d={path} fill={cubeCol} stroke="#060609" strokeWidth="1" strokeLinejoin="round"/>
            <path d={path} fill={shade>1?'white':'black'} fillOpacity={Math.abs(shade-1)} stroke="white" strokeOpacity=".26" strokeWidth=".55"/>
          </g>)}
        </g>
        <circle cx={center[0]} cy={center[1]} r={scaleOnly?13:9.5} fill="transparent" pointerEvents="all"/>
      </g>}
      <g transform={'translate('+lx+' '+ly+')'} className="axisBadge" data-axis-badge={name}
        pointerEvents="all" {...over((scaleOnly?'scale-':'move-')+prop)}
        onPointerDown={e=>scaleOnly?startScale(e,axis):startMove(e,axis)}>
        <title>{scaleOnly?'拖动缩放 '+name+' 轴':label+' · 拖动沿轴移动'}</title>
        <circle r="11.5" fill="transparent"/>
        <circle r="8.8" fill={lit||scaleHover||scaleHot?baseCol:'#0c0c0e'} fillOpacity=".97" stroke={baseCol} strokeWidth=".9"/>
        <text className="axisLetter" x="0" y="3.65" textAnchor="middle" fill={lit||scaleHover||scaleHot?'#101010':baseCol}>{name}</text>
      </g>
      {moveHot&&bubble(name+'  '+round(l[prop],1)+' px',tx>=0?tx+23:tx-137,ty-12,sub,depth)}
      {scaleHot&&bubble((active.scaleProp==='scale'?'缩放 ':('缩放 '+name+' '))+round(active.val,1)+'%',center[0]>=0?center[0]+20:center[0]-134,center[1]-12)}
    </g>
  }
  const handles=<g className="positionGizmo spatialGizmo" data-space={space} data-mode={mode} transform={'translate('+x+' '+y+') scale('+1/scale+')'} onDoubleClick={e=>e.stopPropagation()}>
    <defs>
      <radialGradient id={uid+'origin'} cx=".34" cy=".21" r=".82">
        <stop stopColor="#fff"/><stop offset=".39" stopColor="#e0e5ed"/><stop offset=".71" stopColor="#9ca4b0"/><stop offset=".91" stopColor="#697280"/><stop offset="1" stopColor="#ebeff5"/>
      </radialGradient>
    </defs>
    {rotates&&!activeRing&&gizmo.rings.map(ring=>{
      const hot=!active&&hover==='rot-'+ring.prop,base=AXIS_COLORS[ring.index],col=hot?ACTIVE:base
      const value=round(l[ring.prop]||0,2)
      return <g key={ring.name} className={'rotateRing'+(active?' dimAxis':'')+(hot?' highlighted':'')}>
        <path className="ringArc glow" d={ring.fullPath} stroke={base} strokeOpacity={hot?.5:.09} strokeWidth={hot?8:4}/>
        <path className="ringArc shadow" d={ring.fullPath} stroke="#060608" strokeOpacity={hot?.96:.56} strokeWidth={hot?4.5:3.2}/>
        {ring.backPath&&<path className="ringArc back" d={ring.backPath} stroke={col} strokeOpacity={hot?.96:.7} strokeDasharray="3 3" strokeWidth={hot?1.9:1.3}/>}
        <path className="ringArc front" d={ring.frontPath} stroke={col} strokeOpacity={hot||mode==='rotate'?1:.87} strokeWidth={hot?3:mode==='rotate'?2.45:1.85}/>
        <path className="ringHit" data-rotate-axis={ring.name} d={ring.hitPath} stroke="transparent" strokeWidth={mode==='rotate'?14:9} fill="none"
          {...slider('绕 '+ring.name+' 轴旋转',value)} {...over('rot-'+ring.prop)} onPointerDown={e=>startRing(e,ring)} onKeyDown={e=>keyRing(e,ring)}>
          <title>{'绕 '+ring.name+' 轴旋转 · '+value+'° · Shift 吸附 15°，Alt 微调'}</title>
        </path>
        {hot&&bubble('旋转 '+ring.name+'   '+value+'°',-57,-gizmo.ringPx-35)}
      </g>
    })}
    {activeRing&&<g className="rotationDial" pointerEvents="none">
      {activeSector&&<path d={activeSector} fill={AXIS_COLORS[activeRing.index]} fillOpacity=".26" stroke="white" strokeOpacity=".75" strokeWidth="1.1"/>}
      <path d={activeRing.fullPath} fill="none" stroke="#09090b" strokeOpacity=".85" strokeWidth="4.4"/>
      <path d={activeRing.fullPath} fill="none" stroke={AXIS_COLORS[activeRing.index]} strokeWidth="2.25"/>
      {activeRing.ticks.map((t,ti)=><line key={ti} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="white" strokeOpacity={t.major?1:.62} strokeWidth={t.major?1.6:.9}/>)}
    </g>}
    {moves&&gizmo.planes.filter(pl=>!pl.hidden).sort((a,b)=>b.depth-a.depth).map(pl=>{
      const hot=active?.kind==='plane'&&active.prop===pl.name
      const lit=hot||!active&&hover==='plane-'+pl.name
      const col=lit?'white':AXIS_COLORS[pl.normalIdx]
      return <g key={pl.name} className={'planeHandle'+(hot?' held':'')+(active&&!hot?' dimAxis':'')} data-plane-axis={pl.name}
        role="button" aria-label={'沿 '+pl.name+' 平面移动'} tabIndex={0}
        {...over('plane-'+pl.name)} onPointerDown={e=>startPlane(e,pl)} onKeyDown={e=>keyPlane(e,pl)}>
        <title>{'在 '+pl.name+' 平面移动 · Shift 吸附，Alt 微调'}</title>
        <path d={pl.path} stroke="#080808" strokeWidth="2.6" strokeLinejoin="round" fill="#0b0b0c" opacity=".58"/>
        <path className="planeQuad" d={pl.path} fill={col} stroke={col} strokeLinejoin="round" pointerEvents="all"/>
      </g>
    })}
    {(moves||scaleOnly)&&ordered.map(renderAxis)}
    <g className="originKnob" pointerEvents={moves?'all':'none'} tabIndex={moves?0:undefined} role={moves?'button':undefined}
      aria-label={moves?'在屏幕平面自由移动':undefined} aria-hidden={moves?undefined:true} onPointerDown={moves?e=>startPlane(e,freePlane()):undefined} onKeyDown={moves?e=>keyPlane(e,freePlane()):undefined}>
      <circle r="9" fill="#08090b" stroke="#fff" strokeOpacity=".53" strokeWidth=".8"/>
      <circle r="6.6" fill={'url(#'+uid+'origin)'} stroke="#101116" strokeWidth=".7"/>
      <circle r="2.2" fill="#17191e" stroke="white" strokeWidth=".65"/>
      <title>拖动中心球，在画面内自由移动</title>
    </g>
    {activeRing&&bubble('旋转 '+activeRing.name+' '+(activePropDeg>=0?'+':'')+round(activePropDeg,1)+'°',-57,-gizmo.ringPx-34)}
    {active?.kind==='plane'&&bubble(active.prop+' '+round(l.x,0)+', '+round(l.y,0)+(active.prop.includes('Z')?', '+round(l.z,0):''),-57,-gizmo.ringPx-34)}
  </g>
  return top?handles:<svg className="overlay axisOverlay" viewBox={'0 0 '+scene.p.width+' '+scene.p.height}>{handles}</svg>
}
