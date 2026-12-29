import {tr} from './locale/i18n.mjs'
import React,{useState,useMemo,useRef,useEffect} from 'react'
import {ModelScene,SceneProperties,soloModel,pickModels} from './model-scene.jsx'
import {Box,Boxes,Plus,Import,Copy,Trash2,Lock,LockOpen,EyeOff,Eye,ChevronRight,CornerDownLeft,ArrowLeft,FolderInput,FolderOpen,ArrowDownToLine,PenLine,Move3d} from 'lucide-react'
import {TripoLauncher} from './tripo-panel.jsx'
import {JointShelf,PoseControls} from './rig-controls.jsx'
import {Timeline} from './timeline.jsx'
import {poseJoint} from './rig-edit.mjs'
import {pickBone,keyBone,keyPose} from './rig-actions.mjs'
import {pause,modal} from './state.mjs'
import {useModelKeys} from './model-keys.jsx'
import {modelTip} from './model-keymap.mjs'
import {Button,Drop,Tabs,drag} from './ui.jsx'
import {assign,addLayer,addMedia,edit,duplicate,get,importFiles,removeLayer,seek,select,selected,toast,update,useStudio,patch} from './state.mjs'
import {leaveModels} from './components.jsx'
import {clamp,round} from './math.mjs'
import {modelView} from './model-layout.mjs'
import {sceneItem} from './presentation-layers.mjs'
import {id,setValue,live} from './project.mjs'
import {resources} from './media.mjs'
import {modelKinds,primitiveKinds} from './models.mjs'
import {dimensionsFor} from './model-primitives.mjs'
import {saveModel} from './model-export.mjs'
import {problem} from './crash.mjs'
import {modelGeometry,editLimit} from './model-geometry.mjs'
import {FractureControls,openFracture} from './fracture-panel.jsx'
import {Geometry,SurfaceTools,Textures,PaintTools} from './model-controls.jsx'
import {ShapeSwatch} from './shape-swatch.jsx'
import {viewDefaults,StudioViewport,toolList} from './studio-view.jsx'
import './model-studio.css'

