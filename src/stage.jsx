import {RailBar,RailOverlay} from './cine-panel.jsx'
import {flushSync} from 'react-dom'
import {tr} from './locale/i18n.mjs'
import {commandLabel} from './keymap.mjs'
import {ShapeBar,ShapeDraft,cancelShape} from './shape-placement.jsx'
import {ViewPlans} from './view-plans.jsx'
import {isCustom,observerFor,observerProjection,shiftObserver,zoomObserver,viewNames,gridMetrics} from './views.mjs'
import {ObserverControls,Compass,PaneToggle,PaneDividers,SolidViewButton} from './view-nav.jsx'
import {modelGeometry} from './model-geometry.mjs'
import {pickScene,boundShape} from './scene-select.mjs'
import {enterModels} from './components.jsx'
import {labelColor} from './project.mjs'
import {sceneItem} from './presentation-layers.mjs'
import React,{useState,useRef,useEffect,useLayoutEffect} from 'react'
import {Import,Type,Play,Pause,SkipBack,SkipForward,StepForward,StepBack,Repeat2,Volume2,VolumeX,Frame,Maximize,Move,Hand,MousePointer2,Grid2X2,Scan,Box,Axis3d,ZoomIn,ZoomOut,Video,Focus,Expand,ChevronDown,RectangleHorizontal,Camera,Orbit,Scaling,PanelRightClose,PanelRightOpen,Zap} from 'lucide-react'
import {presentationTime,wakeMonitor,openLayerMenu,get,useStudio,onLayerDraft,patch,edit,update,assign,pause,play,startBufferedPreview,seek,select,selected,addLayer,addComp,enterComp,addMedia,importFiles,modal,toast,range,ramPreview,applyEffectTo,breakGroup,toggleGizmoSpace,setNativeLive,setViewLayout,setSlotView,focusObserver,changeObserver,defaultObserver} from './state.mjs'
import {Button,Drop,drag,Icon} from './ui.jsx'
import {pos,clamp,round,mul,ident,timecode,inverse,chain,translate,rotate,lookAt} from './math.mjs'
import {value,sceneAt,live,visual,setValue,spatial,isSplitScale,ensureSplitScale,textLayerName} from './project.mjs'
import {sourceOf,resources,sync,amplitudeFor,videosReady} from './media.mjs'
import {usePreviewEngine,CameraSurface} from './preview-engine.jsx'
import {ReviewControls,ReviewOverlay} from './review-controls.jsx'
import {transportBounds,compareActive} from './review-range.mjs'
import {LookAhead} from './cache-ahead.mjs'
import {directMonitor,supportsDirect} from './direct-clock.mjs'
import {DirectDisplay} from './direct-display.mjs'
import {motionStatus,observeMotion} from './motion-fields.mjs'
import {frameCache} from './frame-cache.mjs'
import {volume,particleHit} from './particles.mjs'
import {dropShelf,dropReplacement} from './shelf-actions.mjs'
import {ParticleGuide} from './particle-guide.jsx'
import {ViewControls} from './view-controls.jsx'
import {Gizmo} from './gizmo.jsx'
import {MotionPath} from './motion-path.jsx'
import {dimensions} from './sources.mjs'
import {localFromScreen} from './math.mjs'
import {targetPoint} from './pivot.mjs'
import {canMask} from './mask-path.mjs'
import {selectLayer,focusForDrag,startPositionDrag} from './state.mjs'
import {isBinding} from './figure-tools.mjs'
import {PuppetOverlay} from './puppet.jsx'
import {canPuppet} from './puppet.mjs'
import {MaskButton,MaskBar,MaskOverlay,maskActive} from './mask-editor.jsx'
const format=xy=>xy.slice(0,2).join(',')
function PeerBounds({scene,s,scale,geometry}){
  if(s.layerIds.length<2||!s.showHandles||s.playing||!s.guides.bounds||s.tool!=='select')return null
  return <svg className="overlay peerBounds" pointerEvents="none" aria-hidden="true" viewBox={'0 0 '+scene.p.width+' '+scene.p.height}>
    {s.layerIds.map(id=>{
      if(id===s.selected)return null
      const l=sceneItem(scene,id)
      if(!l||!spatial(l)||!live(l,s.frame)||l.type==='camera'||l.type==='light'||volume(l))return null
      const info=scene.info(l)
      if(info.depth<1)return null
      const {w,h}=dimensions(l)
      const data=l.type==='model'?boundShape(geometry(l),info):null
      const d=data?data.edges.map(({a,b})=>'M'+format(a)+'L'+format(b)).join(''):
        'M'+[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>format(info.project(x*w/2,y*h/2))).join('L')+'Z'
      return <path key={id} data-peer={id} d={d} fill="none" stroke={l.locked?'#888':'#f2f2f2'} strokeOpacity=".78" strokeWidth={1/scale} strokeDasharray={4/scale+' '+3/scale}/>
    })}
  </svg>
}
function ModelBounds({scene,l,scale,handle,geometry}){
  const info=scene.info(l),bounds=boundShape(geometry(l),info)
  if(!bounds)return null
  const {pts,edges,far}=bounds,u=1/scale,anchor=info.project(l.ax||0,l.ay||0,0)
  return <svg className="overlay modelBounds" viewBox={'0 0 '+scene.p.width+' '+scene.p.height}>
    {edges.map(({a,b,back},i)=><line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={back?'#b5b5ba':'#ededf2'} strokeWidth={u} opacity={back?.28:.62} strokeDasharray={back?3*u+' '+4*u:undefined}/>)}
    {handle&&!l.locked&&pts.map(([x,y,z],i)=>z>1&&i!==far&&<g key={i}>
      <rect x={x-2.5*u} y={y-2.5*u} width={5*u} height={5*u} fill="#f8f8f8" stroke="#222" strokeWidth={u}/>
      <circle className="handle corner" r={7*u} fill="transparent" cx={x} cy={y} onPointerDown={e=>handle(e,'scale',anchor)}><title>拖动缩放模型</title></circle>
    </g>)}
  </svg>
}
function Overlay({scene,l,s,scale,handle,geometry}){
  if(s.view!=='camera'||!l||!live(l,s.frame)||!s.showHandles||s.playing||!spatial(l)||l.type==='camera'||l.type==='light')return null
  if(l.type==='model')return s.guides.bounds&&<ModelBounds {...{scene,l,scale,handle,geometry}}/>
  if(volume(l))return <svg viewBox={'0 0 '+s.p.width+' '+s.p.height} className="overlay">
    <ParticleGuide scene={scene} l={l} unit={1/scale} editable={s.tool==='select'} auto={s.auto}/>
  </svg>
  const {w,h}=dimensions(l),{project,depth}=scene.info(l)
  if(depth<1)return null
  const points=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>project(x*w*.5,y*h*.5))
  const mids=[[0,-1,'scaleY'],[1,0,'scaleX'],[0,1,'scaleY'],[-1,0,'scaleX']].map(([ux,uy,mode])=>({pt:project(ux*w*.5,uy*h*.5),mode,horiz:ux!==0}))
  const effSy=Math.max(.05,(l.scale/100)*((l.scaleY??100)/100))
  const anchor=project(l.ax,l.ay),mid=project(0,-h*.5),head=project(0,-h*.5-24/(scale*effSy))
  const r=4/scale,col=l.type==='null'?labelColor(l):'var(--n18)'
  return <svg viewBox={'0 0 '+s.p.width+' '+s.p.height} className="overlay">
    <polygon points={points.map(format).join(' ')} style={{stroke:col,fill:l.type==='null'?'color-mix(in srgb, '+col+' 10%, transparent)':'none'}} strokeWidth={1/scale}/>
    <circle opacity={l.three&&!l.locked&&s.tool==='select'&&!s.pathView?0:1} cx={anchor[0]} cy={anchor[1]} r={r*1.4} fill="none" style={{stroke:col}} strokeWidth={1.2/scale}/>
    <path opacity={l.three&&!l.locked&&s.tool==='select'&&!s.pathView?0:1} d={'M'+(anchor[0]-2*r)+' '+anchor[1]+'h'+4*r+'M'+anchor[0]+' '+(anchor[1]-2*r)+'v'+4*r} style={{stroke:col}} strokeWidth={1/scale}/>
    {!l.locked&&<>
      <line x1={mid[0]} y1={mid[1]} x2={head[0]} y2={head[1]} style={{stroke:col}} strokeWidth={1/scale}/>
      <circle className="handle rotate" cx={head[0]} cy={head[1]} r={r*1.2} style={{fill:col}} onPointerDown={e=>handle(e,'rotate',anchor)}/>
      {mids.map(({pt:[mx,my],mode,horiz},i)=>{
        const ew=horiz?r*1.3:r*2.5,eh=horiz?r*2.5:r*1.3
        return <rect className={'handle edge '+mode} key={'m'+i} x={mx-ew*.5} y={my-eh*.5} width={ew} height={eh} rx={.35*r} style={{fill:'var(--n2)',stroke:col}} strokeWidth={1.15/scale} onPointerDown={e=>handle(e,mode,anchor)}>
          <title>{mode==='scaleX'?'拖动只缩放 X 宽度 (按住 Shift 等比)':'拖动只缩放 Y 高度 (按住 Shift 等比)'}</title>
        </rect>
      })}
      {points.map(([x,y],i)=><rect className="handle corner" key={i} x={x-r} y={y-r} width={2*r} height={2*r} style={{fill:col,stroke:'var(--n6)'}} strokeWidth={1/scale} onPointerDown={e=>handle(e,'scale',anchor)}>
        <title>{l.scaleLink!==false?'拖动等比缩放':'拖动自由缩放 X / Y (按住 Shift 等比)'}</title>
      </rect>)}
    </>}
  </svg>
}
function nrm3(v){const l=Math.hypot(v[0],v[1],v[2])||1;return [v[0]/l,v[1]/l,v[2]/l]}
function cross3(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]}
function lightDirection(scene,l,m){
  let d=[m[8],m[9],m[10]]
  if(['spot','parallel','area'].includes(l.lightType)&&l.lightTarget&&scene.map?.has(l.lightTarget)){
    const t=pos(scene.world(l.lightTarget),...targetPoint(l,l.lightTarget)),v=[t[0]-m[12],t[1]-m[13],t[2]-m[14]]
    if(Math.hypot(v[0],v[1],v[2])>1e-5)d=v
  }
  return nrm3(d)
}
function projectWorld(scene,x,y,z){
  const v=pos(scene.view,x,y,z)
  if(v[2]<.5||!Number.isFinite(v[2]))return null
  return [scene.p.width/2+v[0]*scene.focal/(scene.ortho||v[2]),scene.p.height/2+v[1]*scene.focal/(scene.ortho||v[2]),v[2]]
}
function projectRing3D(scene,C,U,V,R,N=28){
  let d='',open=false
  for(let i=0;i<=N;i++){
    const a=i/N*Math.PI*2,cs=Math.cos(a),sn=Math.sin(a)
    const pt=projectWorld(scene,C[0]+R*(cs*U[0]+sn*V[0]),C[1]+R*(cs*U[1]+sn*V[1]),C[2]+R*(cs*U[2]+sn*V[2]))
    if(!pt){open=false;continue}
    d+=(open?'L':'M')+round(pt[0],1)+' '+round(pt[1],1)
    open=true
  }
  return d
}
function GroundGrid3D({s,scene,scale}){
  const has3DScene=(scene.candidates||scene.layers).some(l=>live(l,s.frame)&&(l.type==='light'||l.type==='camera'||(l.three&&(Math.abs(l.rx||0)>1||Math.abs(l.ry||0)>1||Math.abs(l.z||0)>5))))
  if(!has3DScene)return null
  const {width:W,height:H}=s.p,y=H*.9,u=1/scale
  const step=Math.round(W/8),xMin=-W*.5,xMax=W*1.5,zMin=-W*.6,zMax=W*1.4
  const lines=[]
  const addSeg=(x0,z0,x1,z1,key,major=false)=>{
    const a=projectWorld(scene,x0,y,z0),b=projectWorld(scene,x1,y,z1)
    if(!a||!b)return
    lines.push(<line key={key} x1={round(a[0],1)} y1={round(a[1],1)} x2={round(b[0],1)} y2={round(b[1],1)}
      stroke={major?'#6fa3e6':'#7b92b5'} strokeOpacity={major?.24:.11} strokeWidth={(major?1.15:.8)*u}/>)
  }
  for(let x=xMin;x<=xMax;x+=step)addSeg(x,zMin,x,zMax,'gx'+x,Math.abs(x-W/2)<step*.4)
  for(let z=zMin;z<=zMax;z+=step)addSeg(xMin,z,xMax,z,'gz'+z,Math.abs(z)<step*.4)
  return <svg viewBox={'0 0 '+scene.p.width+' '+scene.p.height} className="overlay groundGrid3D" pointerEvents="none">{lines}</svg>
}
function LightMarkers({s,scene,scale}){
  const lights=(scene.candidates||scene.layers).filter(l=>l.type==='light'&&live(l,s.frame))
  if(!lights.length||s.guides.lights==='none')return null
  const u=1/scale,r=10*u,floorY=s.p.height*.9
  const dragAim=(e,l)=>{
    if(e.button!==0||l.locked)return
    e.stopPropagation();pause();select(l.id,{showHandles:true})
    let rx0=l.rx||0,ry0=l.ry||0
    // A target can point anywhere. Detaching it should start at its effective
    // direction in parent space, even below a rotated or scaled null.
    if(l.lightTarget&&scene.map.has(l.lightTarget)){
      const d=lightDirection(scene,l,scene.world(l.id))
      const local=mul(rotate(0,0,-(l.rz||0)),inverse(scene.parentMatrix(l)))
      const [x,y,z]=nrm3(pos(local,...d,0))
      rx0=-Math.asin(clamp(y,-1,1))*180/Math.PI
      ry0=Math.atan2(x,z)*180/Math.PI
    }
    drag(e,(dx,dy,ev)=>{
      if(Math.abs(dx)+Math.abs(dy)<1)return
      const k=ev.altKey?.06:.28
      update(t=>{
        t.lightTarget=''
        setValue(t,'ry',s.frame,round(ry0+dx*k,2),s.auto)
        setValue(t,'rx',s.frame,round(clamp(rx0-dy*k,-89,89),2),s.auto)
      },'light-aim')
    },null,'grabbing')
  }
  const dragCone=(e,l)=>{
    if(e.button!==0||l.locked)return
    e.stopPropagation();pause();select(l.id,{showHandles:true})
    const c0=l.coneAngle??60
    drag(e,(dx,dy,ev)=>{
      const k=ev.altKey?.1:.45
      update(t=>setValue(t,'coneAngle',s.frame,round(clamp(c0+(dx-dy)*k,4,175),1),s.auto),'light-cone')
    },null,'ew-resize')
  }
  return <svg viewBox={'0 0 '+scene.p.width+' '+scene.p.height} className="overlay lightOverlay">
    {lights.map(l=>{
      const {project,depth}=scene.info(l)
      if(depth<1)return null
      const [x,y]=project(0,0,0)
      if(!Number.isFinite(x)||!Number.isFinite(y))return null
      const m=scene.world(l.id),P=pos(m)
      const sel=s.selected===l.id,lit=l.lightOn!==false
      if(!sel&&s.guides.lights==='selected')return null
      const col=l.lightColor||'#fff2d6'
      const dir=lightDirection(scene,l,m)
      const upRef=Math.abs(dir[1])<.94?[0,1,0]:[1,0,0]
      const up=nrm3(pos(m,0,1,0,0))
      const uu=nrm3(cross3(Math.abs(up.reduce((a,v,i)=>a+v*dir[i],0))>.992?upRef:up,dir)),vv=nrm3(cross3(dir,uu))
      const panel=l.lightType==='area'?[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>projectWorld(scene,...P.map((v,i)=>v+a*l.areaWidth*.5*uu[i]+b*l.areaHeight*.5*vv[i]))).filter(Boolean):[]
      const ob=sceneItem(scene,s.selected)
      const anchor=ob?.three&&!sel?scene.info(ob).project(ob.ax||0,ob.ay||0):null
      const offset=anchor&&Math.hypot(x-anchor[0],y-anchor[1])<58*u
      const mx=x+(offset?(x>scene.p.width-65*u?-1:1)*52*u:0),my=y-(offset?(y<65*u?-1:1)*48*u:0)
      const marker=<circle className="lightHit" cx={mx} cy={my} r={r*1.45} fill="transparent" style={{pointerEvents:sel?'none':'all'}} tabIndex={sel?-1:0} role="button" translate="no" aria-label={tr('选择灯光')+' '+l.name} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.stopPropagation();e.preventDefault();select(l.id,{showHandles:true})}}} onPointerDown={e=>{e.stopPropagation();if(e.button===0)select(l.id,{showHandles:true})}}>
          <title translate="no">{(l.name||tr('灯光'))+tr(' · 点击选择')}</title>
        </circle>
      if(!sel&&s.guides.lights==='auto')return <g key={l.id} className="lightMarker compactLight" data-light-id={l.id} opacity={lit?.84:.4}>
        {offset&&<line x1={x} y1={y} x2={mx} y2={my} stroke={col} strokeOpacity=".55" strokeWidth={u} strokeDasharray={3*u+' '+3*u}/>}
        <g transform={'translate('+mx+','+my+') scale('+u+')'} pointerEvents="none">
          <circle r="9.5" fill="#101010" fillOpacity=".85" stroke="#090909" strokeWidth="1.5"/>
          <circle r="7.2" fill="none" stroke={col} strokeDasharray="1.35 3.17" strokeWidth="2.5"/>
          <circle r="3.75" fill={lit?col:'#131313'} stroke={col} strokeWidth="1"/>
        </g>
        {marker}
      </g>
      const beamWorld=l.lightType==='spot'?clamp((l.lightRadius||600)*.34,180,440):l.lightType==='parallel'?260:160
      const endWorld=[P[0]+dir[0]*beamWorld,P[1]+dir[1]*beamWorld,P[2]+dir[2]*beamWorld]
      const endPt=projectWorld(scene,...endWorld)
      const dx=endPt?endPt[0]-x:0,dy=endPt?endPt[1]-y:0,dlen=Math.hypot(dx,dy)
      const ang=Math.atan2(dy,dx)*180/Math.PI
      const floorPt=sel?projectWorld(scene,P[0],floorY,P[2]):null

      // 聚光灯 3D 线框圆锥 + 羽化内圈 + 8 条棱线
      let spotOuter='',spotInner='',spotRibs=[],coneRimPt=null
      if(l.lightType==='spot'){
        const half=clamp((l.coneAngle??60)*Math.PI/360,.03,Math.PI/2-.06)
        const outerR=beamWorld*Math.tan(half)
        const innerR=outerR*Math.max(.05,1-clamp((l.coneFeather??50)/100,0,.95))
        spotOuter=projectRing3D(scene,endWorld,uu,vv,outerR,32)
        spotInner=projectRing3D(scene,endWorld,uu,vv,innerR,24)
        for(let i=0;i<8;i++){
          const a=i/8*Math.PI*2,cs=Math.cos(a),sn=Math.sin(a)
          const rp=projectWorld(scene,endWorld[0]+outerR*(cs*uu[0]+sn*vv[0]),endWorld[1]+outerR*(cs*uu[1]+sn*vv[1]),endWorld[2]+outerR*(cs*uu[2]+sn*vv[2]))
          if(rp){
            spotRibs.push(rp)
            if(i===0)coneRimPt=rp
          }
        }
      }
      // 平行光 3D 透视发射圆盘 + 5 条平行 3D 光线
      let parDisk='',parRays=[]
      if(l.lightType==='parallel'){
        const diskR=58
        parDisk=projectRing3D(scene,P,uu,vv,diskR,24)
        const offsets=[[0,0],[diskR,0],[-diskR,0],[0,diskR],[0,-diskR]]
        for(const [ou,ov] of offsets){
          const s0=projectWorld(scene,P[0]+ou*uu[0]+ov*vv[0],P[1]+ou*uu[1]+ov*vv[1],P[2]+ou*uu[2]+ov*vv[2])
          const s1=projectWorld(scene,endWorld[0]+ou*uu[0]+ov*vv[0],endWorld[1]+ou*uu[1]+ov*vv[1],endWorld[2]+ou*uu[2]+ov*vv[2])
          if(s0&&s1)parRays.push([s0,s1])
        }
      }
      // 点光源 3D 球形经纬线框 + 选中时的 3D 衰减范围参考球
      const orbR=24
      const orbXY=projectRing3D(scene,P,[1,0,0],[0,1,0],orbR,20)
      const orbXZ=projectRing3D(scene,P,[1,0,0],[0,0,1],orbR,20)
      const orbYZ=projectRing3D(scene,P,[0,1,0],[0,0,1],orbR,20)
      const falloffR=sel&&l.lightType==='point'?clamp((l.lightRadius||600)*.36,80,360):0

      return <g key={l.id} className="lightMarker" data-light-id={l.id} data-dir-x={round(dir[0],3)} data-dir-y={round(dir[1],3)} data-dir-z={round(dir[2],3)} opacity={lit?1:.38}>
        <defs>
          <radialGradient id={'lglow-'+l.id}>
            <stop offset="0%" stopColor={col} stopOpacity=".58"/>
            <stop offset="45%" stopColor={col} stopOpacity=".20"/>
            <stop offset="100%" stopColor={col} stopOpacity="0"/>
          </radialGradient>
          <radialGradient id={'lbulb-'+l.id} cx="34%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity=".98"/>
            <stop offset="42%" stopColor={col} stopOpacity=".95"/>
            <stop offset="100%" stopColor={col} stopOpacity="0"/>
          </radialGradient>
        </defs>

        {/* 选中灯光时的 3D 空间地面垂线（一眼定位高度与 Z 深度） */}
        {sel&&floorPt&&<g className="lightDropLine" pointerEvents="none">
          <line x1={x} y1={y} x2={floorPt[0]} y2={floorPt[1]} stroke={col} strokeOpacity=".35" strokeWidth={1*u} strokeDasharray={(3*u)+' '+(3*u)}/>
          <ellipse cx={floorPt[0]} cy={floorPt[1]} rx={8*u} ry={3.2*u} fill="none" stroke={col} strokeOpacity=".5" strokeWidth={1*u}/>
        </g>}

        <g className="lightBeam" data-angle={round(ang,2)}>
          {/* 聚光灯 3D 透视圆锥线框与体积渐层 */}
          {l.lightType==='spot'&&<>
            {spotRibs.length>=2&&<polygon className="lightCone" points={[x+','+y,...spotRibs.map(p=>round(p[0],1)+','+round(p[1],1))].join(' ')} fill={col} fillOpacity=".07"/>}
            {spotRibs.map((rp,i)=><line key={i} x1={x} y1={y} x2={rp[0]} y2={rp[1]} stroke={col} strokeOpacity={i%2===0?.48:.22} strokeWidth={(i%2===0?1.25:.85)*u}/>)}
            {spotOuter&&<path d={spotOuter} fill={col} fillOpacity=".08" stroke={col} strokeOpacity=".78" strokeWidth={1.35*u}/>}
            {spotInner&&<path d={spotInner} fill="none" stroke={col} strokeOpacity=".42" strokeWidth={1*u} strokeDasharray={(3*u)+' '+(3*u)}/>}
            {endPt&&<line x1={x} y1={y} x2={endPt[0]} y2={endPt[1]} stroke={col} strokeOpacity=".72" strokeWidth={1.25*u} strokeDasharray={(4*u)+' '+(3*u)}/>}
          </>}

          {panel.length===4&&<g className="areaPanel">
            <polygon points={panel.map(format).join(' ')} fill={col} fillOpacity={sel?.1:.03} stroke={col} strokeOpacity={sel?.9:.44} strokeWidth={1.25*u}/>
            {sel&&endPt&&panel.map((q,i)=><path key={i} stroke={col} opacity=".45" strokeWidth={u} strokeDasharray={3*u+' '+3*u} d={'M'+format(q)+'l'+dx+','+dy}/>)}
            <path d={'M'+x+','+y+'l'+dx+','+dy} stroke={col} strokeWidth={1.3*u}/>
          </g>}
          {/* 平行光 3D 发射盘 + 5 条 3D 平行光柱 */}
          {l.lightType==='parallel'&&<>
            {parDisk&&<path d={parDisk} fill={col} fillOpacity=".12" stroke={col} strokeOpacity=".78" strokeWidth={1.3*u}/>}
            {parRays.map(([a,b],i)=><g key={i} opacity={i===0?.95:.55}>
              <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={col} strokeWidth={(i===0?1.9:1.2)*u} strokeLinecap="round"/>
              <circle cx={b[0]} cy={b[1]} r={(i===0?2.8:1.8)*u} fill={col}/>
            </g>)}
          </>}

          {/* 点光源 3D 球形经纬线 + 选中时的 3D 衰减球 */}
          {l.lightType==='point'&&<>
            <path d={orbXY} fill="none" stroke={col} strokeOpacity=".45" strokeWidth={1*u}/>
            <path d={orbXZ} fill="none" stroke={col} strokeOpacity=".55" strokeWidth={1*u}/>
            <path d={orbYZ} fill="none" stroke={col} strokeOpacity=".45" strokeWidth={1*u}/>
            {falloffR>0&&<>
              <path d={projectRing3D(scene,P,[1,0,0],[0,0,1],falloffR,32)} fill="none" stroke={col} strokeOpacity=".34" strokeWidth={1.05*u} strokeDasharray={(4*u)+' '+(4*u)}/>
              <path d={projectRing3D(scene,P,[1,0,0],[0,1,0],falloffR,32)} fill="none" stroke={col} strokeOpacity=".22" strokeWidth={.95*u} strokeDasharray={(4*u)+' '+(4*u)}/>
            </>}
          </>}

          {/* 环境光 3D 经纬球 */}
          {l.lightType==='ambient'&&<g opacity=".72">
            <path d={orbXY} fill="none" stroke={col} strokeWidth={1.05*u} strokeDasharray={(3*u)+' '+(3*u)}/>
            <path d={orbXZ} fill="none" stroke={col} strokeWidth={1.05*u} strokeDasharray={(3*u)+' '+(3*u)}/>
            <path d={orbYZ} fill="none" stroke={col} strokeWidth={1.05*u} strokeDasharray={(3*u)+' '+(3*u)}/>
          </g>}
        </g>

        {/* 光源核心 3D 发光球体 */}
        <circle cx={x} cy={y} r={r*3.1} fill={'url(#lglow-'+l.id+')'} pointerEvents="none"/>
        <circle cx={x} cy={y} r={r*1.05} fill="#0c111b" stroke={col} strokeOpacity=".9" strokeWidth={1.3*u} pointerEvents="none"/>
        <circle cx={x} cy={y} r={r*.96} fill={'url(#lbulb-'+l.id+')'} pointerEvents="none"/>
        <ellipse cx={x-r*.3} cy={y-r*.34} rx={r*.38} ry={r*.25} fill="#fff" opacity=".76" transform={'rotate(-28 '+(x-r*.3)+' '+(y-r*.34)+')'} pointerEvents="none"/>

        {/* 选中时的 3D 可拖拽光束瞄准点与聚光外锥角手柄 */}
        {sel&&!l.locked&&['spot','parallel','area'].includes(l.lightType)&&endPt&&dlen>12*u&&<g className="lightAimHandle" onPointerDown={e=>dragAim(e,l)} style={{cursor:'grab'}}>
          <title>拖动调整灯光 3D 照射方向 (Alt 微调)</title>
          <circle cx={endPt[0]} cy={endPt[1]} r={8*u} fill="#0b1019" fillOpacity=".82" stroke={col} strokeWidth={1.4*u}/>
          <line x1={endPt[0]-5*u} y1={endPt[1]} x2={endPt[0]+5*u} y2={endPt[1]} stroke={col} strokeWidth={1.15*u}/>
          <line x1={endPt[0]} y1={endPt[1]-5*u} x2={endPt[0]} y2={endPt[1]+5*u} stroke={col} strokeWidth={1.15*u}/>
        </g>}
        {sel&&!l.locked&&l.lightType==='spot'&&coneRimPt&&<g className="lightConeHandle" onPointerDown={e=>dragCone(e,l)} style={{cursor:'ew-resize'}}>
          <title>{'拖动调整外锥角 ('+round(l.coneAngle??60,1)+'°)'}</title>
          <rect x={coneRimPt[0]-4.2*u} y={coneRimPt[1]-4.2*u} width={8.4*u} height={8.4*u} rx={1.5*u} fill={col} stroke="#0a0e16" strokeWidth={1.1*u}/>
        </g>}

        {offset&&<g pointerEvents="none">
          <line x1={x} y1={y} x2={mx} y2={my} stroke={col} strokeOpacity=".62" strokeWidth={u} strokeDasharray={3*u+' '+3*u}/>
          <circle cx={mx} cy={my} r={12*u} fill="#141414" stroke={col} strokeWidth={u}/>
          <circle cx={mx} cy={my} r={5*u} fill={col}/>
          <circle cx={mx} cy={my} r={8*u} fill="none" strokeDasharray={1.6*u+' '+4.7*u} stroke={col} strokeWidth={2*u}/>
        </g>}
        {marker}
      </g>
    })}
  </svg>
}
function Overview({s,scene,box}){
  const {p}=s,cam=scene.camera,eye=pos(scene.eye)
  const ratio=Math.max(.01,box[0]/Math.max(1,box[1]))
  const span=Math.max(p.width*2.08,Math.abs(eye[2])*1.55,Math.abs(eye[0]-p.width*.5)*2/ratio)
  const width=Math.max(p.width*2.75,span*ratio),height=width/ratio
  const x0=p.width/2-width*.5,z0=eye[2]*.4-height/2
  const far=Math.max(p.width*1.45,Math.abs(eye[2])*1.4),hf=far*p.width/(scene.focal*2)
  const ends=[pos(scene.eye,-hf,0,far),pos(scene.eye,hf,0,far)]
  const fl=v=>v[0]+','+v[2]
  const focusLine=[-1,1].map(n=>pos(scene.eye,n*scene.focus*p.width/(2*scene.focal),0,scene.focus))
  function move(ev,l,target=false){
    const rect=ev.currentTarget.ownerSVGElement.getBoundingClientRect()
    const toWorld=Math.max(width/rect.width,height/rect.height)
    const local=inverse(scene.parentMatrix(l))
    pause()
    if(!target&&(ev.ctrlKey||ev.metaKey)){ev.stopPropagation();selectLayer(l.id,ev);return}
    if(target)select(l.id);else focusForDrag(l.id)
    const translateGroup=!target&&startPositionDrag(l.id,scene,'top')
    drag(ev,(dx,dy)=>{
      if(l.locked)return
      const d=pos(local,dx*toWorld,0,dy*toWorld,0)
      if(target)update(a=>setValue(a,'poi',s.frame,['poiX','poiY','poiZ'].map((k,i)=>round(l[k]+d[i],4)),s.auto),'top')
      else translateGroup(d)
    },null,'move')
  }
  function pullFocus(ev){
    if(ev.button!==0||cam.locked)return
    const rect=ev.currentTarget.ownerSVGElement.getBoundingClientRect()
    const unit=Math.max(width/rect.width,height/rect.height)
    const x=scene.eye[8],z=scene.eye[10],basis=Math.max(.01,x*x+z*z)
    pause();select(cam.id,{inspect:'属性'})
    drag(ev,(dx,dy)=>{
      const depth=clamp(scene.focus+(dx*x+dy*z)*unit/basis,1,100000)
      update(l=>{l.focusLock=false;setValue(l,'focus',s.frame,round(depth),s.auto)},'focusPlane')
    },null,'move')
  }
  const k=width/Math.max(box[0],1)
  const nodes=(scene.candidates||scene.layers).filter(l=>l.three&&spatial(l)&&live(l,s.frame)&&(l.type!=='camera'||l===cam)).map(l=>{
    const m=l===cam?scene.eye:scene.world(l.id),center=pos(m)
    return {l,m,center}
  }).sort((a,b)=>a.center[2]-b.center[2])
  const labelX=x0+width-118*k
  let last=-Infinity
  for(const node of nodes){
    node.labelY=Math.max(last+22*k,clamp(node.center[2],z0+22*k,z0+height-28*k))
    last=node.labelY
  }
  const spill=Math.max(0,last-z0-height+28*k)
  for(const node of nodes)node.labelY-=spill
  return <div className="overview">
    <svg viewBox={[x0,z0,width,height].join(' ')}>
      <defs><pattern id="grid" width={p.width/12} height={p.width/12} patternUnits="userSpaceOnUse"><path fill="none" d={'M0 '+p.width/12+'V0H'+p.width/12} style={{stroke:'var(--n7)'}} strokeWidth={k*1.25}/></pattern></defs>
      <rect x={x0} y={z0} width={width} height={height} fill="url(#grid)"/>
      <line x1="0" y1="0" x2={p.width} y2="0" style={{stroke:'var(--n11)'}} strokeWidth="10" strokeDasharray="20 16"/>
      <polygon points={[eye,...ends].map(fl).join(' ')} style={{fill:'color-mix(in srgb, var(--n23) 4%, transparent)',stroke:'var(--n15)'}} strokeWidth={width/560}/>
      {nodes.filter(({l})=>volume(l)&&l.id!==s.selected).map(({l})=><ParticleGuide key={l.id} scene={scene} l={l} unit={k} top selected={l.id===s.selected} editable={!s.playing} auto={s.auto}/>)}
      {cam?.dof&&<g className="focusLine" style={{cursor:cam.locked?'auto':'move'}}>
        <polyline points={focusLine.map(fl).join(' ')} fill="none" style={{stroke:'var(--c-accent)',strokeWidth:k*1.75}} strokeDasharray={k*7+' '+k*4}/>
        <polyline points={focusLine.map(fl).join(' ')} fill="none" stroke="transparent" style={{strokeWidth:k*12}} onPointerDown={pullFocus}/>
      </g>}
      {scene.poi&&<line x1={eye[0]} y1={eye[2]} x2={scene.poi[0]} y2={scene.poi[2]} style={{stroke:'var(--n16)',strokeWidth:k*1.4}} strokeDasharray={k*4+' '+k*4}/>}
      {nodes.slice().sort((a,b)=>(a.l.id===s.selected?1:0)-(b.l.id===s.selected?1:0)).map(({l,m,center,labelY})=>{
        const sel=l.id===s.selected,isLight=l.type==='light',lightCol=isLight?(l.lightColor||'#fff2d6'):null
        const {w}=l===cam||isLight?{w:0}:dimensions(l)
        const a=pos(m,-w/2-l.ax,0),b=pos(m,w/2-l.ax,0)
        const tail=labelX-13*k
        const beam=(()=>{
          if(!isLight)return null
          const d=lightDirection(scene,l,m),dx=d[0],dz=d[2],hl=Math.hypot(dx,dz)
          if(hl<1e-4)return <circle cx={center[0]} cy={center[2]} r={16*k} fill="none" stroke={lightCol} strokeOpacity=".35" strokeDasharray={k*3+' '+k*3}/>
          const hx=dx/hl,hz=dz/hl,px=-hz,pz=hx
          const len=(l.lightType==='spot'?44:l.lightType==='parallel'?40:l.lightType==='ambient'?19:31)*k
          const head=(ax,az)=>[ax+','+az,(ax-hx*7*k-px*3.8*k)+','+(az-hz*7*k-pz*3.8*k),(ax-hx*7*k+px*3.8*k)+','+(az-hz*7*k+pz*3.8*k)].join(' ')
          let cone=null
          if(l.lightType==='spot'){
            const half=clamp((l.coneAngle??60)*Math.PI/360,.02,Math.PI/2-.01)
            const rot=sign=>{const cs=Math.cos(half),sn=Math.sin(half)*sign;return [hx*cs-hz*sn,hx*sn+hz*cs]}
            const r1=rot(1),r2=rot(-1)
            cone=<polygon points={[[center[0],center[2]],[center[0]+r1[0]*len,center[2]+r1[1]*len],[center[0]+r2[0]*len,center[2]+r2[1]*len]].map(p=>p[0]+','+p[1]).join(' ')} fill={lightCol} fillOpacity=".14" stroke={lightCol} strokeOpacity=".45" strokeWidth={k*1.1}/>
          }
          if(l.lightType==='parallel'||l.lightType==='area'){
            return <g className="overviewBeam" data-angle={round(Math.atan2(dz,dx)*180/Math.PI,2)}>
              {l.lightType==='area'&&<line x1={center[0]+px*l.areaWidth*.5} y1={center[2]+pz*l.areaWidth*.5} x2={center[0]-px*l.areaWidth*.5} y2={center[2]-pz*l.areaWidth*.5} stroke={lightCol} strokeWidth={3*k}/>}
              {[-1,0,1].map(n=>{
                const ox=px*n*7*k,oz=pz*n*7*k,l2=len*(n?0.82:1),sx=center[0]+ox,sz=center[2]+oz
                return <g key={n} opacity={n?0.58:1}>
                  <line x1={sx} y1={sz} x2={sx+hx*l2} y2={sz+hz*l2} stroke={lightCol} strokeWidth={(n?1.3:1.8)*k} strokeLinecap="round"/>
                  <polygon points={head(sx+hx*l2,sz+hz*l2)} fill={lightCol}/>
                </g>
              })}
            </g>
          }
          return <g className="overviewBeam" data-angle={round(Math.atan2(dz,dx)*180/Math.PI,2)}>
            {cone}
            <line x1={center[0]} y1={center[2]} x2={center[0]+hx*len} y2={center[2]+hz*len} stroke={lightCol} strokeWidth={1.8*k} strokeLinecap="round" strokeDasharray={l.lightType==='ambient'?k*4+' '+k*3:undefined} opacity={l.lightType==='ambient'?.65:1}/>
            <polygon points={head(center[0]+hx*len,center[2]+hz*len)} fill={lightCol} opacity={l.lightType==='ambient'?.65:1}/>
          </g>
        })()
        return <g key={l.id} className={isLight?'overviewLight':undefined} data-light-id={isLight?l.id:undefined} onPointerDown={ev=>move(ev,l)} style={{cursor:l.locked?'default':'move'}}>
          {!volume(l)&&!isLight&&<line x1={a[0]} y1={a[2]} x2={b[0]} y2={b[2]} stroke={labelColor(l)} opacity={sel?1:.75} strokeWidth={(sel?4:2)*k}/>}
          {beam}
          {isLight&&<circle cx={center[0]} cy={center[2]} r={(sel?12:9)*k} fill={lightCol} fillOpacity=".16"/>}
          <circle cx={center[0]} cy={center[2]} r={(sel?7:5)*k} style={{fill:isLight?lightCol:labelColor(l),stroke:sel?'var(--n23)':'none'}} strokeWidth={1.5*k}/>
          <path pointerEvents="none" d={'M'+fl(center)+' L'+(tail-30*k)+' '+center[2]+' L'+tail+' '+labelY+' H'+labelX} fill="none" stroke={labelColor(l)} strokeWidth={k} strokeOpacity={sel?.95:.45}/>
          <rect x={labelX} y={labelY-9*k} width={109*k} height={18*k} rx={2*k} style={{fill:sel?'var(--n7)':'var(--n3)',stroke:sel?'var(--n10)':'var(--n8)'}} strokeWidth={.8*k}/>
          <text x={labelX+6*k} y={labelY+4*k} fontSize={11.4*k} fill={labelColor(l)} translate="no">{l.name.length>8?l.name.slice(0,7)+'…':l.name}</text>
        </g>
      })}
      <MotionPath {...{s,scene}} l={sceneItem(scene,s.selected)} scale={1/k} top/>
      {cam?.dof&&<g className="focusPull" transform={'translate('+fl(focusLine[0])+') scale('+k+')'} style={{cursor:cam.locked?'auto':'move'}} onPointerDown={pullFocus}>
        <title>拖动焦平面来设置手动对焦距离</title>
        <rect x={-7} y={-7} width={14} height={14} rx={2} style={{fill:'var(--c-accent)'}}/>
        <path d="M-3 -1L0 -4L3 -1M-3 1L0 4L3 1" fill="none" style={{stroke:'var(--n1)',strokeWidth:1.4}}/>
        <text x={11} y={-7} fontSize={11} style={{fill:'var(--c-accentText)'}}>焦平面 {round(scene.focus,1)}</text>
      </g>}
      {scene.poi&&!cam.target&&<g className="poiTarget" transform={'translate('+fl(scene.poi)+') scale('+k+')'} style={{cursor:'move'}} onPointerDown={ev=>move(ev,cam,true)}>
        <circle r="10" style={{fill:'color-mix(in srgb, var(--n5) 73%, transparent)',stroke:'var(--n19)',strokeWidth:1.5}}/><path d="M-14 0H14M0 -14V14" style={{stroke:'var(--n19)',strokeWidth:1.3}}/>
        <text x={14} y={-8} fontSize="11" style={{fill:'var(--n19)'}}>目标点</text>
      </g>}
      <Gizmo {...{s,scene}} l={sceneItem(scene,s.selected)} scale={1/k} top/>
      {nodes.filter(({l})=>volume(l)&&l.id===s.selected).map(({l})=><ParticleGuide key={l.id} scene={scene} l={l} unit={k} top selected editable={!s.playing} auto={s.auto}/>)}
    </svg>
    <SolidViewButton s={s} mode="top"/>
    <span>俯视 · 横向 X　纵向 Z　拖动节点调整空间位置</span>
  </div>
}
function SideOrthoView({s,scene,box,mode}){
  const {p}=s,cam=scene.camera,eye=pos(scene.eye)
  const ratio=Math.max(.01,box[0]/Math.max(1,box[1]))
  const span=Math.max(p.width*1.9,Math.abs(eye[2])*1.45)
  const width=Math.max(p.width*2.4,span*ratio),height=width/ratio
  const isFront=mode==='front',isLeft=mode==='left'
  const cx=isFront?p.width/2:0,cy=p.height/2
  const x0=cx-width*.5,y0=cy-height*.5
  const to2=v=>isFront?[v[0],v[1]]:isLeft?[-v[2],v[1]]:[v[2],v[1]]
  const fl=v=>{const q=to2(v);return round(q[0],1)+','+round(q[1],1)}
  const k=width/Math.max(box[0],1)
  const nodes=(scene.candidates||scene.layers).filter(l=>l.three&&spatial(l)&&live(l,s.frame)&&(l.type!=='camera'||l===cam)).map(l=>{
    const m=l===cam?scene.eye:scene.world(l.id)
    return {l,m,center:pos(m)}
  })
  const far=Math.max(p.width*1.35,Math.abs(eye[2])*1.3),hf=far*p.height/(scene.focal*2)
  const ends=isFront?[pos(scene.eye,-far*p.width/(scene.focal*2),0,far),pos(scene.eye,far*p.width/(scene.focal*2),0,far)]:[pos(scene.eye,0,-hf,far),pos(scene.eye,0,hf,far)]
  function move(ev,l){
    const rect=ev.currentTarget.ownerSVGElement.getBoundingClientRect()
    const toWorld=Math.max(width/rect.width,height/rect.height)
    const local=inverse(scene.parentMatrix(l))
    pause()
    if(ev.ctrlKey||ev.metaKey){ev.stopPropagation();selectLayer(l.id,ev);return}
    focusForDrag(l.id)
    const translateGroup=startPositionDrag(l.id,scene,'ortho-'+mode)
    drag(ev,(dx,dy)=>{
      if(l.locked)return
      const wx=isFront?dx*toWorld:0,wy=dy*toWorld,wz=isFront?0:(isLeft?-dx*toWorld:dx*toWorld)
      const d=pos(local,wx,wy,wz,0)
      translateGroup(d)
    },null,'move')
  }
  const title=isFront?'正视 · 横向 X　纵向 Y':isLeft?'左视 · 横向 -Z　纵向 Y':'右视 · 横向 Z　纵向 Y'
  return <div className={'overview ortho-'+mode}>
    <svg viewBox={[x0,y0,width,height].join(' ')}>
      <defs><pattern id={'grid-'+mode} width={p.width/12} height={p.width/12} patternUnits="userSpaceOnUse"><path fill="none" d={'M0 '+p.width/12+'V0H'+p.width/12} style={{stroke:'var(--n7)'}} strokeWidth={k*1.25}/></pattern></defs>
      <rect x={x0} y={y0} width={width} height={height} fill={'url(#grid-'+mode+')'}/>
      <line x1={x0} y1={p.height*.9} x2={x0+width} y2={p.height*.9} stroke="#5d7ca6" strokeOpacity=".42" strokeWidth={k*1.4} strokeDasharray={k*10+' '+k*8}/>
      {!isFront&&<polygon points={[eye,...ends].map(fl).join(' ')} style={{fill:'color-mix(in srgb, var(--n23) 4%, transparent)',stroke:'var(--n15)'}} strokeWidth={width/560}/>}
      {nodes.map(({l,m,center})=>{
        const sel=l.id===s.selected,isLight=l.type==='light',col=isLight?(l.lightColor||'#fff2d6'):labelColor(l)
        const c2=to2(center),{w,h}=l===cam||isLight?{w:0,h:0}:dimensions(l)
        const pA=to2(pos(m,-w/2-l.ax,-h/2-l.ay,0)),pB=to2(pos(m,w/2-l.ax,-h/2-l.ay,0)),pC=to2(pos(m,w/2-l.ax,h/2-l.ay,0)),pD=to2(pos(m,-w/2-l.ax,h/2-l.ay,0))
        return <g key={l.id} onPointerDown={ev=>move(ev,l)} style={{cursor:l.locked?'default':'move'}}>
          {!isLight&&l!==cam&&<polygon points={[pA,pB,pC,pD].map(q=>round(q[0],1)+','+round(q[1],1)).join(' ')} fill={col} fillOpacity={sel?.16:.06} stroke={col} strokeOpacity={sel?.95:.6} strokeWidth={(sel?2.6:1.4)*k}/>}
          {isLight&&<circle cx={c2[0]} cy={c2[1]} r={(sel?14:10)*k} fill={col} fillOpacity=".18"/>}
          <circle cx={c2[0]} cy={c2[1]} r={(sel?7:5)*k} fill={col} stroke={sel?'#eef2f8':'none'} strokeWidth={1.5*k}/>
          <text x={c2[0]+10*k} y={c2[1]+4*k} fontSize={11*k} fill={col} translate="no">{l.name.length>8?l.name.slice(0,7)+'…':l.name}</text>
        </g>
      })}
    </svg>
    <SolidViewButton s={s} mode={mode}/>
    <span>{title}</span>
  </div>
}
function InspectionView({s,scene,box,mode,hidden=false}){
  if(!s.railEdit&&observerFor(s,mode).wire){
    if(mode==='top')return <Overview s={s} scene={scene} box={box}/>
    return <SideOrthoView s={s} scene={scene} box={box} mode={mode}/>
  }
  return <CustomView3D {...{s,scene,box,mode,hidden}}/>
}
function CustomView3D({s,scene,box,mode,hidden}){
  const {p}=s,cc=observerFor(s,mode),custom=isCustom(mode)
  const surface=useRef(),customCanvas=useRef(),preview=usePreviewEngine(customCanvas)
  const [settle,finishInteraction]=useState(0)
  const proj=observerProjection(p,cc,box),{scale,w,h,frame:gate,eye:eyeMat}=proj,u=1/scale
  const customScene=sceneAt(p,s.frame,amplitudeFor(p,s.frame),null,proj)
  const cam=scene.camera,camEye=pos(scene.eye),far=Math.min(p.width*1.1,Math.max(420,Math.abs(camEye[2])*.9))
  const hw=far*p.width/(scene.focal*2),hh=far*p.height/(scene.focal*2)
  const frustCorners=[[-hw,-hh],[hw,-hh],[hw,hh],[-hw,hh]].map(([fx,fy])=>projectWorld(customScene,...pos(scene.eye,fx,fy,far)))
  const camOrigin=projectWorld(customScene,...camEye)
  const current=customScene.map.get(s.selected)
  const geometry=l=>modelGeometry(l,l.modelKind==='mesh'?resources.get(l.asset)?.model:null,preview.engine.current?.primitives)
  function locate(e){
    const r=surface.current.getBoundingClientRect()
    return pickScene(customScene,(e.clientX-r.left)*gate.width/r.width,(e.clientY-r.top)*gate.height/r.height,scale,geometry)?.obj
  }
  // The inspection camera has no layer and never mutates the active render camera.
  useLayoutEffect(()=>{
    if(!preview.engine.current||preview.lost||s.loading||s.working||hidden)return
    const dragging=document.body.classList.contains('dragging')
    const max=(s.playing||dragging)&&s.viewLayout==='4'?640:s.playing||dragging?960:1600
    const res=Math.min(Math.min(2,Math.max(s.playing||dragging?1:1.6,devicePixelRatio||1))*scale,max/Math.max(gate.width,gate.height))*Math.max(.5,s.quality)
    try{
      preview.engine.current.render(customScene.p,s.frame,{transparent:true,width:Math.max(2,Math.round(gate.width*res)),height:Math.max(2,Math.round(gate.height*res)),
        observerScene:customScene,fastDraft:true,playing:s.playing,amplitudeFor,amplitude:amplitudeFor(p,s.frame)})
      preview.success()
    }catch(err){preview.failed(err)}
    if(dragging&&!s.playing){
      let ticket
      const refine=()=>{
        if(document.body.classList.contains('dragging'))return
        ob.disconnect()
        ticket=requestAnimationFrame(()=>finishInteraction(n=>n+1))
      }
      const ob=new MutationObserver(refine)
      ob.observe(document.body,{attributes:true,attributeFilter:['class']})
      return()=>{ob.disconnect();cancelAnimationFrame(ticket)}
    }
  },[p,cc,s.revision,s.frame,s.playing,s.loading,s.working,s.viewLayout,s.quality,hidden,w,h,preview.version,preview.lost,settle])
  const excluded='.positionGizmo,.lightHit,.lightAimHandle,.lightConeHandle,.errorStage,.observerTools,.cameraHit,.observerCompass,.axisOverlay g[role=button]'
  function orbitDrag(e){
    if(e.button!==0&&e.button!==1||e.target.closest(excluded))return
    const panMode=!custom||s.tool==='hand'||e.button===1||e.shiftKey
    const start={...cc}
    let moved=false
    drag(e,(dx,dy)=>{
      if(!moved&&Math.hypot(dx,dy)<3)return
      moved=true
      changeObserver(mode,panMode?shiftObserver(start,proj,dx,dy):{...start,yaw:(start.yaw-dx*.42)%360,pitch:clamp(start.pitch+dy*.36,-90,90)})
    },ev=>{
      if(moved||e.button!==0||e.altKey||ev.type!=='pointerup')return
      const l=locate(ev)
      if(l&&(e.ctrlKey||e.metaKey))selectLayer(l.id,e)
      else if(l)focusForDrag(l.id,{showHandles:true,handlesHidden:false})
      else select(null)
    },'grabbing')
  }
  const nodes=customScene.layers.filter(l=>l.three&&l.type==='null'&&live(l,s.frame))
  return <div className={'inspectionView '+(custom?'customView3D':'solidOrtho ortho-'+mode)} data-observer={mode} onPointerDown={orbitDrag}
    onDoubleClick={e=>{
      if(e.target.closest(excluded))return
      e.stopPropagation()
      const l=locate(e)
      if(l?.type==='model'){select(l.id);enterModels()}
      else if(!l)changeObserver(mode,{...defaultObserver(mode),wire:false})
      else{select(l.id);focusObserver(mode)}
    }}
    onDragOver={e=>{if(e.dataTransfer.types.includes('fx')){e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy'}}}
    onDrop={e=>{const fx=e.dataTransfer.getData('fx');if(fx){e.preventDefault();e.stopPropagation();const l=locate(e);if(l)applyEffectTo(l.id,fx);else toast('请将效果拖到可见的 3D 图层上')}}}
    onWheel={e=>{
      e.stopPropagation()
      if(e.target.closest('.observerTools'))return
      const r=surface.current.getBoundingClientRect()
      const delta=e.deltaY*(e.deltaMode===1?16:1)
      changeObserver(mode,zoomObserver(cc,proj,e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2,delta))
    }}>
    <div ref={surface} className="customSurface" style={{width:w,height:h}}>
      {s.showHandles&&s.guides.grid!=='none'&&<GroundGrid3D s={s} scene={customScene} scale={scale}/>}
      <canvas key={preview.key} className="observerCanvas" aria-label={cc.ortho?'空间正交预览':'空间透视预览'} ref={customCanvas}/>
      {preview.alert}
      <svg viewBox={'0 0 '+gate.width+' '+gate.height} className="overlay">
        {/* 3D 摄像机视锥体 */}
        {s.showHandles&&s.guides.frustum&&camOrigin&&frustCorners.every(Boolean)&&<g pointerEvents="none" opacity=".78">
          {frustCorners.map((pt,i)=><line key={i} x1={camOrigin[0]} y1={camOrigin[1]} x2={pt[0]} y2={pt[1]} stroke="#8db6eb" strokeOpacity=".45" strokeWidth={1.1*u}/>)}
          <polygon points={frustCorners.map(pt=>round(pt[0],1)+','+round(pt[1],1)).join(' ')} fill="#8db6eb" fillOpacity=".05" stroke="#8db6eb" strokeOpacity=".55" strokeWidth={1.2*u} strokeDasharray={(5*u)+' '+(4*u)}/>
          <circle cx={camOrigin[0]} cy={camOrigin[1]} r={6*u} fill="#f5a524" stroke="#0b1019" strokeWidth={1.3*u}/>
          {cam&&!s.playing&&<circle className="cameraHit" aria-label="选择渲染摄像机" cx={camOrigin[0]} cy={camOrigin[1]} r={12*u}
            pointerEvents="all" fill="transparent" style={{cursor:'pointer'}} onPointerDown={e=>{
              if(e.button!==0)return
              e.stopPropagation();select(cam.id,{tool:'select',pathView:false})
            }}><title>选择 {literal(cam.name)}</title></circle>}
        </g>}
        {s.showHandles&&nodes.map(l=>{
          const info=customScene.info(l),pt=info.project(0,0)
          if(pt[2]<1)return null
          return <g key={l.id} pointerEvents="all" onPointerDown={e=>{e.stopPropagation();select(l.id)}} style={{cursor:'pointer'}}>
            <rect x={pt[0]-7*u} y={pt[1]-7*u} width={14*u} height={14*u} stroke={labelColor(l)} fill="#19191988" strokeWidth={1.5*u}/>
            <text x={pt[0]+11*u} y={pt[1]+4*u} fill={labelColor(l)} fontSize={11*u} translate="no">{l.name}</text>
          </g>
        })}
      </svg>
      {s.showHandles&&s.guides.bounds&&current?.type==='model'&&live(current,s.frame)&&!s.playing&&<ModelBounds scene={customScene} l={current} scale={scale} geometry={geometry}/>}
      {s.showHandles&&current?.type==='particles'&&volume(current)&&<svg className="overlay" viewBox={'0 0 '+gate.width+' '+gate.height}><ParticleGuide scene={customScene} l={current} unit={u} editable={s.tool==='select'} auto={s.auto}/></svg>}
      {s.showHandles&&!s.playing&&<LightMarkers s={s} scene={customScene} scale={scale}/>} 
      {s.railEdit?<RailOverlay s={s} scene={customScene} scale={scale} project={projectWorld}/>:<Gizmo s={s} scene={customScene} l={current} scale={scale} observer/>}
    </div>
    {custom&&<Compass mode={mode} eye={eyeMat} cc={cc}/>}
    <ObserverControls {...{mode,cc,cam,current,s}}/>
    <span className="customViewTip">{custom?(cc.ortho?'正交':'透视')+'　拖动环绕　Shift 平移':'正交　拖动平移'}　F 聚焦</span>
  </div>
}
function PreviewProgress({s}){
  const engine=React.useSyncExternalStore(observeMotion,motionStatus)
  const [visible,show]=useState(false)
  const [,change]=useState(0)
  useEffect(()=>{
    const timer=setTimeout(()=>show(true),s.ramBuilding?80:240)
    return ()=>clearTimeout(timer)
  },[s.ramBuilding])
  useEffect(()=>visible?frameCache.subscribeMeter(change,48):undefined,[visible])
  if(!visible)return null
  const [a,b]=transportBounds(s),manual=s.ramBuilding
  const target=Math.max(1,manual?s.ramEnd-a:s.primeTarget)
  const current=frameCache.ready(s.p,s.frame,a,b,!manual&&s.loop,target)
  const completed=compareActive(s)?Math.min(current,frameCache.beforeReady(s.frame,a,b,true,target)):current
  const label=manual?'预渲染':compareActive(s)?'准备比较':
    s.primeMotion?(engine==='loading'?'启动补帧引擎':'慢放预读'):'预读'
  const shortcut=tr(commandLabel(manual?'preview':'play'))
  const canStart=!manual&&!s.review&&s.priming&&s.primeMotion&&target>6&&completed>=6&&completed<target
  return <div className="previewProgress">
    {label}<i role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={target}
      aria-valuenow={completed}><b style={{width:100*completed/target+'%'}}/></i>
    <span>{completed} / {target} 帧</span>
    {canStart&&<button type="button" title="先播放已缓存的画面，遇到缺帧时继续等待"
      onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();startBufferedPreview()}}>立即播放</button>}
    {shortcut&&<kbd>{tr(manual?'{key} 取消':'{key} 暂停').replace('{key}',()=>shortcut)}</kbd>}
  </div>
}
export const Stage=React.memo(function Stage(){
  const s=useStudio('stage'),{p,frame,playing}=s,l=selected(s),canvas=useRef(),holder=useRef()
  const compare=compareActive(s)
  const [compareTick,redrawComparison]=useState(0)
  useLayoutEffect(()=>{
    if(!compare)return
    // Redraw the stage only when one of the two displayed handles changes.
    // Other cache notifications belong to the ruler and transport meter.
    let old=frameCache.beforeAt(frame),current=frameCache.frames.get(frame)
    return frameCache.subscribe(()=>{
      const a=frameCache.beforeAt(frame),b=frameCache.frames.get(frame)
      if(old!==a||current!==b){
        old=a;current=b
        redrawComparison(n=>n+1)
      }
    })
  },[compare,p,frame])
  const placement=s.viewLayout==='1'?'single':s.viewLayout+'-'+s.views.indexOf('camera')
  const preview=usePreviewEngine(canvas,placement),{engine}=preview
  const [measured,setBox]=useState(null),[settleTick,setSettle]=useState(0)
  const box=measured||[640,360],hasBounds=!!measured
  const draftRef=useRef(false),gestureRef=useRef(0),perfRef=useRef(0),early=useRef(null)
  const instant=useRef(null),ahead=useRef(null)
  const scene=React.useMemo(()=>instant.current?.sceneFor(s)||sceneAt(p,frame,amplitudeFor(p,frame),null,null,null,directMonitor(s)),[p,frame,s.revision,s.loading,s.nativeLive]),current=sceneItem(scene,s.selected)
  const geometryCache=useRef(new Map())
  function geometry(l){
    const cache=engine.current?.primitives||geometryCache.current
    return modelGeometry(l,l.modelKind==='mesh'?resources.get(l.asset)?.model:null,cache)
  }
  const [textEdit,setTextEdit]=useState(null),textArea=useRef(null)
  // View zoom only scales the displayed surface. Keep the cached render format
  // tied to the fitted viewport, so wheel zooming never drops cached frames.
  const fitScale=Math.min((box[0]-36)/p.width,(box[1]-36)/p.height)
  const scale=Math.max(.005,fitScale*s.zoom)
  const fitW=Math.max(.005,fitScale)*p.width
  const w=Math.max(1,Math.round(scale*p.width)),h=Math.max(1,Math.round(scale*p.height))
  useLayoutEffect(()=>{
    // Size the first cached drawing buffer from the real viewport. Creating
    // an estimated one and immediately resizing it waits on outstanding GPU
    // commands and can invalidate the very first batch of completed frames.
    let initial=true
    const ob=new ResizeObserver(([e])=>{
      const {width,height}=e.contentRect
      const size=[width,height]
      if(initial){
        initial=false
        flushSync(()=>setBox(size))
      }else setBox(size)
    })
    ob.observe(holder.current)
    // A drag keeps drafting until the pointer is really released: wait a tick so
    // drag() has removed the body class before the settle render runs.
    const onEnd=()=>{
      if(!draftRef.current)return
      setTimeout(()=>{
        if(!draftRef.current||document.body.classList.contains('dragging'))return
        draftRef.current=false;setSettle(n=>n+1)
      },0)
    }
    window.addEventListener('pointerup',onEnd)
    window.addEventListener('pointercancel',onEnd)
    window.addEventListener('blur',onEnd)
    return()=>{document.body.classList.remove('previewDraft');ob.disconnect();window.removeEventListener('pointerup',onEnd);window.removeEventListener('pointercancel',onEnd);window.removeEventListener('blur',onEnd)}
  },[])
  function drawGesture(next,fullW,fullH,plate){
    if(!gestureRef.current){
      // One-time font uploads can dominate a paused frame. For an already
      // allocated lightweight 2D view, retaining its targets avoids a GPU
      // allocation round trip at the first move and keeps the text sharp.
      const reuse=engine.current.w===fullW&&engine.current.h===fullH&&fullW*fullH<=1080000&&next.p.layers.length<=12&&
        next.p.layers.every(l=>l.hidden||l.type==='audio'||!l.three&&!l.board&&!l.depthMap&&!l.fx?.some(f=>f.enabled!==false)&&
          ['text','image','null','shape'].includes(l.type))
      gestureRef.current=reuse||perfRef.current>0&&perfRef.current<=12?1:.5
    }
    const {p,frame}=next,k=next.adaptive&&!plate?gestureRef.current:1
    engine.current.render(p,frame,{width:Math.max(2,Math.round(fullW*k)),height:Math.max(2,Math.round(fullH*k)),
      displayWidth:fullW,displayHeight:fullH,transparent:next.checker,playing:false,fastDraft:next.adaptive,
      preview:true,onDemandRevision:next.revision,plate,amplitudeFor,amplitude:amplitudeFor(p,frame)})
    if(plate?.used)frameCache.stats.count('plateDraft')
    draftRef.current=true
  }
  // Submit directly from an interactive edit on a settled viewport. Skip
  // videos unless an identical ready background is available. Media seeks,
  // resize, different views and final renders stay in the layout effect.
  useLayoutEffect(()=>{
    if(placement!=='single'||s.view!=='camera'||preview.lost||!engine.current||s.nativeLive)return
    return onLayerDraft(next=>{
      const renderer=engine.current
      if(isBinding(next)||!renderer||renderer.disposed||next.p===p||next.frame!==frame||
          next.viewLayout!=='1'||next.view!=='camera'||next.playing||next.ramBuilding||next.modal||next.review||
          next.loading||next.working||next.modeling||next.home||renderer.gl!==frameCache.gl||
          next.checker!==frameCache.checker||next.quality!==s.quality||next.adaptive!==s.adaptive||
          next.p.width!==p.width||next.p.height!==p.height||next.revision!==s.revision)return
      const w=frameCache.w,h=frameCache.h
      if(!w||!h||w!==renderer.gl.drawingBufferWidth||h!==renderer.gl.drawingBufferHeight)return
      // When several events arrive inside one refresh, the layout effect
      // draws the newest value. Do not queue a scene for every device event.
      if(early.current)return true
      try{
        const plate=frameCache.plates.draft(next.p,frame)
        if(!plate&&next.p.layers.some(l=>l.type==='video'||l.type==='comp'))return
        drawGesture(next,w,h,plate)
        early.current={p:next.p,renderer,frame,w,h,plate,checker:next.checker,adaptive:next.adaptive,revision:next.revision}
        frameCache.stats.count('earlyDraft')
        return true
      }catch{
        // Retry with regular media preparation and the normal error dialog.
        early.current=null
      }
    })
  },[p,frame,placement,s.view,preview.version,preview.lost,s.quality,s.adaptive,s.revision,s.nativeLive])
  const bindingId=isBinding(s)&&l?.puppet?.enabled?l.id:null
  const nativeDisplay=!bindingId&&directMonitor(s)&&placement==='single'
  const fitQuality=Math.min(1,Math.max(320,fitW*window.devicePixelRatio)/p.width)*s.quality
  const cachedWidth=!s.nativeLive&&hasBounds&&placement==='single'?Math.max(2,Math.round(p.width*fitQuality)):0
  useLayoutEffect(()=>{
    if(!nativeDisplay||!engine.current||preview.lost)return
    const display=instant.current=new DirectDisplay(engine.current,get,preview.success,preview.failed,wakeMonitor,presentationTime)
    return ()=>{instant.current=null;display.dispose()}
  },[nativeDisplay,preview.version,preview.lost,s.directX])
  useLayoutEffect(()=>{
    if(!nativeDisplay||!instant.current)return
    const display=instant.current
    if(s.modal||s.working||s.loading||s.menu||s.layerMenu||s.keyMenu||s.reviewPopup)display.dx.hide()
    else if(!s.playing&&!display.started)display.dx.prepare(s)
  },[nativeDisplay,s.directX,s.modal,s.working,s.loading,s.playing,s.menu,s.layerMenu,s.keyMenu,s.reviewPopup,preview.version])
  useLayoutEffect(()=>{
    if(!s.loading||s.readingProject||s.playing||(!nativeDisplay&&!cachedWidth)||preview.lost)return
    // Let the first interface paint and decoder startup own the bus.
    // The normal display path starts this itself if the document is ready sooner.
    const gate=setTimeout(()=>{
      if(nativeDisplay)instant.current?.prepareStatic(p)
      else ahead.current?.prepareStatic(p,cachedWidth)
    },150)
    return ()=>clearTimeout(gate)
  },[s.loading,s.readingProject,s.playing,nativeDisplay,cachedWidth,preview.lost,preview.version,p.comps])
  useLayoutEffect(()=>{
    const issued=early.current
    early.current=null
    if(s.loading||s.working||s.modal?.type==='grade'||s.modal?.type==='depth'||!engine.current||preview.lost||!nativeDisplay&&!hasBounds)return
    let drawing
    try{
      if(bindingId){
        // Align the rig against its undeformed source, even in a keyed pose.
        // This temporary comparison must never become a cached or exported frame.
        const rest={...p,layers:p.layers.map(a=>a.id===bindingId?{...a,puppet:{...a.puppet,enabled:false}}:a)}
        const k=s.nativeLive?1:fitQuality
        sync(p,frame,false,s.mute,false,s.priming)
        draftRef.current=false;gestureRef.current=0
        document.body.classList.remove('previewDraft')
        engine.current.render(rest,frame,{width:Math.max(2,Math.round(p.width*k)),height:Math.max(2,Math.round(p.height*k)),
          transparent:s.checker,playing:false,preview:true,onDemandRevision:s.revision,amplitudeFor,amplitude:amplitudeFor(p,frame)})
        return
      }
      if(nativeDisplay&&instant.current){
        draftRef.current=false;gestureRef.current=0
        document.body.classList.remove('previewDraft')
        frameCache.ensure(p,p.width,p.height,s.checker,engine.current.gl,s.trail.at(-1)?.id||'')
        const stamp=playing&&get().p===p?get():s
        instant.current.show(stamp,stamp.frame===s.frame?scene:undefined)
        return
      }
      const fullK=s.nativeLive&&placement==='single'&&s.view==='camera'?(s.review?.previewScale??1):fitQuality
      const fullW=Math.max(2,Math.round(p.width*fullK)),fullH=Math.max(2,Math.round(p.height*fullK))
      // During a drag every frame is drafted at one fixed scale and drawn into
      // the full-size canvas, so scrubbing never alternates between sharp cached
      // frames and soft drafts, and the canvas buffer is never reallocated.
      const gesture=!compare&&!playing&&!s.ramBuilding&&document.body.classList.contains('dragging')
      if(!gesture)frameCache.ensure(p,fullW,fullH,s.checker,engine.current.gl,s.trail.at(-1)?.id||'')
      const submitted=gesture&&issued?.p===p&&issued.frame===frame&&issued.renderer===engine.current&&
        issued.w===fullW&&issued.h===fullH&&issued.checker===s.checker&&issued.adaptive===s.adaptive&&issued.revision===s.revision
      const stable=submitted?issued.plate:gesture&&frameCache.w===fullW&&frameCache.h===fullH&&frameCache.checker===s.checker?
        frameCache.plates.draft(p,frame):undefined
      sync(p,frame,playing&&!s.priming,s.voiceMix==null?s.mute:!s.voiceMix,!!stable||playing&&frameCache.has(p,frame),s.priming)
      if(gesture||draftRef.current||document.body.classList.contains('previewDraft'))document.body.classList.toggle('previewDraft',gesture)
      if(gesture){
        if(!submitted)drawGesture(s,fullW,fullH,stable)
      }else{
        gestureRef.current=0
        // Oversample solid edges while inspecting a paused shot. Keep the
        // cache at viewport resolution and draft at normal speed during playback.
        const ss=(!s.nativeLive&&!compare&&!playing&&!s.ramBuilding&&s.quality===1&&fullW*fullH<=1080000&&Math.max(fullW,fullH)<=2048&&
          p.layers.some(l=>l.type==='model'&&!l.hidden&&frame>=l.start&&frame<l.end)&&
          !p.layers.some(l=>l.motionBlur===true&&!l.hidden))?2:1
        let cached=frameCache.get(p,fullW,fullH,s.checker,frame,ss)
        if(!cached&&ss===1&&frameCache.store.memory.items.has(frame)&&!frameCache.live.has(frame)){
          const ticket=frameCache.ticket(),restored=frameCache.store.immediate(engine.current,frame,ticket)
          if(restored&&frameCache.submit(frame,restored,ticket))cached=restored
        }
        if(cached){
          draftRef.current=false
          const a=compare&&frameCache.beforeAt(frame)
          const mode=s.review?.mode
          if(a&&mode==='split')engine.current.drawComparison(a,cached,s.review.split)
          else if(a&&(mode==='before'||mode==='alternate'&&s.review.pass%2===0))engine.current.drawFrame(a)
          else if(!compare||a)engine.current.drawFrame(cached)
        }else{
          const measure=!playing&&!s.ramBuilding
          const ticket=drawing=frameCache.ticket()
          const plate=ticket.plate=ss===1?frameCache.plates.request(p,frame,!!(s.review||!playing&&frameCache.change)&&videosReady(p,frame)):null
          const t0=ticket.started
          engine.current.render(p,frame,{width:fullW*ss,height:fullH*ss,displayWidth:fullW,displayHeight:fullH,transparent:s.checker,playing:false,fastDraft:false,preview:true,onDemandRevision:s.revision,plate,amplitudeFor,amplitude:amplitudeFor(p,frame)})
          if(measure){
            // Keep the UI thread independent of GPU completion, especially
            // while a full resolution pair is still being uploaded.
            const dt=performance.now()-t0
            perfRef.current=perfRef.current?perfRef.current*.7+dt*.3:dt
          }
          draftRef.current=false
          if((!playing||frameCache.acceptLive(p,frame))&&(plate?.used||videosReady(p,frame))){
            frameCache.stats.record('submit',performance.now()-t0)
            frameCache.submit(frame,engine.current.captureFrame(fullW,fullH),ticket)
          }else frameCache.plates.discard(plate)
          drawing=null
        }
      }
      if(!gesture&&(!compare||frameCache.beforeAt(frame)&&frameCache.has(p,frame)))frameCache.stats.shown(frameCache.live.get(frame))
      preview.success()
    }catch(e){frameCache.plates.discard(drawing?.plate);preview.failed(e)}
  },[p,frame,bindingId,compareTick,s.review?.previewScale,s.review?.split,s.review?.pass,s.review?.mode,s.loading,s.working,s.modal?.type==='grade',s.modal?.type==='depth',playing,s.priming,s.directBoot,s.mute,s.voiceMix,s.revision,s.quality,s.checker,s.adaptive,s.ramBuilding,w,settleTick,preview.version,placement,preview.lost,s.nativeLive,s.directX,nativeDisplay,hasBounds,s.menu,s.layerMenu,s.keyMenu,s.reviewPopup,s.guide])
  useLayoutEffect(()=>{
    if(!hasBounds||!engine.current||preview.lost||s.nativeLive&&!s.ramBuilding&&!s.review)return
    const worker=ahead.current=new LookAhead(engine.current,get)
    const store=frameCache.store
    store.bind(get,resources)
    const visible=()=>{if(!document.hidden)store.wake()}
    document.addEventListener('visibilitychange',visible)
    return()=>{document.removeEventListener('visibilitychange',visible);store.cancel();store.bind(null);ahead.current=null;worker.dispose()}
  },[preview.version,placement,preview.lost,s.nativeLive&&!s.ramBuilding&&!s.review,hasBounds])
  useEffect(()=>{
    if(!s.priming&&!s.ramBuilding)return
    const timer=setInterval(()=>ahead.current?.recover(),320)
    return()=>clearInterval(timer)
  },[s.priming,s.ramBuilding])
  useEffect(()=>{
    ahead.current?.wake()
    const store=frameCache.store
    if(store.enabled){
      if(s.working||s.home||s.modeling||s.loading||(playing||s.ramBuilding)&&(store.jobs||store.force||store.archive.opening!=null))store.cancel()
      else if(!playing&&!s.modal)store.wake()
    }
  },[p,frame,s.modal,s.loading,s.working,s.ramBuilding,s.ramEnd,playing,s.priming,s.loop,s.review?.mode,s.review?.start,s.review?.end,s.review?.still,s.workStart,s.workEnd,s.checker,s.quality,s.revision,placement,settleTick,w,preview.version,preview.lost,hasBounds])
  useEffect(()=>{
    if(!textEdit)return
    const el=textArea.current
    if(!el)return
    el.focus()
    try{el.setSelectionRange(el.value.length,el.value.length)}catch{}
  },[textEdit])
  // 双击画面里的文字图层：在它原来的位置和字体上直接显示文本框，就地修改文字。
  function textHit(ev){
    const scale=camScale
    if(s.view!=='camera'||s.tool!=='select'||s.working||maskActive(s))return null
    const rect=canvas.current.getBoundingClientRect(),x=(ev.clientX-rect.left)/scale,y=(ev.clientY-rect.top)/scale
    const hit=pickScene(scene,x,y,scale,geometry)?.obj
    return hit&&hit.type==='text'?hit:null
  }
  function beginTextEdit(layer){
    const scale=camScale
    if(!layer||layer.type!=='text'||layer.locked)return
    const raw=p.layers.find(a=>a.id===layer.id)||layer
    const {w:lw,h:lh}=dimensions(raw.vertical?{...raw,vertical:false}:raw)
    const {project}=scene.info(layer)
    const quad=[[-lw/2,-lh/2],[lw/2,-lh/2],[lw/2,lh/2],[-lw/2,lh/2]].map(([x,y])=>project(x,y,0))
    if(quad.some(q=>!Number.isFinite(q[0])||!Number.isFinite(q[1])))return
    const [tl,tr,br,bl]=quad.map(([x,y])=>[x*scale,y*scale])
    const sx=Math.hypot(tr[0]-tl[0],tr[1]-tl[1])/Math.max(1,lw)
    const sy=Math.hypot(bl[0]-tl[0],bl[1]-tl[1])/Math.max(1,lh)
    pause()
    setTextEdit({id:layer.id,cx:(tl[0]+tr[0]+br[0]+bl[0])/4,cy:(tl[1]+tr[1]+br[1]+bl[1])/4,rot:Math.atan2(tr[1]-tl[1],tr[0]-tl[0])*180/Math.PI,sx:Math.max(.01,sx),sy:Math.max(.01,sy),original:{text:raw.text,name:raw.name},raw})
  }
  function commitTextEdit(){setTextEdit(null);breakGroup()}
  function cancelTextEdit(){
    const cur=selected(get())
    if(textEdit&&cur&&cur.id===textEdit.id&&(cur.text!==textEdit.original.text||cur.name!==textEdit.original.name))
      if(textEdit.raw?.letterIds)edit(p=>{p.layers[p.layers.findIndex(a=>a.id===cur.id)]=textEdit.raw},'copy',{keySel:null})
      else assign({text:textEdit.original.text,name:textEdit.original.name},'copy')
    setTextEdit(null);breakGroup()
  }
  function editText(value){
    if(!textEdit)return
    const cur=selected(get())
    if(!cur||cur.id!==textEdit.id)return
    assign({text:value,name:textLayerName(value)},'copy')
  }
  const editor=(()=>{
    if(!textEdit)return null
    const raw=p.layers.find(a=>a.id===textEdit.id),layer=raw&&scene.map.get(raw.id)
    if(!raw||!layer||raw.type!=='text'||raw.locked||!live(layer,frame))return null
    const layout=dimensions(raw.vertical?{...raw,vertical:false}:raw)
    const pad=4,boxW=Math.max(16,layout.w*textEdit.sx),size=Math.max(1,raw.size*textEdit.sy)
    const rows=Math.max(1,raw.text.split('\n').length)
    const style={
      left:(raw.align==='left'?textEdit.cx-boxW/2-pad:raw.align==='right'?textEdit.cx+boxW/2+pad:textEdit.cx)+'px',
      top:textEdit.cy+'px',width:(boxW+pad*2)+'px',height:(rows*raw.leading*size+pad*2)+'px',
      transform:'translate('+(raw.align==='left'?'0':raw.align==='right'?'-100%':'-50%')+',-50%) rotate('+textEdit.rot+'deg)',
      padding:pad+'px',fontFamily:'"'+raw.font.replace(/["\\]/g,'')+'", "Microsoft YaHei", sans-serif',fontSize:size+'px',
      fontWeight:raw.weight,fontStyle:raw.italic?'italic':'normal',lineHeight:raw.leading,letterSpacing:(raw.tracking*textEdit.sx)+'px',
      color:raw.fill,textAlign:raw.align==='left'?'left':raw.align==='right'?'right':'center'
    }
    return {raw,style}
  })()
  function resize(e,type,anchor){
    const scale=camScale
    pause()
    const raw=p.layers.find(x=>x.id===current.id)||current
    const r=canvas.current.getBoundingClientRect()
    if(type==='rotate'){
      const cx=r.left+anchor[0]*scale,cy=r.top+anchor[1]*scale
      const a=e.clientX-cx,b=e.clientY-cy,startRz=value(raw,'rz',frame)
      drag(e,(dx,dy,ev)=>{
        let v=startRz+(Math.atan2(b+dy,a+dx)-Math.atan2(b,a))*180/Math.PI
        if(ev.shiftKey)v=Math.round(v/15)*15
        update(l=>setValue(l,'rz',frame,round(v),s.auto),'resize')
      })
      return
    }
    const unscaledWorld=chain(scene.parentMatrix(current),translate(current.x,current.y,current.three?current.z:0),rotate(current.three?current.rx:0,current.three?current.ry:0,current.rz))
    const unscaledView=mul(current.three?scene.view:scene.flat,unscaledWorld)
    const {zoom}=scene.info(current)
    const x0=(e.clientX-r.left)/scale,y0=(e.clientY-r.top)/scale
    const [lx0,ly0]=localFromScreen(unscaledView,p,zoom,x0,y0)
    const startS=value(raw,'scale',frame),startSX=value(raw,'scaleX',frame),startSY=value(raw,'scaleY',frame)
    const split0=isSplitScale(raw),linked0=raw.scaleLink!==false
    const cursor=type==='scaleX'?'ew-resize':type==='scaleY'?'ns-resize':'nwse-resize'
    drag(e,(dx,dy,ev)=>{
      const [lx1,ly1]=localFromScreen(unscaledView,p,zoom,x0+dx/scale,y0+dy/scale)
      const rx=Math.abs(lx1)/Math.max(2,Math.abs(lx0))
      const ry=Math.abs(ly1)/Math.max(2,Math.abs(ly0))
      const rDiag=Math.hypot(lx1,ly1)/Math.max(2,Math.hypot(lx0,ly0))
      const lockProp=type==='scale'?(linked0||ev.shiftKey):ev.shiftKey
      update(l=>{
        const baseX=split0?startSX:startS*startSX/100
        const baseY=split0?startSY:startS*startSY/100
        if(lockProp){
          const ratio=type==='scaleX'?rx:type==='scaleY'?ry:rDiag
          if(!split0&&!isSplitScale(l)){
            setValue(l,'scale',frame,round(clamp(startS*ratio,.01,10000),2),s.auto)
          }else{
            ensureSplitScale(l)
            setValue(l,'scaleX',frame,round(clamp(baseX*ratio,.01,10000),2),s.auto)
            setValue(l,'scaleY',frame,round(clamp(baseY*ratio,.01,10000),2),s.auto)
          }
        }else{
          ensureSplitScale(l)
          l.scaleLink=false
          if(type==='scale'||type==='scaleX')setValue(l,'scaleX',frame,round(clamp(baseX*rx,.01,10000),2),s.auto)
          if(type==='scale'||type==='scaleY')setValue(l,'scaleY',frame,round(clamp(baseY*ry,.01,10000),2),s.auto)
        }
      },'resize')
    },null,cursor)
  }
  // Overlay geometry is dormant during direct playback. Picking or camera
  // manipulation must still use the pose at the actual transport time.
  function interaction(){
    const snap=get()
    if(snap.p!==p||snap.frame===frame)return {scene,current,frame}
    const pose=instant.current?.sceneFor(snap)||sceneAt(p,snap.frame,amplitudeFor(p,snap.frame),null,null,null,directMonitor(snap))
    return {scene:pose,current:sceneItem(pose,snap.selected),frame:snap.frame}
  }
  function start(ev){
    const scale=camScale
    if(ev.button>1||s.view!=='camera'&&viewLayout==='1'||s.working||s.loading)return
    pause()
    const {scene,current,frame}=interaction()
    if(s.tool==='hand'||ev.button===1){
      drag(ev,(dx,dy)=>patch({pan:[s.pan[0]+dx,s.pan[1]+dy]}),null,'grabbing');return
    }
    if(maskActive(s)||s.tool==='placeShape'||s.tool==='puppet')return
    if(s.tool==='orbit'){
      const cam=scene.camera
      if(!cam||cam.locked){toast('请先添加或解锁摄像机');return}
      select(cam.id,{inspect:'属性'})
      drag(ev,(dx,dy,e)=>{
        update(l=>{
          if(e.shiftKey||e.altKey){
            const pull=e.shiftKey
            const depth=scene.poi?pos(scene.view,...scene.poi)[2]:scene.focus
            const step=pull?Math.min(dy*4,scene.poi?Math.max(0,depth-1):Infinity):0
            const unit=Math.max(.001,depth/scene.focal)/scale
            const basis=mul(inverse(scene.parentMatrix(cam)),scene.eye)
            const delta=pos(basis,pull?0:dx*unit,pull?0:dy*unit,step,0)
            const shifted=initial=>initial.map((n,i)=>round(n+delta[i],4))
            setValue(l,'position',frame,shifted([cam.x,cam.y,cam.z]),s.auto)
            if(!pull&&scene.poi&&!cam.target)setValue(l,'poi',frame,shifted([cam.poiX,cam.poiY,cam.poiZ]),s.auto)
          }
          else if(scene.poi){
            const target=pos(inverse(scene.parentMatrix(cam)),...scene.poi)
            const x=cam.x-target[0],y=cam.y-target[1],z=cam.z-target[2],dist=Math.max(1,Math.hypot(x,y,z))
            const angle=Math.atan2(x,-z)+dx*.005,tilt=clamp(Math.asin(y/dist)-dy*.005,-1.55,1.55)
            const offset=[Math.sin(angle)*Math.cos(tilt),Math.sin(tilt),-Math.cos(angle)*Math.cos(tilt)]
            setValue(l,'position',frame,target.map((v,i)=>round(v+offset[i]*dist,4)),s.auto)
          }else{setValue(l,'ry',frame,round(cam.ry+dx*.1),s.auto);setValue(l,'rx',frame,round(cam.rx-dy*.1),s.auto)}
        },'orbit')
      },null,'move')
      return
    }
    const rect=canvas.current.getBoundingClientRect(),x=(ev.clientX-rect.left)/scale,y=(ev.clientY-rect.top)/scale
    if(s.tool==='focusPick'){
      const camera=scene.camera
      if(!camera||camera.id!==s.selected||camera.locked){patch({tool:'select'});toast('请选中当前生效的摄像机');return}
      const picked=pickScene(scene,x,y,scale,geometry,{focus:true})
      if(picked){
        const {obj,depth}=picked
        update(target=>{target.focusLock=false;setValue(target,'focus',frame,round(depth,3),s.auto)},'',{tool:'select'})
        toast('已对焦 '+obj.name+'，距离 '+round(depth,1)+' px')
        return
      }
      toast('请点击画面内的 3D 图层，按 Esc 退出取焦');return
    }
    const hit=pickScene(scene,x,y,scale,geometry,{currentNull:current?.type==='null'&&s.showHandles?current:null})?.obj
    if(!hit){if(!ev.ctrlKey&&!ev.metaKey)select(null);return}
    if(ev.ctrlKey||ev.metaKey){selectLayer(hit.id,ev);return}
    const peers=focusForDrag(hit.id,{showHandles:true})
    const translateGroup=startPositionDrag(hit.id,scene,'canvas')
    let moved=false
    const {zoom}=scene.info(hit)
    const space=mul(hit.three?scene.view:scene.flat,scene.parentMatrix(hit))
    const [u,v]=localFromScreen(space,p,zoom,x,y,hit.three?hit.z:0)
    const rawHit=p.layers.find(a=>a.id===hit.id)||hit
    const baseX=value(rawHit,'x',frame),baseY=value(rawHit,'y',frame)
    drag(ev,(dx,dy,ev)=>{
      if(!moved&&Math.hypot(dx,dy)<2)return
      moved=true
      const [xx,yy]=localFromScreen(space,p,zoom,x+dx/scale,y+dy/scale,hit.three?hit.z:0)
      let nx=baseX+xx-u,ny=baseY+yy-v
      if(ev.shiftKey){if(Math.abs(dx)>Math.abs(dy))ny=baseY;else nx=baseX}
      if(!ev.altKey&&s.snap){
        if(Math.abs(nx-p.width/2)*scale<4)nx=p.width/2
        if(Math.abs(ny-p.height/2)*scale<4)ny=p.height/2
      }
      translateGroup([nx-baseX,ny-baseY,0])
    },e=>{if(peers&&!moved&&e.type==='pointerup'&&get().selected===hit.id)select(hit.id)},'move',peers)
  }
  const zoom=d=>patch({zoom:clamp(s.zoom*d,.15,8)})
  const placing=s.tool==='placeShape'
  const masking=maskActive(s)&&s.view==='camera'&&canMask(current)
  const viewLayout=s.viewLayout||'1'
  const slotCount=viewLayout==='4'?4:viewLayout==='1'?1:2
  const slotViews=viewLayout==='1'?[s.view||'camera']:(s.views||['camera','custom1','front','right']).slice(0,slotCount)
  const metrics=gridMetrics(s,box),paneBox=metrics.pane(slotViews.indexOf('camera'))
  const camFit=Math.min((paneBox[0]-36)/p.width,(paneBox[1]-36)/p.height)
  const camScale=Math.max(.005,camFit*s.zoom)
  const camW=Math.max(1,Math.round(camScale*p.width)),camH=Math.max(1,Math.round(camScale*p.height))
  const viewOpts=[['camera',scene.camera?.name||'默认摄像机',!!scene.camera?.name],...Object.entries(viewNames)]
  const layoutOpts={'1':'1 视图','2h':'2 视图 · 左右','2v':'2 视图 · 上下','4':'4 视图'}
  const cameraSlotIdx=slotViews.indexOf('camera')
  const camVisible=viewLayout==='1'?s.view==='camera':cameraSlotIdx>=0
  const renderCameraSurface=(activeScale,activeW,activeH)=><div className={'surface'+(s.checker?' checker':'')} style={{width:activeW,height:activeH,transform:'translate('+s.pan[0]+'px,'+s.pan[1]+'px)'}}>
    <CameraSurface key={preview.key} canvas={canvas} label={tr('合成预览')}/>
    <i aria-hidden="true" className="canvasCorner nw"/><i aria-hidden="true" className="canvasCorner ne"/>
    <i aria-hidden="true" className="canvasCorner sw"/><i aria-hidden="true" className="canvasCorner se"/>
    {editor&&<textarea ref={textArea} className="stageTextEdit" aria-label="画面文字编辑" wrap="off" spellCheck={false} value={editor.raw.text} style={editor.style}
      onChange={e=>editText(e.target.value)} onPointerDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}
      onKeyDown={e=>{
        e.stopPropagation()
        if(e.nativeEvent.isComposing||e.keyCode===229)return
        if(e.key==='Escape'){e.preventDefault();cancelTextEdit()}
        else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();commitTextEdit()}
      }} onBlur={commitTextEdit}/>}
    {camVisible&&s.guide&&<div className="guide"><div/><div/></div>}
    {camVisible&&s.review?<ReviewOverlay s={s}/>:camVisible&&s.tool==='puppet'&&canPuppet(current)?
      !playing&&!current.locked&&live(current,frame)&&<PuppetOverlay {...{s,scene,scale:activeScale}} l={current}/>:camVisible&&placing?<ShapeDraft p={p} kind={s.placeKind}/>:<>
    {camVisible&&!masking&&s.showHandles&&!playing&&!s.working&&s.guides.grid==='all'&&<GroundGrid3D {...{s,scene,scale:activeScale}}/>}
    {camVisible&&!masking&&s.showHandles&&!playing&&!s.working&&<LightMarkers {...{s,scene,scale:activeScale}}/>}
    {camVisible&&!masking&&s.layerIds.length>1&&<PeerBounds {...{scene,s,scale:activeScale,geometry}}/>}
    {camVisible&&(masking?!playing&&!current.locked&&live(current,frame)&&<MaskOverlay key={current.id+s.tool} s={s} l={current} scene={scene} scale={activeScale}/>:<Overlay scene={scene} l={current} s={s} scale={activeScale} handle={resize} geometry={geometry}/>)}
    {camVisible&&!masking&&<Gizmo {...{s,scene,scale:activeScale}} l={current}/>}
    {camVisible&&!masking&&<MotionPath {...{s,scene,scale:activeScale}} l={current}/>}
    </>}
  </div>

  return <main className={'panel stage'+(masking?' masking':'')}>
    {placing?<ShapeBar s={s}/>:s.railEdit&&current?.rail?<RailBar l={current} s={s}/>:<div className="stageHead">
      <div className="toolVeil">
        <Button tip="选择与移动 (V)" icon={MousePointer2} active={s.tool==='select'} onClick={()=>patch({tool:'select',pathView:false,showHandles:true,handlesHidden:false})}/>
        <Button tip="平移画布 (H) · 也可按住中键" icon={Hand} active={s.tool==='hand'} onClick={()=>patch({tool:'hand'})}/>
        <Button tip="运镜 (C) · 拖动转向，Shift 推拉，Alt 平移" icon={Orbit} active={s.tool==='orbit'} onClick={()=>patch({tool:'orbit',view:'camera'})}/>
        <MaskButton s={s}/>
      </div>
      <i className="sep"/>
      <Drop tip="视图" className="cameraDrop" options={viewOpts} value={s.view} onChange={view=>viewLayout==='1'?patch({view}):setSlotView(s.activeSlot||0,view)}/>
      <Drop tip="视图布局" className="layoutDrop" options={layoutOpts} value={viewLayout} onChange={setViewLayout}/>
      <ViewPlans s={s}/>
      {current?.three&&<Drop tip="拖柄模式 (W)" className="gizmoMode" value={s.gizmoMode==='scale'&&(current.type==='camera'||current.type==='light'||s.view==='top')?'all':s.gizmoMode||'all'} options={{all:'综合',move:'移动',rotate:'旋转',...(current.type==='camera'||current.type==='light'||s.view==='top'?{}:{scale:'缩放'})}} onChange={gizmoMode=>patch({gizmoMode,tool:'select',showHandles:true,pathView:false})}/>}
      <Button tip={s.gizmoSpace==='global'?'拖柄朝向：全局（点击切换为局部）':'拖柄朝向：局部（点击切换为全局）'} className="gizmoSpaceBtn" active={s.gizmoSpace==='global'} onClick={()=>toggleGizmoSpace()}>{s.gizmoSpace==='global'?'全局':'局部'}</Button>
      <div className="spacer"/>
      <Button tip="3D 俯视图" icon={Axis3d} active={s.view==='top'} onClick={()=>{const next=s.view==='top'?'camera':'top';viewLayout==='1'?patch({view:next}):setSlotView(s.activeSlot||0,next)}}/>
      <ViewControls s={s}/>
      <Button tip="安全框与三分线" icon={Frame} active={s.guide} onClick={()=>patch({guide:!s.guide})}/>
      <Button tip="透明背景" icon={Grid2X2} active={s.checker} onClick={()=>patch({checker:!s.checker})}/>
      <Button tip="专注预览 (反引号)" icon={Maximize} active={s.focus} onClick={()=>patch({focus:!s.focus})}/>
    </div>}
    {masking&&<MaskBar s={s}/>}
    <div className={'viewport '+s.tool+(viewLayout!=='1'?' multiView':'')} ref={holder} onPointerDown={e=>{if(viewLayout==='1'||e.target.closest('.cameraPane'))start(e)}}
      onDoubleClick={e=>{
        if(e.target.closest('button,textarea,input,select'))return
        const text=textHit(e)
        if(text){beginTextEdit(text);return}
        if(current?.type==='model'&&s.tool==='select'&&e.target.closest('.surface')){enterModels();return}
        if(current?.type==='comp'&&s.tool==='select'&&e.target.closest('.surface'))enterComp(current.id)
      }}
      onContextMenu={e=>{
        if(placing){e.preventDefault();cancelShape();return}
        if(!e.target.closest('.surface')||s.tool!=='select'||maskActive(s)||textEdit||s.working||s.loading)return
        const r=canvas.current.getBoundingClientRect()
        const hit=pickScene(interaction().scene,(e.clientX-r.left)/camScale,(e.clientY-r.top)/camScale,camScale,geometry)?.obj
        if(hit&&['image','video','comp'].includes(hit.type))openLayerMenu(e,hit)
      }}
      onWheel={e=>{if((viewLayout==='1'&&s.view==='camera')||e.target.closest('.cameraPane'))zoom(e.deltaY<0?1.15:1/1.15)}}
      onDragOver={e=>{e.preventDefault();if(e.dataTransfer.types.includes('fx'))e.dataTransfer.dropEffect='copy'}}
      onDrop={e=>{
        const fx=e.dataTransfer.getData('fx')
        if(fx){
          const {scene,frame}=interaction()
          e.preventDefault();e.stopPropagation()
          const rect=canvas.current.getBoundingClientRect(),x=(e.clientX-rect.left)/camScale,y=(e.clientY-rect.top)/camScale
          const hit=pickScene(scene,x,y,camScale,geometry)?.obj
          if(hit)applyEffectTo(hit.id,fx)
          else{
            const cur=selected(s)
            if(cur&&!cur.locked&&(visual(cur)||cur.type==='adjust')&&live(cur,frame))applyEffectTo(cur.id,fx)
            else toast('请把特效拖到画面中的图层上')
          }
          return
        }
        if(dropReplacement(e)||dropShelf(e))return
        const key=e.dataTransfer.getData('comp');if(key)return addComp(key)
        const a=p.assets.find(a=>a.id===e.dataTransfer.getData('asset'));if(a)addMedia(a)
      }}>
      {viewLayout==='1'?<>
        {renderCameraSurface(scale,w,h)}
        {s.view!=='camera'&&<InspectionView s={s} scene={scene} box={box} mode={s.view}/>}
      </>:<div style={metrics.style} className={'viewportGrid layout-'+viewLayout+(s.maxPane?' zoomedPane':'')+(s.guides.activeOnly?' activeGizmoOnly':'')}>
        {cameraSlotIdx<0&&<div style={{display:'none'}}>{renderCameraSurface(camScale,camW,camH)}</div>}
        {slotViews.map((mode,idx)=>{
          const isActive=(s.activeSlot||0)===idx
          const isCamPane=mode==='camera'&&idx===cameraSlotIdx
          return <div key={idx} className={'viewPane'+(isActive?' activePane':'')+(isCamPane?' cameraPane':'')} onPointerDownCapture={()=>{if(!isActive)patch({activeSlot:idx,view:mode})}}>
            <div className="paneHud" onPointerDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}>
              <span className="vpNum" aria-hidden="true">{String(idx+1).padStart(2,'0')}</span>
              <Drop tip={'视口 '+(idx+1)+' 视图'} options={viewOpts} value={mode} onChange={v=>setSlotView(idx,v)}/>
              <PaneToggle index={idx} s={s}/>
            </div>
            {isCamPane?renderCameraSurface(camScale,camW,camH)
              :<InspectionView s={s} scene={scene} box={metrics.pane(idx)} mode={mode} hidden={s.maxPane&&!isActive}/>}
          </div>
        })}
        <PaneDividers s={s} metrics={metrics} box={box}/>
      </div>}
      {s.tool==='focusPick'&&<span className="pickFocusPrompt">点击 3D 图层设置焦平面　Esc 退出</span>}
      {preview.alert?preview.alert:s.loading?<span className="loading" role="status" aria-atomic="true">{p.assets.length&&!s.readingProject?'正在读取素材　'+((s.loadingIndex||0)+1)+' / '+p.assets.length:'读取工程…'}</span>:!placing&&!p.layers.length&&<div className="emptyStage" onPointerDown={e=>e.stopPropagation()}>
        <button type="button" className="slateName" title="编辑合成设置" aria-label="编辑合成名称与规格" onClick={()=>modal('comp')}>
          <span className="slateRail" aria-hidden="true">
            <svg viewBox="0 0 120 12" width="120" height="12">
              {Array.from({length:6},(_,i)=><path key={i} fill="currentColor" d={'M'+(i*20+8)+' 0h11l-8 12H'+(i*20)+'Z'}/>)}
            </svg>
            <i/>
            <span>{p.frames} 帧</span>
          </span>
          <strong translate="no">{p.title}</strong>
          <span className="slateData"><span>{p.width} × {p.height}</span><span>{p.fps} fps</span><span>{timecode(p.frames,p.fps)}</span></span>
        </button>
        <div className="flex"><Button kind="soft" icon={Import} tip="导入素材 (Ctrl+I)" size={14} onClick={()=>importFiles()}>导入素材</Button><Button kind="soft" icon={Type} tip="添加文字" size={14} onClick={()=>addLayer('text')}>添加文字</Button><Button kind="soft" icon={Box} tip="添加基础 3D 模型" size={14} onClick={()=>addLayer('model',{modelKind:'cube',name:tr('立方体')})}>新建模型</Button></div>
      </div>}
      {(s.priming||s.ramBuilding)&&<PreviewProgress s={s}/>}
    </div>
    <PreviewTransport camScale={camScale}/>
  </main>
})

