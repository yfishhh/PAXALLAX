import React,{useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Orbit,MousePointer2,PaintBucket,Brush,Eraser,Pipette,BoxSelect,Focus,Grid3X3,Waypoints,Box,Hand,Redo2,Sun,ChevronDown,FileWarning} from 'lucide-react'
import {Button,Drop,drag} from './ui.jsx'
import {modelTip,modelLabel,viewKeys} from './model-keymap.mjs'
import {useModelKeys} from './model-keys.jsx'
import {ModelShortcutButton} from './model-shortcuts.jsx'
import {pos,clamp,mul,lookAt,ident,inverse,rad,round} from './math.mjs'
import {empty,id,layer,live,sceneAt} from './project.mjs'
import {usePreviewEngine} from './preview-engine.jsx'
import {get,update,toast,importFiles,importTexture,patch} from './state.mjs'
import {faceIds,pickMesh,coplanar,vertex} from './mesh-pick.mjs'
import {PoseOverlay,PoseToolbar} from './pose-overlay.jsx'
import {sceneItem} from './presentation-layers.mjs'
import {ImpactGuide,FractureToolbar,placeImpact} from './fracture-panel.jsx'
import {editLimit} from './model-geometry.mjs'
import {paintLimit} from './mesh-paint.mjs'

export const viewDefaults={yaw:-30,pitch:19,zoom:1,x:0,y:0}
const angles={斜视:[-30,19],正面:[0,0],右侧:[90,0],左侧:[-90,0],背面:[180,0],顶部:[0,89.99],底部:[0,-89.99]}
export const toolList=[
  ['orbit','环绕',Orbit,'O'],['pan','平移',Hand,'H'],['point','顶点',Waypoints,'V'],['face','选面',BoxSelect,'F'],
  ['brush','笔刷',Brush,'B'],['fill','填充',PaintBucket,'G'],['erase','橡皮',Eraser,'X'],['sample','吸色',Pipette,'I']
]
const presetViews={studio:'棚拍光',scene:'合成灯光',day:'柔和日光',rim:'轮廓光'}
const renderViews={material:'材质',wire:'线框',clay:'素模',base:'原色'}
const fresh={x:0,y:0,z:0,rx:0,ry:0,rz:0,scale:100,scaleX:100,scaleY:100,ax:0,ay:0,stretch:100,hidden:false,k:{},expr:{},start:0,origin:0,end:300,parent:'',physics:'off',reactive:'none',motionBlur:false}
function studioScene(original,obj,box,orbit,lighting,transient,posing){
  const [w,h]=box,p={...empty(),width:w,height:h}
  const span=Math.max(1,obj.w,obj.h,obj.d||0)
  const target={...obj,...fresh,origin:-(obj.rigSeconds||0)*p.fps,bind:ident(),opacity:100,three:true,fx:[],masks:[],mask:'none',matteSource:'',blend:'normal'}
  if(transient&&transient.id===obj.id){
    const {part,stroke}=transient
    target.paint={...obj.paint,[part]:[...(obj.paint?.[part]||[]),stroke]}
  }
  const {yaw,pitch,zoom,x,y}=orbit
  const focal=48,units=span*(posing?1.36:1.84)/(Math.min(w,h)*zoom)
  const r=units*w*focal/36
  const eye=[Math.sin(yaw*rad)*Math.cos(pitch*rad)*r,-Math.sin(pitch*rad)*r,-Math.cos(yaw*rad)*Math.cos(pitch*rad)*r]
  const axis=lookAt(eye,[0,0,0])
  const aim=pos(axis,-x*units,-y*units,0,0)
  const cam=layer(p,'camera',0,{id:'_studioCam',nodeMode:'two',focal,x:eye[0]+aim[0],y:eye[1]+aim[1],z:eye[2]+aim[2],poiX:aim[0],poiY:aim[1],poiZ:aim[2]})
  const lamp=(name,x,y,z,level,tone,type='area',extra={})=>layer(p,'light',0,{
    id:'_rig_'+name,x:x*span,y:y*span,z:z*span,intensity:level,lightColor:tone,lightTarget:obj.id,lightType:type,
    shadows:false,lightRadius:span*4.5,areaWidth:span*1.35,areaHeight:span*.84,shininess:28,highlight:61,ambientFill:0,...extra
  })
  let rig=[]
  if(lighting==='studio')rig=[lamp('key',-1,-1.1,-1.3,75,'#fff8ef'),lamp('fill',1.32,-.24,-.5,32,'#e1eafa'),lamp('rim',.26,-.78,1.18,95,'#f2f5ff'),lamp('ambient',0,0,0,10,'#eff1ff','ambient')]
  else if(lighting==='day')rig=[lamp('soft',-.7,-1.4,-.85,78,'#ffedd6','parallel'),lamp('sky',0,0,0,38,'#d9e7ff','ambient')]
  else if(lighting==='rim')rig=[lamp('warm',-1,-.25,.28,105,'#ffd7bf'),lamp('cool',1,-.1,.3,110,'#adcaff'),lamp('wash',0,-.7,-2.5,26,'#ffffff')]
  else if(lighting==='scene'){
    const inv=inverse(original.world(obj.id))
    for(const src of (original.candidates||original.layers).filter(l=>l.type==='light'&&live(l,original.f))){
      const bind=mul(inv,original.world(src.id))
      let lightTarget=src.lightTarget
      if(lightTarget&&lightTarget!==obj.id&&sceneItem(original,lightTarget)){
        const id='_aim_'+src.id
        rig.push(layer(p,'null',0,{...fresh,id,bind:mul(inv,original.world(lightTarget))}))
        lightTarget=id
      }
      const scale=Math.max(.0001,Math.hypot(bind[0],bind[1],bind[2]))
      rig.push({...src,...fresh,bind,lightTarget,lightRadius:src.lightRadius*scale,areaWidth:src.areaWidth*scale,areaHeight:src.areaHeight*scale})
    }
  }
  p.layers=[cam,...rig,target]
  const scene=sceneAt(p,0)
  return {p,info:scene.info(target),scene,span,units}
}
export function Floor({preview,box,level,center=[0,0,0]}){
  const [w,h]=box,{scene,span}=preview,lines=[]
  const project=pt=>[w/2+pt[0]*scene.focal/pt[2],h/2+pt[1]*scene.focal/pt[2]]
  function line(a,b,axis){
    let A=pos(scene.view,...a),B=pos(scene.view,...b)
    if(A[2]<1&&B[2]<1)return
    const cut=(x,y)=>x.map((v,i)=>v+(y[i]-v)*(1-x[2])/(y[2]-x[2]))
    if(A[2]<1)A=cut(A,B)
    if(B[2]<1)B=cut(B,A)
    const [x1,y1]=project(A),[x2,y2]=project(B)
    lines.push(<line key={lines.length} {...{x1,y1,x2,y2}} opacity={axis?.32:.105} />)
  }
  const d=span*.145,t=d*18
  for(let i=-18;i<=18;i++){
    const [x,,z]=center
    line([x-t,level,z+d*i],[x+t,level,z+d*i],!i)
    line([x+i*d,level,z-t],[x+i*d,level,z+t],!i)
  }
  return <svg className="meshGrid" viewBox={'0 0 '+w+' '+h} stroke="#adadad" strokeWidth=".9" aria-hidden="true">{lines}</svg>
}
export function Compass({scene,change}){
  const axes=[['X','#fe7c6b','右侧','左侧'],['Y','#ffd16d','顶部','底部'],['Z','#70b5fc','背面','正面']]
  const labels=[]
  for(let i=0;i<3;i++)for(const s of [-1,1]){
    const [name,col,plus,minus]=axes[i]
    const [x,y,z]=pos(scene.view,i===0?s:0,i===1?-s:0,i===2?s:0,0)
    labels.push({x:x*29+43,y:y*29+43,z,s,col,label:s>0?name:'',view:s>0?plus:minus})
  }
  labels.sort((a,b)=>b.z-a.z)
  return <svg className="meshCompass" viewBox="0 0 86 86">
    {labels.map(({x,y,col,s,view,label})=><g key={view} onClick={()=>change(view)}>
      <title>{view}</title><line x1={43} y1={43} x2={x} y2={y} stroke={col} strokeWidth={s===1?1.5:1} opacity={s===1?.94:.4}/>
      <circle cx={x} cy={y} r={s===1?9:4} fill={s===1?col:'#232327'} stroke={col}/>
      <text x={x} y={y+.8} textAnchor="middle" dominantBaseline="middle">{label}</text>
    </g>)}
  </svg>
}
function Selection({data,chosen,tool,box,info}){
  const part=data?.model.parts[chosen?.part]
  if(!part||!['point','face','fill'].includes(tool)||chosen.face*3>=part.indices.length)return null
  const point=v=>info.project(...vertex(part,v,data.scale))
  const ids=faceIds(part,chosen.face)
  const draw=(i,k)=>{
    const [x,y,z]=point(i)
    if(z<1)return null
    return <circle key={k} cx={x} cy={y} r={i===chosen.vertex?5.5:3.2} fill={i===chosen.vertex?'#ffd580':'white'} stroke="black" strokeWidth="1.5"/>
  }
  return <svg className="meshSelection" viewBox={'0 0 '+box.join(' ')}>
    {(chosen.faces||[chosen.face]).slice(0,2200).map(f=>{
      if(f*3>=part.indices.length)return null
      const pts=faceIds(part,f).map(point)
      if(pts.some(pt=>pt[2]<.5))return null
      return <polygon key={f} points={pts.map(q=>q.slice(0,2).join(',')).join(' ')} fill="rgba(255,200,119,.24)" stroke="#ffe0a1" strokeWidth={1.1}/>
    })}
    {tool==='point'&&ids.map(draw)}
  </svg>
}
export function StudioViewport({s,l,original,obj,data,chosen,choose,tool,pickTool,brush,setBrush,paint,changePart,scope,orbit,setOrbit,movePoint,extrude,pose,fracture}){
  const [showBones,setBones]=useState(true)
  const canvas=useRef(),boxRef=useRef(),cursor=useRef(),pending=useRef(null)
  const [box,setBox]=useState([900,640]),[lighting,setLight]=useState('studio'),[grid,setGrid]=useState(true),[mode,setMode]=useState('material')
  const [revision,refresh]=useState(0)
  const preview=usePreviewEngine(canvas)
  const active=useMemo(()=>studioScene(original,obj,box,orbit,lighting,pending.current,!!pose),[original,obj,box,orbit,lighting,revision,!!pose])
  const {p,info,scene,span,units}=active
  const materialPaint=['brush','erase','fill','sample'].includes(tool)
  useLayoutEffect(()=>{if(materialPaint&&['clay','wire'].includes(mode))setMode('material')},[materialPaint,tool])
  const [w,h]=box
  const lastSolid=useRef('material')
  const changeMode=v=>{
    if(v==='wire'&&data?.model.parts.some(p=>p.indices.length/3>editLimit))return toast('线框显示支持每部件最多 18 万面')
    if(materialPaint&&['clay','wire'].includes(v))pickTool('orbit')
    if(v!=='wire')lastSolid.current=v
    setMode(v)
  }
  const fromView=name=>{
    const [yaw,pitch]=angles[name]||angles.斜视
    setOrbit(v=>({...v,yaw,pitch,x:0,y:0}))
  }
  useModelKeys({
    ...viewKeys(fromView),reset:()=>setOrbit(viewDefaults),grid:()=>setGrid(v=>!v),
    showBones:()=>setBones(v=>!v),
    wire:()=>changeMode(mode==='wire'?lastSolid.current:'wire'),
    cycleView:()=>{const list=Object.keys(renderViews);changeMode(list[(list.indexOf(mode)+1)%list.length])}
  })
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect
      setBox([Math.max(64,Math.round(width)),Math.max(64,Math.round(height))])
    })
    observer.observe(boxRef.current)
    return ()=>observer.disconnect()
  },[])
  useLayoutEffect(()=>{
    const engine=preview.engine.current
    if(!engine||!data||preview.lost)return
    if(!pending.current)engine.primitives.set(l.id,data)
    const dpr=s.playing?1:Math.max(1.5,Math.min(2,window.devicePixelRatio||1))
    const k=Math.min(dpr,2400/Math.max(w,h))
    try{
      engine.render(p,0,{transparent:true,width:Math.round(w*k),height:Math.round(h*k),meshView:mode})
      preview.success()
    }catch(e){preview.failed(e)}
  },[active,data,mode,preview.version,preview.lost])
  function hit(e){
    const r=canvas.current.getBoundingClientRect()
    return pickMesh(data,p,info,(e.clientX-r.left)*w/r.width,(e.clientY-r.top)*h/r.height)
  }
  function sample(e){
    const el=canvas.current,r=el.getBoundingClientRect(),a=document.createElement('canvas')
    a.width=a.height=1
    const g=a.getContext('2d')
    g.drawImage(el,(e.clientX-r.x)*el.width/r.width,(e.clientY-r.y)*el.height/r.height,1,1,0,0,1,1)
    const rgba=g.getImageData(0,0,1,1).data
    if(!rgba[3])return
    const color='#'+[...rgba.slice(0,3)].map(x=>x.toString(16).padStart(2,'0')).join('')
    setBrush(v=>({...v,color}));pickTool('brush')
  }
  function cursorAt(e){
    const el=cursor.current
    if(!el||!['brush','erase'].includes(tool))return
    const r=canvas.current.getBoundingClientRect()
    const pt=hit(e)
    if(!pt){el.hidden=true;return}
    const radius=brush.size*.005*span*info.zoom/pt.depth
    el.hidden=false
    el.style.cssText='width:'+2*radius+'px;height:'+2*radius+'px;left:'+(e.clientX-r.left)+'px;top:'+(e.clientY-r.top)+'px;border-color:'+(tool==='erase'?'#fff':brush.color)
  }
  function hover(e){if(cursor.current)cursorAt(e)}
  function down(e){
    if(!data||![0,1].includes(e.button)||e.target.closest('button,.meshCompass,.errorStage'))return
    const pan=e.button===1||e.shiftKey||tool==='pan'
    if(pan||tool==='orbit'||e.altKey){
      drag(e,(dx,dy)=>setOrbit(pan?{...orbit,x:orbit.x+dx,y:orbit.y+dy}:{...orbit,yaw:orbit.yaw-dx*.46,pitch:clamp(orbit.pitch+dy*.36,-89.99,89.99)}),null,'grabbing',true)
      return
    }
    if(l.locked)return toast('此模型已锁定，请先解锁')
    const pt=hit(e)
    if(tool==='impact'){
      if(!pt)return toast('请在模型表面拾取冲击点')
      placeImpact(pt.local);pickTool('orbit');return
    }
    if(!pt){choose(null);return}
    const part=data.model.parts[pt.part],count=part.indices.length/3
    if(tool==='sample')return sample(e)
    if(tool==='point'||tool==='face'){
      if(count>editLimit)return toast('此部件超过 18 万面，请先简化网格')
      pt.faces=tool==='face'&&!e.ctrlKey?coplanar(part,pt.face):[pt.face]
      choose(pt)
      if(data.model.parts.length>1)changePart(pt.part)
      if(tool==='point'){
        const start=pos(inverse(info.mat),0,0,0),scale=pt.depth/info.zoom
        let delta
        drag(e,(dx,dy,ev)=>{
          if(Math.hypot(dx,dy)<3)return
          delta=pos(inverse(info.mat),dx*scale,dy*scale,0,0).map(x=>round(x,2))
          movePoint(pt,delta,true)
        },()=>{if(delta)movePoint(pt,delta,false)},'move',true)
      }
      return
    }
    if(count>paintLimit)return toast('绘制支持每部件最多 65,536 个三角面。请减少细分或改用贴图')
    if(tool==='fill'){
      const faces=e.ctrlKey?[pt.face]:coplanar(part,pt.face)
      choose({...pt,faces});paint(pt.part,{id:id(),type:'fill',color:brush.color,opacity:brush.opacity,faces});return
    }
    const stroke={id:id(),type:tool,color:brush.color,opacity:brush.opacity,hardness:brush.hardness,radius:brush.size*.005,points:[]}
    let prev=null,raf=0
    const add=ev=>{
      const next=hit(ev)
      if(next?.part===pt.part)stroke.points.push([next.face,round(next.u,6),round(next.v,6)])
    }
    function point(ev){
      cursorAt(ev)
      if(prev){
        const dist=Math.hypot(ev.clientX-prev.clientX,ev.clientY-prev.clientY)
        const step=Math.max(.8,span*stroke.radius*.35*info.zoom/pt.depth)
        const steps=Math.min(128,Math.ceil(dist/step))
        for(let j=1;j<steps;j++)add({clientX:prev.clientX+(ev.clientX-prev.clientX)*j/steps,clientY:prev.clientY+(ev.clientY-prev.clientY)*j/steps})
      }
      add(ev);prev={clientX:ev.clientX,clientY:ev.clientY}
      if(!raf)raf=requestAnimationFrame(()=>{raf=0;refresh(v=>v+1)})
    }
    pending.current={stroke,id:l.id,part:pt.part}
    point(e)
    drag(e,(_,__,ev)=>point(ev),()=>{
      cancelAnimationFrame(raf)
      pending.current=null
      if(stroke.points.length&&get().selected===l.id)paint(pt.part,stroke)
      refresh(v=>v+1)
    },'crosshair')
  }
  const known=Object.keys(angles).find(k=>angles[k][0]===orbit.yaw&&angles[k][1]===orbit.pitch)
  const brief=id=>modelLabel(id)||'—'
  const instructions=({impact:'点击模型定位冲击点 · Alt 拖动环绕',face:'单击选面 · Ctrl 单选三角面 · '+brief('extrude')+' 挤出',point:'在顶点附近按住拖动 · 右侧输入精确位移',brush:'左键绘制 · '+brief('smaller')+' '+brief('larger')+' 调整画笔 · Alt 拖动环绕',fill:'单击填充相连平面 · Ctrl 只填单个三角面',sample:'点击模型取样当前显示颜色',erase:'左键擦除 · '+brief('smaller')+' '+brief('larger')+' 改变笔径',orbit:'拖动环绕 · Shift 拖动平移 · 滚轮缩放',pan:'拖动平移 · 滚轮缩放 · '+brief('reset')+' 复位'})[tool]
  function fit(){
    if(!data)return
    const {min,max}=data.bounds
    const r=Math.hypot(...max.map((v,i)=>Math.max(Math.abs(v),Math.abs(min[i]))))
    setOrbit({...orbit,x:0,y:0,zoom:clamp(.76*span/Math.max(1,r),.12,2)})
  }
  return <section className="meshView">
    <div className="meshViewHead">
      <Drop tip="建模视角" options={[...Object.keys(angles),...(!known?['自由']:[])]} value={known||'自由'} onChange={fromView}/>
      <Drop tip="建模光照" options={presetViews} value={lighting} onChange={setLight}/>
      <Drop tip="显示模式" options={renderViews} value={mode} onChange={changeMode}/>
      <span className="spacer"/>
      <Button icon={Grid3X3} tip="地面网格" title={modelTip('grid')} active={grid} onClick={()=>setGrid(v=>!v)}/>
      <Button icon={Focus} tip={modelTip('reset')} onClick={()=>setOrbit(viewDefaults)}/>
    </div>
    <div className={'meshCanvas tool-'+tool} ref={boxRef} onPointerDown={down} onPointerMove={hover} onPointerLeave={()=>{if(cursor.current)cursor.current.hidden=true}} onDoubleClick={e=>{if(tool==='orbit'&&e.target===canvas.current)setOrbit(viewDefaults)}} onWheel={e=>setOrbit({...orbit,zoom:clamp(orbit.zoom*Math.exp(-e.deltaY*.0014),.12,22)})}
      onDragOver={e=>e.preventDefault()} onDrop={e=>{
        if(!e.dataTransfer.files.length)return
        e.preventDefault();e.stopPropagation()
        if(/\.(glb|gltf|obj|fbx)$/i.test(e.dataTransfer.files[0].name))importFiles(e.dataTransfer.files,null,{modelsOnly:true})
        else if(!l.locked)importTexture(l.id,'textureAsset',scope==='all'?null:+scope,e.dataTransfer.files)
      }}>
      {grid&&<Floor preview={active} box={box} level={data?.pose?obj.h/2:(data?.intact||data)?.bounds.max[1]??0}/>}
      <canvas ref={canvas} key={preview.key} id="modelViewport" aria-label="三维建模视口" tabIndex={0}/>
      {fracture&&l.breakOn&&l.breakMode==='local'&&!s.playing&&<ImpactGuide {...{obj,info,box,data}}/>}
      {pose&&showBones&&<PoseOverlay {...{data,info,box,s,l}} index={pose.index}/>}
      {!pose&&chosen&&<Selection {...{data,chosen,tool,box,info}}/>}
      {materialPaint&&<div ref={cursor} className="brushCircle" hidden/>}
      <Compass scene={scene} change={fromView}/>
      <div className="meshViewInfo"><span translate="no">{l.name}</span>
        {data?<small>{data.vertices.toLocaleString()} 顶点　{data.triangles.toLocaleString()} 三角面</small>:null}
      </div>
      {!data&&<div className="meshLost"><FileWarning size={28}/><b>模型文件未链接</b><Button kind="soft" onClick={()=>importFiles(null,l.asset,{modelsOnly:true})}>重新链接</Button></div>}
      {preview.alert}
      {fracture?<FractureToolbar {...{s,l,tool,pickTool,fit}}/>:pose?<PoseToolbar {...{l,s,showBones}} index={pose.index} toggleBones={()=>setBones(v=>!v)}/>:<div className="meshToolDock" role="toolbar" aria-label="建模工具">
        {toolList.map(([k,label,I],i)=><React.Fragment key={k}>
          {(i===2||i===4)&&<i/>}
          <Button active={tool===k} tip={modelTip(k,label)} icon={I} disabled={l.locked&&i>1} onClick={()=>pickTool(k)}>{label}</Button>
        </React.Fragment>)}
      </div>}
    </div>
    <div className="meshFoot"><span>{l.locked?'模型已锁定':pose?'点选关节 · 拖动彩色轴环 · '+brief('play')+' 播放 · '+brief('keyBone')+' 打帧':instructions}</span><b>{Math.round(orbit.zoom*100)}%</b><ModelShortcutButton/></div>
  </section>
}