function make(kind){
  const s=get(),name=modelKinds[kind]
  const options={name,modelKind:kind,fill:'#d5d5d7',...dimensionsFor(kind)}
  const longest=Math.max(options.w||420,options.h||420,options.d||420)
  options.scale=round(Math.min(100,52*Math.min(s.p.height,s.p.width)/longest))
  addLayer('model',options)
}
const load=()=>importFiles(null,undefined,{modelsOnly:true})
function chooseObject(l,e){
  pause()
  if(e&&(e.ctrlKey||e.metaKey||e.shiftKey))return pickModels(l.id,e)
  if(!live(l,get().frame))seek(l.start)
  select(l.id,{showHandles:true,inspect:'属性'})
}
function ModelShelf({s,l}){
  const layers=s.p.layers.filter(x=>x.type==='model'),sources=s.p.assets.filter(a=>a.type==='model')
  return <aside className="meshShelf">
    <div className="meshTitle"><Boxes size={17}/><b>模型库</b><span className="spacer"/><Button icon={Import} tip="导入模型" title={modelTip('loadModel')} kind="solid" onClick={load}>导入</Button></div>
    <TripoLauncher/>
    <div className="modelShelfMode">
      <Button icon={Boxes} size={14} tip="全部模型场景" title={modelTip('switchMode','全部模型场景')} disabled={!layers.length} active={!!s.modelScene&&!!layers.length} onClick={()=>{pause();patch({modelScene:true,graph:null,rigFocus:null,openRig:null,tool:'select'})}}>全部模型{layers.length?' · '+layers.length:''}</Button>
      <Button icon={Plus} size={14} kind="soft" tip="新建模型图层" title={modelTip('createCube','添加独立的立方体图层，也可选择下方任一几何体')} onClick={()=>make('cube')}>新建</Button>
    </div>
    <div className="meshScroll">
      <div className="shelfLabel"><span>新建几何体</span><small>{primitiveKinds.length}</small></div>
      <div className="shapeGrid">
        {primitiveKinds.map(kind=><button key={kind} type="button" title={'创建'+modelKinds[kind]} aria-label={'创建'+modelKinds[kind]} onClick={()=>make(kind)}>
          <ShapeSwatch kind={kind}/><span>{modelKinds[kind]}</span>
        </button>)}
      </div>
      <div className="shelfLabel"><span>合成中的模型</span><small>{layers.length}</small></div>
      <div className="sceneObjects">
        {layers.map(t=><div key={t.id} className={l===t?'current':s.modelScene&&s.layerIds.includes(t.id)?'peer':''}>
          <button translate="no" aria-pressed={l===t||!!s.modelScene&&s.layerIds.includes(t.id)} title={t.name} onClick={e=>chooseObject(t,e)} onDoubleClick={soloModel}>
            {t.modelKind!=='mesh'?<ShapeSwatch kind={t.modelKind}/>:<Box size={16}/>}<span translate="no">{t.name}</span>
          </button>
          <Button size={14} icon={t.hidden?EyeOff:Eye} tip={t.hidden?'在合成中显示':'在合成中隐藏'} onClick={()=>edit(p=>{p.layers.find(x=>x.id===t.id).hidden=!t.hidden})}/>
          <Button size={14} icon={t.locked?Lock:LockOpen} tip={t.locked?'解锁模型':'锁定模型'} onClick={()=>edit(p=>{p.layers.find(x=>x.id===t.id).locked=!t.locked})}/>
        </div>)}
        {!layers.length&&<p className="meshHint">创建或导入后显示在这里</p>}
      </div>
      {!!sources.length&&<>
        <div className="shelfLabel"><span>已导入的文件</span><small>{sources.length}</small></div>
        {sources.map(a=><button className="importedMesh" key={a.id} translate="no" title={a.name+tr(' · 加入合成')} onClick={()=>addMedia(a)}><FolderOpen size={14}/><span translate="no">{a.name}</span><ChevronRight size={13}/></button>)}
      </>}
    </div>
    <div className="shelfFoot"><Button icon={ArrowLeft} onClick={()=>leaveModels({view:'camera',focus:false,graph:null})} tip="返回合成 (Esc)">返回合成</Button><kbd>Esc</kbd></div>
  </aside>
}
function ModelEmpty(){
  return <section className="meshZero" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();e.stopPropagation();if(e.dataTransfer.files.length)importFiles(e.dataTransfer.files,null,{modelsOnly:true})}}>
    <div className="meshWelcome">
      <Box size={43} strokeWidth={1.15}/>
      <h2>创建或导入模型</h2>
      <p>从左侧选择几何体，或拖入 FBX、GLB、GLTF、OBJ 文件</p>
      <div className="flex"><Button kind="solid" icon={Import} onClick={load}>导入模型文件</Button>
        <Button kind="soft" icon={Box} onClick={()=>make('cube')}>新建立方体</Button><TripoLauncher compact/></div>
    </div>
  </section>
}
function NameField({l}){
  const [rename,set]=useState(null)
  useModelKeys({rename:()=>{if(!l.locked){pause();set(l.name)}}})
  if(rename!==null)return <input aria-label="模型名称" autoFocus value={rename} onChange={e=>set(e.target.value)}
    onFocus={e=>e.target.select()} onKeyDown={e=>{e.stopPropagation();if(e.nativeEvent.isComposing||e.keyCode===229)return;if(e.key==='Enter')e.target.blur();if(e.key==='Escape')set(null)}}
    onBlur={()=>{if(rename.trim()&&rename.trim()!==l.name)assign({name:rename.trim()});set(null)}}/>
  return <button className="meshName" title={modelTip('rename','点击重命名')} disabled={l.locked} onClick={()=>set(l.name)}><span translate="no">{l.name}</span><PenLine size={13}/></button>
}
function Desk({s,l}){
  const savedDesk=s.modelDesk?.id===l.id?s.modelDesk:null
  const [tool,setTool]=useState(savedDesk?.tool||'orbit')
  const [tab,setPage]=useState(()=>s.openFracture===l.id?'破碎':savedDesk?.tab||(resources.get(l.asset)?.model?.rig?.bones.length?'骨骼':'形体'))
  useEffect(()=>{patch({modelDesk:{id:l.id,tab,tool}})},[l.id,tab,tool])
  const [labels,setLabels]=useState(331),[dockHeight,setDock]=useState(224)
  const rig=l.modelKind==='mesh'?resources.get(l.asset)?.model?.rig:null
  const hasRig=!!rig?.bones.length,index=hasRig?poseJoint(s,l,rig):-1
  const fracture=tab==='破碎'&&!l.locked
  const pose=hasRig&&tab==='骨骼'&&!l.locked?{l,rig,index}:null
  useEffect(()=>{
    if(s.openFracture===l.id){setPage('破碎');setTool('orbit');patch({openFracture:null,modelScene:false})}
    else if(s.openRig===l.id&&hasRig){setPage('骨骼');setTool('orbit');patch({openRig:null,modelScene:false})}
    else if(tab==='骨骼'&&!hasRig)setPage('形体')
  },[l.id,s.openRig,s.openFracture,hasRig,tab])
  useEffect(()=>{
    if(!fracture)return
    patch({fractureFocus:l.id,graphProp:'breakProgress',keySel:null})
    return ()=>{if(get().fractureFocus===l.id)patch({fractureFocus:null,curvePanel:false,keySel:null,graph:null})}
  },[fracture,l.id])
  useEffect(()=>{
    patch({rigFocus:pose?l.id:null})
    return ()=>{if(get().rigFocus===l.id)patch({rigFocus:null})}
  },[!!pose,l.id])
  const [chosen,choose]=useState(null),[op,setOp]=useState({inset:0,amount:60}),[scope,changePart]=useState('all')
  const [brush,setBrush]=useState({color:'#ff5d4e',size:9,opacity:100,hardness:78})
  const [draft,setDraft]=useState(null),[orbit,setOrbit]=useState(viewDefaults)
  const cache=useRef(new Map())
  const original=useMemo(()=>modelView(s.p,s.frame,l.id),[s.p,s.frame,l.id])
  const sourceView=!!pose||['impact','face','point','brush','sample','erase','fill'].includes(tool)||tab==='绘制'
  const obj=useMemo(()=>{
    const item=sceneItem(original,l.id),base=sourceView&&item.breakOn?{...item,breakOn:false}:item
    return draft?{...base,edits:[...base.edits,draft]}:base
  },[original,l.id,draft,sourceView])
  const data=useMemo(()=>modelGeometry(obj,l.modelKind==='mesh'?resources.get(l.asset)?.model:null,cache.current),[obj,s.revision])
  const pickTool=t=>{
    setTool(t)
    if(t==='point'||t==='face'){if(chosen&&t!==tool)choose(null);setPage('形体')}
    else if(['brush','erase','sample','fill'].includes(t))setPage('绘制')
  }
  const setTab=tab=>{
    pause();patch({graph:null,keySel:null,curvePanel:false});choose(null)
    if(tab==='绘制')pickTool('brush')
    else{setPage(tab);setTool('orbit')}
  }
  const modify=(data,group='')=>update(t=>{
    if(scope==='all'){
      for(const [k,v] of Object.entries(data)){
        if(typeof v==='number'&&(t.k[k]?.length||get().auto))setValue(t,k,get().frame,v,get().auto)
        else t[k]=v
        for(const m of Object.values(t.materials))delete m[k]
      }
      if(data.fill)t.ignoreBaseColor=true
    }else{
      const m=t.materials[scope]??={}
      Object.assign(m,data)
    }
  },group)
  const paint=(index,stroke)=>{
    if(get().selected!==l.id||l.locked)return
    const commands=Object.values(l.paint||{}).flat()
    if(commands.length>=4096||commands.reduce((n,a)=>n+(a.points?.length||0),0)+(stroke.points?.length||0)>300000)return toast('笔画数量达到上限，请导出当前模型后继续')
    update(t=>{const list=t.paint[index]??=[];list.push(stroke)})
    if(data.model.parts.length>1)changePart(index)
  }
  const extrude=()=>{
    if(tool!=='face'||l.locked||!chosen||!data||!op.amount&&!op.inset)return
    const faces=chosen.faces||[chosen.face],part=data.model.parts[chosen.part]
    if(!part||l.edits.length>=512||part.indices.length/3+faces.length*6>editLimit)return toast('网格过密，请减少细分或选择更小的区域')
    update(t=>{t.edits.push({kind:'extrude',part:chosen.part,faces,amount:op.amount,inset:op.inset})})
  }
  const movePoint=(pt,delta,preview=false)=>{
    const command={kind:'vertex',part:pt.part,vertex:pt.vertex,delta}
    if(preview){setDraft(command);return}
    setDraft(null)
    if(l.edits.length>=512)return toast('网格操作数量达到上限，请导出后继续')
    if(get().selected===l.id)update(t=>{t.edits.push(command)})
  }
  useEffect(()=>{
    if(scope!=='all'&&!data?.model.parts[scope])changePart('all')
    if(chosen&&(!data?.model.parts[chosen.part]||chosen.face*3>=data.model.parts[chosen.part].indices.length))choose(null)
  },[data,scope,chosen])
  const chooseTool=name=>{
    if(l.locked&&!['orbit','pan'].includes(name))return
    pause();pickTool(name)
  }
  const resizeBrush=d=>setBrush(b=>({...b,size:clamp(b.size+d,.5,60)}))
  useModelKeys({
    ...Object.fromEntries(toolList.map(([id])=>[id,()=>chooseTool(id)])),
    smaller:()=>resizeBrush(-1),larger:()=>resizeBrush(1),extrude,
    clearSelection:()=>choose(null),
    geometry:()=>setTab('形体'),surface:()=>setTab('材质'),texture:()=>setTab('贴图'),
    skeleton:()=>hasRig?setTab('骨骼'):toast('当前模型没有可编辑的骨骼'),
    exitPose:()=>setTab('形体'),exitFracture:()=>setTab('形体'),
    boneRotate:()=>pose&&pickBone(l,index,'R'),boneMove:()=>pose&&pickBone(l,index,'T'),boneScale:()=>pose&&pickBone(l,index,'S'),
    keyBone:()=>pose&&keyBone(l,index,get().boneTool||'R'),keyPose:()=>pose&&keyPose(l,index)
  })
  const [exporting,setExport]=useState('')
  async function exportGLB(animated=false){
    if(!data||exporting)return
    setExport('正在封装…')
    try{
      pause()
      const live=sceneItem(original,l.id)
      const snapshot=live.breakOn&&sourceView?modelGeometry(live,l.modelKind==='mesh'?resources.get(l.asset)?.model:null,cache.current):data
      const saved=await saveModel(snapshot,live,(i,n,stage)=>setExport((stage==='motion'?'采样动作 ':'封装部件 ')+(i+1)+' / '+n),animated?{project:s.p,layer:l}:null)
      if(saved)toast('已导出模型 · '+saved)
    }catch(e){problem('无法导出模型',e,'请检查材质和文件夹。可降低网格细分或减小贴图尺寸后重试。')}
    finally{setExport('')}
  }
  const ctx={s,l,pose,fracture,original,obj,data,chosen,choose,tool,pickTool,brush,setBrush,paint,scope,changePart,orbit,setOrbit,movePoint,extrude,op,setOp,setTab,modify}
  return <>
    {pose?<JointShelf {...{rig,index,s,l,setTab}}/>:<ModelShelf {...{s,l}}/>}
    <StudioViewport {...ctx}/>
    <aside className="meshProperties">
      <div className="meshTitle">
        <Box size={16}/><NameField l={l}/><Button icon={Copy} tip={modelTip('duplicate')} disabled={l.locked} onClick={()=>duplicate()}/>
        <Button icon={Trash2} tip="删除模型" title={modelTip('remove','删除模型')} disabled={l.locked} onClick={()=>removeLayer()}/>
      </div>
      <Tabs items={hasRig?['骨骼','形体','材质','贴图','绘制','破碎']:['形体','材质','贴图','绘制','破碎']} current={tab} onChange={setTab} className="meshTabs"/>
      <div className="meshScroll" key={tab}>
        {l.locked?<div className="lockNotice"><Lock size={20}/>此模型已锁定<Button kind="soft" onClick={()=>edit(p=>{p.layers.find(x=>x.id===l.id).locked=false})}>解锁</Button></div>:<>
          {l.asset&&s.p.assets.find(a=>a.id===l.asset)?.notes?.[0]&&<p className="meshWarning">{s.p.assets.find(a=>a.id===l.asset).notes[0]}</p>}
          {!live(l,s.frame)&&<p className="meshWarning">模型位于当前帧外或在合成中隐藏，仍可在此编辑。</p>}
          {sourceView&&l.breakOn&&!fracture&&<p className="meshWarning">正在编辑原始网格，退出工具后显示破碎。</p>}
          {fracture?<FractureControls {...ctx}/>:pose?<PoseControls {...{l,s,index,rig}}/>:tab==='形体'?<Geometry {...ctx}/>:tab==='材质'?<SurfaceTools {...ctx}/>:tab==='贴图'?<Textures {...ctx}/>:<PaintTools {...ctx}/>}
        </>}
      </div>
      <div className="meshOutput">
        {hasRig&&!exporting&&<Button kind="solid" icon={ArrowDownToLine} tip="导出蒙皮和动作 GLB" title={l.breakOn?'导出骨骼动作请先关闭破碎':'按合成帧率烘焙图层内的动作和姿势，保留原始骨架与模型单位'} disabled={!data||l.breakOn} onClick={()=>exportGLB(true)}>骨骼动作 · GLB</Button>}
        <Button icon={hasRig?undefined:ArrowDownToLine} tip="导出当前模型为 GLB" kind="soft" disabled={!data||!!exporting} onClick={()=>exportGLB()}>{exporting||(hasRig?'静态姿势':'导出模型 · GLB')}</Button>
      </div>
    </aside>
    {(pose||fracture)&&<div className="rigDock" style={{height:'min('+dockHeight+'px, 38vh)'}}>
      <div className="divider horiz" role="separator" aria-label={fracture?'破碎时间轴高度':'骨骼时间轴高度'} title="拖动调整时间轴高度" onDoubleClick={()=>setDock(224)}
        onPointerDown={e=>{const h=e.currentTarget.parentElement.offsetHeight;drag(e,(_,dy)=>setDock(clamp(h-dy,154,innerHeight*.38)),null,'ns-resize')}}/>
      <Timeline labelWidth={labels} setLabelWidth={setLabels} pose={pose||{fracture:true,l}}/>
    </div>}
  </>
}
function SceneDesk({s,l}){
  const [tool,choose]=useState('move')
  const [mode,setMode]=useState(s.gizmoMode||'all')
  const chooseMode=next=>{setMode(next);choose('move')}
  return <>
    <ModelShelf {...{s,l}}/>
    <ModelScene {...{s,l,tool,choose,mode,chooseMode}}/>
    <aside className="meshProperties">
      <div className="meshTitle"><Box size={16}/><NameField key={l.id} l={l}/>
        <Button icon={Copy} tip={modelTip('duplicate')} disabled={l.locked} onClick={()=>duplicate()}/>
        <Button icon={Trash2} tip="删除模型" title={modelTip('remove','删除模型')} disabled={l.locked} onClick={()=>removeLayer()}/>
      </div>
      <SceneProperties {...{s,l,tool,mode,chooseMode}}/>
    </aside>
  </>
}
export function ModelStudio(){
  const s=useStudio(),l=selected(s)
  const changeObject=dir=>{
    const list=s.p.layers.filter(v=>v.type==='model')
    if(list.length)chooseObject(list[(list.indexOf(l)+dir+list.length)%list.length])
  }
  const toggle=name=>{
    if(l?.type!=='model')return
    pause();edit((p,t)=>{t[name]=!t[name]},'',{},t=>({...t}))
  }
  useModelKeys({
    createCube:()=>{pause();make('cube')},loadModel:load,
    shortcuts:()=>modal('prefs',{keys:true}),fracture:()=>openFracture(l),
    switchMode:()=>{
      if(l?.type!=='model')return
      pause();patch({modelScene:!s.modelScene,graph:null,rigFocus:null,openRig:null,keySel:null,tool:'select'})
    },
    previousObject:()=>changeObject(-1),nextObject:()=>changeObject(1),
    visibility:()=>toggle('hidden'),lock:()=>toggle('locked')
  })
  useEffect(()=>{
    if(l?.type==='model')return
    const first=s.p.layers.find(a=>a.type==='model')
    if(first)select(first.id)
    else if(l)select(null)
  },[s.p,l])
  return <main className="modelStudio">
    {l?.type==='model'?s.modelScene&&!s.openRig&&!s.openFracture?<SceneDesk {...{s,l}}/>:<Desk key={l.id} {...{s,l}}/>:<><ModelShelf s={s} l={l}/><ModelEmpty/></>}
  </main>
}

