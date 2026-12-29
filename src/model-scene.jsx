import {modelTip,viewKeys} from './model-keymap.mjs'
import {useModelKeys} from './model-keys.jsx'
import {ModelShortcutButton} from './model-shortcuts.jsx'
import {toggleKey} from './keyframes.mjs'
import React,{useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Box,ScanEye,Focus,MousePointer2,Orbit,Move3d,LocateFixed,Lock,Hand,Rotate3d,Scaling,Diamond,Axis3D} from 'lucide-react'
import {FractureEntry} from './fracture-panel.jsx'
import {Button,Drop,Field,KeyButton,NumberField,Section,drag} from './ui.jsx'
import {Gizmo} from './gizmo.jsx'
import {sceneItem} from './presentation-layers.mjs'
import {live,layer,value,setValue,isSplitScale} from './project.mjs'
import {clamp,round,rad,lookAt,mul,inverse,pos,timecode} from './math.mjs'
import {get,select,focusForDrag,startPositionDrag,update,pause,patch,seek,param,centerSelection,importFiles,toast} from './state.mjs'
import {resources} from './media.mjs'
import {modelGeometry} from './model-geometry.mjs'
import {assemblyBounds,modelView} from './model-layout.mjs'
import {pickScene,boundShape} from './scene-select.mjs'
import {usePreviewEngine} from './preview-engine.jsx'
import {Compass,Floor} from './studio-view.jsx'