// Keep the playback and cache readouts on the committed revision during
// numeric drags. The provisional picture has its own marker on the ruler.
const PreviewTransport=React.memo(function PreviewTransport({camScale}){
  const s=useStudio('stage'),{playing}=s
  const fit=()=>patch({zoom:1,pan:[0,0]})
  const live=directMonitor(s),canLive=supportsDirect(s)
  const size=s.nativeLive&&(s.review||s.ramBuilding)?s.review?.previewScale??1:s.quality
  const quality=<><option value="1">全</option><option value="0.5">1/2</option><option value="0.25">1/4</option></>
  const setSize=v=>{
    if(v==='live')return setNativeLive(true)
    if(live)return setNativeLive(false,+v)
    if(s.review&&s.nativeLive){
      pause();patch({review:{...s.review,previewScale:+v}})
    }else patch({quality:+v})
  }
  return (
    <div className="transport reviewTransport">
      <div className="flex tight"><Button icon={Maximize} tip="适合窗口" size={13} onClick={fit}>{round(camScale*100,0)}%</Button><label className={'drop '+(live?'nativeSize':'fitSize')} title="预览精度">
        <select aria-label="预览精度" value={live?'live':size} disabled={s.ramBuilding} onChange={e=>{setSize(e.target.value);e.target.blur()}}>
          {canLive?<><option value="live">直放</option><optgroup label={tr('缓存')}>{quality}</optgroup></>:quality}
        </select><ChevronDown size={12}/>
      </label><Button icon={Zap} size={13} disabled={live} active={s.adaptive&&!live} tip="自适应拖动预览 · 拖动时自动快速响应，停手即恢复全清" onClick={()=>patch({adaptive:!s.adaptive})}/></div>
      <div className="flex tight playback">
        <Button icon={SkipBack} size={15} tip="工作区起点 (Home)" onClick={()=>seek(transportBounds(s)[0])}/>
        <Button icon={StepBack} tip="上一帧 (←)" onClick={()=>seek(get().frame-1)}/>
        <Button icon={playing?Pause:Play} size={17} tip={playing?'暂停 (空格)':'播放 (空格)'} className={'play'+(s.priming?' isPriming':'')} onClick={play}/>
        <Button icon={StepForward} tip="下一帧 (→)" onClick={()=>seek(get().frame+1)}/>
        <Button icon={SkipForward} size={15} tip="工作区终点 (End)" onClick={()=>seek(transportBounds(s)[1]-1)}/>
      </div>
      <ReviewControls s={s}/>
      <div className="flex tight right"><Button size={12} active={s.ramBuilding} className="ramBtn" tip="RAM 预渲染工作区缓存 (0)" onClick={()=>ramPreview()}>RAM</Button><Button icon={Repeat2} active={s.loop} disabled={!!s.review} tip={s.review?'回看时循环当前段':'循环预览'} onClick={()=>patch({loop:!s.loop})}/><Button icon={s.mute?VolumeX:Volume2} tip="预览静音" active={s.mute} onClick={()=>patch({mute:!s.mute})}/><Button icon={Camera} tip="导出当前帧" onClick={()=>modal('export',{format:'png'})}/></div>
    </div>
  )
})