const angles={斜视:[-23,15],正面:[0,0],右侧:[90,0],左侧:[-90,0],背面:[180,0],顶部:[0,89.99],底部:[0,-89.99]}
const home={yaw:-23,pitch:15,x:0,y:0,zoom:1}
function overview(p,f,box,orbit,anchor,only){
  const [w,h]=box,{yaw,pitch,x,y,zoom}=orbit
  const {center,size}=anchor
  const fit=Math.max(size[0]/w,size[1]/h,Math.hypot(...size)*.65/Math.min(w,h))
  const step=fit*1.45/zoom
  const focal=Math.max(w,h)*1.35,r=step*focal
  const eye=[Math.sin(yaw*rad)*Math.cos(pitch*rad)*r,-Math.sin(pitch*rad)*r,-Math.cos(yaw*rad)*Math.cos(pitch*rad)*r]
  const aim=pos(lookAt(eye,[0,0,0]),-x*step,-y*step,0,0).map((v,i)=>v+center[i])
  const observer={eye:lookAt(eye.map((v,i)=>v+aim[i]),aim),focal,frame:{width:w,height:h}}
  return modelView(p,f,only,observer)
}
function sceneLayers(p,lamps,studio){
  const span=Math.max(...studio.size),rig=[]
  if(lamps==='studio'){
    const center=studio.center
    const lamp=(id,a,b,c,intensity,color,type='parallel')=>layer(p,'light',0,{
      id:'_shelf_'+id,x:center[0]+a*span,y:center[1]+b*span,z:center[2]+c*span,
      lightType:type,lightColor:color,intensity,shadows:false,lightRadius:span*4.2,shininess:38,highlight:59,lightTarget:'_shelf_target'})
    rig.push(layer(p,'null',0,{id:'_shelf_target',x:center[0],y:center[1],z:center[2]}),
      lamp('key',-.8,-1.2,-1.45,56,'#fff7ef'),lamp('rim',.55,-.46,1,37,'#d8e6ff'),lamp('fill',0,0,0,16,'#f0f4ff','ambient'))
  }
  const layers=p.layers.map(l=>{
    if(l.type==='model')return {...l,three:true,motionBlur:false,fx:[],masks:[],mask:'none',matteSource:'',blend:'normal'}
    if(l.type==='light'&&lamps==='studio')return {...l,hidden:true}
    return l
  })
  return {...p,layers:[...layers,...rig]}
}
export function pickModels(id,e){
  const {p,layerIds,layerAnchor,selected}=get()
  const ordered=p.layers.filter(l=>l.type==='model').map(l=>l.id)
  const at=ordered.indexOf(id),anchor=ordered.indexOf(layerAnchor||selected)
  if(at<0)return
  let ids=layerIds.filter(v=>ordered.includes(v))
  if(e.shiftKey&&anchor>=0)ids=ordered.slice(Math.min(anchor,at),Math.max(anchor,at)+1)
  else if(ids.includes(id)&&ids.length>1)ids=ids.filter(v=>v!==id)
  else if(!ids.includes(id))ids.push(id)
  const active=ids.includes(id)?id:ids.at(-1)
  select(active,{layerIds:ids,layerAnchor:e.shiftKey&&anchor>=0?ordered[anchor]:active,
    modelScene:true,showHandles:true,openRig:null,openFracture:null,rigFocus:null,tool:'select'})
}
export const soloModel=()=>{pause();patch({modelScene:false,tool:'select'})}
const modes=['all','move','rotate','scale']
const gripKeys=['pick','move','rotate','scale']
const transforms=l=>['position','rx','ry','rz','scale',...(isSplitScale(l)?['scaleX','scaleY']:[])]
function stampTransform(l,frame){
  if(l.locked)return
  pause()
  const missing=transforms(l).filter(prop=>!l.k[prop]?.some(k=>k.f===frame))
  if(!missing.length)return toast('当前帧已有变换关键帧')
  update(t=>{for(const prop of missing)toggleKey(t,prop,frame)})
  toast('已记录位置、旋转和缩放')
}
export function ModelScene({s,l,tool,choose,mode,chooseMode}){
  const canvas=useRef(null),wrap=useRef(null),preview=usePreviewEngine(canvas,'assembly')
  const [box,resize]=useState([750,500]),[orbit,view]=useState(home),[revision,refit]=useState(0)
  const [isolate,isolateOne]=useState(false)
  const [focus,setFocus]=useState(null),[grid,setGrid]=useState(true),[lamps,setLamps]=useState('studio')
  const [w,h]=box,p=s.p,f=s.frame
  // Freeze the observer framing during a transform or scrubbing. Reframe on
  // membership changes or a deliberate reset, never on every pointer move.
  const membership=useMemo(()=>p.layers.filter(t=>t.type==='model').map(t=>t.id).join(','),[p.layers])
  const whole=useMemo(()=>assemblyBounds(p,f),[membership,revision])
  const only=isolate?l.id:null
  const one=useMemo(()=>only?assemblyBounds(p,f,only):null,[membership,only,revision])
  const bounds=one||(focus?.members===membership?focus.bounds:whole)
  const assembly=useMemo(()=>sceneLayers(p,lamps,whole),[p,lamps,whole])
  const scene=useMemo(()=>overview(assembly,f,box,orbit,bounds,only),[assembly,f,box,orbit,bounds,only])
  const item=sceneItem(scene,l.id)
  const geometry=t=>modelGeometry(t,t.modelKind==='mesh'?resources.get(t.asset)?.model:null,preview.engine.current?.primitives)
  const frame=live(item,f)?boundShape(geometry(item),scene.info(item)):null
  const peers=[]
  if(s.layerIds.length>1&&!only){
    const ids=new Set(s.layerIds)
    for(const child of scene.order){
      if(child.id===l.id||!ids.has(child.id)||child.type!=='model'||!live(child,f))continue
      const outline=boundShape(geometry(child),scene.info(child))
      if(outline)peers.push({id:child.id,outline})
    }
  }
  const reset=()=>{isolateOne(false);setFocus(null);view(home);refit(v=>v+1)}
  const isolateCurrent=()=>{
    if(!isolate&&!live(l,f))return toast('当前帧无法聚焦隐藏或帧外的模型')
    isolateOne(!isolate);setFocus(null);view(o=>({...o,x:0,y:0,zoom:1}))
  }
  const focusOne=()=>{
    if(!live(l,f))return toast('当前帧无法聚焦隐藏或帧外的模型')
    if(isolate)refit(v=>v+1)
    else setFocus({members:membership,bounds:assemblyBounds(p,f,l.id)})
    view(o=>({...o,x:0,y:0,zoom:1}))
  }
  const fromView=v=>{if(angles[v])view({...orbit,yaw:angles[v][0],pitch:angles[v][1],x:0,y:0})}
  const known=Object.keys(angles).find(v=>angles[v][0]===orbit.yaw&&angles[v][1]===orbit.pitch)
  const resetTransform=(keys,v)=>{
    if(l.locked)return
    pause();update(t=>{for(const k of keys)setValue(t,k,f,v,s.auto)})
  }
  useModelKeys({
    ...viewKeys(fromView),grid:()=>setGrid(v=>!v),reset,frame:focusOne,isolate:isolateCurrent,
    orbit:()=>choose('orbit'),pan:()=>choose('pan'),
    ...Object.fromEntries(gripKeys.map((id,i)=>[id,()=>chooseMode(modes[i])])),
    cycle:()=>chooseMode(modes[(modes.indexOf(mode)+1)%modes.length]),
    auto:()=>patch({auto:!s.auto}),keyTransform:()=>stampTransform(l,f),
    zeroRotation:()=>resetTransform(['rx','ry','rz'],0),
    resetScale:()=>resetTransform(transforms(l).slice(4),100)
  })
  useLayoutEffect(()=>{
    const ob=new ResizeObserver(([e])=>resize([Math.max(2,Math.round(e.contentRect.width)),Math.max(2,Math.round(e.contentRect.height))]))
    ob.observe(wrap.current)
    return ()=>ob.disconnect()
  },[])
  useLayoutEffect(()=>{
    const engine=preview.engine.current
    if(!engine||preview.lost||s.loading||s.working)return
    const q=Math.min(1.5,2100/Math.max(w,h))
    try{
      engine.render(scene.p,f,{observerScene:scene,width:Math.max(1,Math.round(w*q)),height:Math.max(1,Math.round(h*q)),fastDraft:true,transparent:true,meshView:'material'})
      preview.success()
    }catch(e){preview.failed(e)}
  },[scene,preview.version,preview.lost,s.loading,s.working,s.revision])
  function down(e){
    if(e.button>1||e.target.closest('button,.axisOverlay,.meshCompass')||s.working)return
    pause()
    const r=canvas.current.getBoundingClientRect(),sx=w/r.width,sy=h/r.height
    const pan=e.button===1||e.shiftKey||tool==='pan'&&!e.altKey
    const hit=!pan&&!e.altKey&&tool==='move'?pickScene(scene,(e.clientX-r.left)*sx,(e.clientY-r.top)*sy,1,geometry):null
    if(!hit){
      drag(e,(dx,dy)=>view(pan?{...orbit,x:orbit.x+dx,y:orbit.y+dy}:{...orbit,yaw:orbit.yaw-dx*.35,pitch:clamp(orbit.pitch+dy*.35,-89.99,89.99)}),null,'grabbing',true)
      return
    }
    const {obj,depth}=hit
    if(e.ctrlKey||e.metaKey){pickModels(obj.id,e);return}
    focusForDrag(obj.id,{showHandles:true,tool:'select'})
    const raw=p.layers.find(t=>t.id===obj.id)
    if(!raw||raw.locked)return
    const moveGroup=startPositionDrag(obj.id,scene,'modelSceneDrag')
    let moved=false
    const transform=mul(inverse(scene.parentMatrix(obj)),scene.eye)
    drag(e,(dx,dy)=>{
      if((!moved&&Math.hypot(dx,dy)<2)||get().selected!==obj.id||get().frame!==f||get().playing)return
      moved=true
      if(mode==='rotate'){
        update(t=>{
          setValue(t,'rx',f,round(value(raw,'rx',f)-dy*.4,3),s.auto)
          setValue(t,'ry',f,round(value(raw,'ry',f)+dx*.4,3),s.auto)
        },'modelSceneRotate')
        return
      }
      if(mode==='scale'){
        const ratio=Math.exp(clamp((dx-dy)*.006,-5,5))
        update(t=>setValue(t,'scale',f,round(clamp(value(raw,'scale',f)*ratio,.01,10000),4),s.auto),'modelSceneScale')
        return
      }
      const d=pos(transform,dx*sx*depth/scene.focal,dy*sy*depth/scene.focal,0,0)
      moveGroup(d)
    },null,mode==='scale'?'nesw-resize':'move',true)
  }
  return <section className="meshView assemblyView">
    <div className="meshViewHead">
      <Drop tip="场景视角" value={known||'自由'} options={[...Object.keys(angles),...(!known?['自由']:[])]} onChange={fromView}/>
      <Drop tip="场景光照" value={lamps} options={{studio:'棚拍光',scene:'合成灯光'}} onChange={setLamps}/>
      <Button tip="选择与移动模型" icon={MousePointer2} active={tool==='move'} onClick={()=>choose('move')}/>
      <Button tip="环绕模型场景" title={modelTip("orbit")} icon={Orbit} active={tool==='orbit'} onClick={()=>choose('orbit')}/>
      <Button tip="平移视角" title={modelTip('pan')} icon={Hand} active={tool==='pan'} onClick={()=>choose('pan')}/>
      <span className="spacer"/>
      <Button tip="聚焦所选模型" title={modelTip('frame')} icon={LocateFixed} disabled={!live(item,f)} onClick={focusOne}/>
      <Button tip="隔离所选模型" title={modelTip('isolate')} icon={ScanEye} active={isolate} disabled={!isolate&&!live(item,f)} onClick={isolateCurrent}/>
      <Button tip="查看全部模型" title={modelTip('reset','查看全部模型')} icon={Focus} onClick={reset}/>
      <Button tip="单独编辑选中模型" title={modelTip("switchMode")} icon={Box} kind="soft" onClick={soloModel}>单独编辑</Button>
    </div>
    <div ref={wrap} className={'meshCanvas assemblyCanvas'+(tool==='pan'?' panView':'')} onPointerDown={down} onWheel={e=>view({...orbit,zoom:clamp(orbit.zoom*Math.exp(-e.deltaY*.0014),.08,24)})}
      onDoubleClick={e=>{if(e.target!==canvas.current)return
        const r=e.target.getBoundingClientRect()
        const hit=pickScene(scene,(e.clientX-r.x)*w/r.width,(e.clientY-r.y)*h/r.height,1,geometry)
        if(hit){select(hit.obj.id);soloModel()}else reset()
      }} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();e.stopPropagation();if(e.dataTransfer.files.length)importFiles(e.dataTransfer.files,null,{modelsOnly:true})}}>
      {grid&&<Floor box={box} preview={{scene,span:Math.max(...bounds.size)}} level={whole.center[1]+whole.size[1]/2} center={bounds.center}/>}
      <canvas id="modelScene" aria-label="多模型场景" ref={canvas} key={preview.key}/>
      {peers.map(({id,outline})=><svg key={id} className="meshSelection meshPeer" data-peer={id} aria-hidden="true" viewBox={'0 0 '+w+' '+h}>
        {outline.edges.map(({a,b,back},i)=><line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#fff" opacity={back?.18:.85} strokeDasharray="5 3"/>)}
      </svg>)}
      {frame&&<svg className="meshSelection" viewBox={'0 0 '+w+' '+h}>{frame.edges.map(({a,b,back},i)=>
        <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#fff" opacity={back?.18:.56} strokeDasharray={back?'3 4':undefined}/>)}</svg>}
      {frame&&tool==='move'&&<Gizmo scene={scene} l={item} scale={1} observer s={{...s,gizmoMode:mode,showHandles:true,pathView:false,tool:'select'}}/>}
      <Compass scene={scene} change={fromView}/>
      <div className="meshViewInfo"><span translate="no">{l.name}</span>{isolate?<small>正在隔离</small>:<small>{scene.order.length} 个可见模型</small>}</div>
      {preview.alert}
    </div>
    <div className="assemblyTiming">
      <button type="button" title="回到第一帧" onClick={()=>seek(0)}>{timecode(f,p.fps)}</button>
      <input type="range" min="0" max={Math.max(0,p.frames-1)} value={f} aria-label="模型场景时间" onChange={e=>seek(+e.target.value)}/>
    </div>
    <div className="meshFoot"><span>{tool==='orbit'?'拖动环绕 · 中键平移 · 滚轮缩放':tool==='pan'?'拖动平移 · Alt 拖动环绕 · 滚轮缩放':mode==='rotate'?'拖动模型旋转 · 拖动轴环约束旋转':mode==='scale'?'向右上拖动放大 · 向左下拖动缩小':'Ctrl 单击多选 · 拖动模型移动 · 拖空处环绕 · 中键平移 · 双击单独编辑'}</span><ModelShortcutButton/></div>
  </section>
}
export function SceneProperties({s,l,tool,mode,chooseMode}){
  return <div className="meshScroll sceneProperties">
    <div className="sceneModeTools" role="toolbar" aria-label="场景变换">
      {[Axis3D,Move3d,Rotate3d,Scaling].map((Icon,i)=><Button key={modes[i]} tip={modelTip(gripKeys[i])} icon={Icon}
        active={tool==='move'&&modes[i]===mode} onClick={()=>chooseMode(modes[i])}/>)}
      <Button tip={modelTip('keyTransform')} icon={Diamond} disabled={l.locked} onClick={()=>stampTransform(l,s.frame)}/>
    </div>
    <div className="assemblyMode">
      <Move3d size={16}/>
      <Drop tip="场景拖柄" options={{all:'综合',move:'移动',rotate:'旋转',scale:'缩放'}} value={mode} onChange={chooseMode}/>
      <Button tip="模型自动关键帧" active={!!s.auto} onClick={()=>patch({auto:!s.auto})}>自动关键帧</Button>
    </div>
    {l.locked?<div className="lockNotice"><Lock size={18}/>该模型已锁定</div>:<>
      {!live(l,s.frame)&&<p className="meshWarning">当前帧不可见。请检查时间范围和左侧显隐状态。</p>}
      <Section name="位置" right={<KeyButton l={l} prop="position"/>}>
        {['x','y','z'].map(k=><div key={k} className="field"><span>{k.toUpperCase()}</span><NumberField tip={'模型位置 '+k.toUpperCase()} unit="px" n={value(l,k,s.frame)} onChange={v=>param(k,v,k)}/></div>)}
        <Button kind="soft" icon={LocateFixed} tip="模型移到合成中心" onClick={()=>centerSelection(false)}>放到画面中心</Button>
      </Section>
      <FractureEntry l={l}/>
      <Section name="旋转与缩放">
        {['rx','ry','rz'].map(prop=><Field key={prop} l={l} prop={prop} unit="°"/>)}
        <Field l={l} prop="scale" min={.01} max={10000} unit="%"/>
        <Field l={l} prop="opacity" min={0} max={100} unit="%"/>
      </Section>
    </>}
    <Button kind="solid" icon={Box} tip="编辑模型与材质" onClick={soloModel}>编辑网格、材质与动作</Button>
  </div>
}
